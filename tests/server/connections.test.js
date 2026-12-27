import https from 'node:https';
import http from 'node:http';
import net from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { DeliveryError, TemporaryError, createSender, isPublicAddress, webhookUrl } from '../../server/lib/outbound.js';
import { readPayload } from '../../server/services/connections.js';
import { createScheduler } from '../../server/services/scheduler.js';
import { block, startHarness } from '../support/harness.js';

const quiet = { info() {}, warn() {}, error() {} };

describe('sending to other websites', () => {
  it('only accepts addresses on the public internet', () => {
    for (const a of ['127.0.0.1', '10.1.2.3', '172.16.0.1', '192.168.1.1', '169.254.169.254', '100.64.0.1', '0.0.0.0', '224.0.0.1', '255.255.255.255', '::1', '::', '::ffff:127.0.0.1', '::ffff:8.8.8.8', '64:ff9b::7f00:1', 'fe80::1', 'fd00::1', '2002:7f00:1::', '2001:db8::1', 'nonsense']) {
      expect(isPublicAddress(a), a).toBe(false);
    }
    for (const a of ['8.8.8.8', '162.159.128.233', '2606:4700::1111']) expect(isPublicAddress(a), a).toBe(true);
  });

  it('refuses addresses that could never be right', () => {
    for (const u of ['http://example.com/x', 'ftp://example.com', 'https://localhost/x', 'https://127.0.0.1/x', 'https://[::1]/x', 'https://2130706433/x', 'https://0x7f.1/x', 'https://intranet/x', 'https://user:pw@example.com/', 'https://example.com:8443/', 'nope', '', null]) {
      expect(() => webhookUrl(u), String(u)).toThrow();
    }
    expect(webhookUrl(' https://hooks.example.com/a?b=1#c ')).toBe('https://hooks.example.com/a?b=1');
  });

  it('refuses a name that points inside, even when only one of its answers does', async () => {
    const send = createSender({ resolve: async () => [{ address: '8.8.8.8', family: 4 }, { address: '10.0.0.1', family: 4 }] });
    await expect(send('https://sneaky.example.com/', {})).rejects.toBeInstanceOf(DeliveryError);
    await expect(createSender({ resolve: async () => { throw new Error('ENOTFOUND'); } })('https://gone.example.com/', {})).rejects.toBeInstanceOf(TemporaryError);
  });

  it('connects to the address it checked, and explains each kind of answer', async () => {
    let status = 204;
    let got;
    const server = http.createServer((req, res) => {
      let body = '';
      req.on('data', (c) => { body += c; });
      req.on('end', () => { got = { host: req.headers.host, type: req.headers['content-type'], body }; res.writeHead(status, { location: 'https://127.0.0.1/' }).end('x'.repeat(10_000)); });
    });
    await new Promise((r) => server.listen(0, '127.0.0.1', () => r(undefined)));
    let pinned;
    const agent = Object.assign(new https.Agent(), {
      createConnection(options) {
        options.lookup('hooks.example.com', { all: true }, (_, list) => { pinned = list; });
        return net.connect(/** @type {any} */ (server.address()).port, '127.0.0.1');
      },
    });
    const send = createSender({ resolve: async () => [{ address: '8.8.8.8', family: 4 }], request: { agent } });
    await send('https://hooks.example.com/abc', { text: 'héllo' });
    expect(pinned).toEqual([{ address: '8.8.8.8', family: 4 }]);
    expect(got).toEqual({ host: 'hooks.example.com', type: 'application/json', body: '{"text":"héllo"}' });
    for (const [code, kind] of [[302, DeliveryError], [404, DeliveryError], [403, DeliveryError], [429, TemporaryError], [503, TemporaryError]]) {
      status = code;
      await expect(send('https://hooks.example.com/abc', {}), String(code)).rejects.toBeInstanceOf(kind);
    }
    server.close();
    server.closeAllConnections();
  });

  it('keeps the useful part of what another website sends', () => {
    expect(readPayload('{"Title":"Essay","user":{"name":"Sam"},"n":3,"list":[1],"__proto__":{"x":1}}', 'application/json')).toMatchObject({ title: 'Essay', 'user.name': 'Sam', n: '3', text: 'Essay' });
    expect(readPayload('text=Hi+there', 'application/x-www-form-urlencoded')).toEqual({ text: 'Hi there' });
    expect(readPayload('just words', 'text/plain')).toEqual({ text: 'just words' });
    expect(readPayload('', '')).toEqual({ text: '' });
    expect(() => readPayload('{oops', 'application/json')).toThrow('not valid JSON');
  });
});

describe('connections and recipes', () => {
  let h, a, b, scheduler;
  const sent = [];
  let answer = async () => {};
  const send = async (url, body) => { sent.push({ url, body }); await answer(); };
  const DISCORD = 'https://discord.com/api/webhooks/123/secret-abcd';

  beforeAll(async () => {
    h = await startHarness({ send, limits: { perUser: 1e6, perClient: 1e6, perHook: 40 } });
    [a, b] = [await h.signUp({ name: 'Asha' }), await h.signUp()];
    scheduler = createScheduler({ db: h.db, logger: quiet, send });
  });
  afterAll(() => h?.close());

  const connect = async (user, over = {}) => (await user.api('POST', '/connections', { kind: 'discord', name: 'Study group', url: DISCORD, ...over })).body.connection;
  const recipe = (over) => ({ name: 'Recipe', mode: 'Personal', enabled: true, trigger_type: 'webhook', trigger_config: {}, conditions: [], failure_policy: 'stop', actions: [], ...over });
  const hook = (token, body, type = 'application/json') => h.call(null, 'POST', `/api/hooks/${token}`, body, { 'content-type': type });
  const runsOf = async (user, id) => (await user.api('GET', `/recipes/${id}/runs`)).body.runs;

  it('never sends a saved address back, or shows it to anyone else', async () => {
    const c = await connect(a);
    expect(c).toMatchObject({ kind: 'discord', name: 'Study group', address: 'discord.com/…abcd' });
    const list = await a.api('GET', '/connections');
    expect(JSON.stringify(list.body)).not.toContain('secret');
    expect(JSON.stringify((await a.api('GET', '/export')).body)).not.toContain('secret');
    expect((await b.api('GET', '/connections')).body.connections).toEqual([]);
    expect((await b.api('POST', `/connections/${c.id}/test`)).status).toBe(502);
    expect((await b.api('PATCH', `/connections/${c.id}`, { name: 'Mine' })).status).toBe(404);
    expect((await b.api('DELETE', `/connections/${c.id}`)).status).toBe(404);
    expect((await b.api('POST', '/recipes', recipe({ actions: [{ action_id: 'web:send', params: { connection_id: c.id, message: 'x' } }] }))).body.code).toBe('unknown_connection');
    expect(sent).toEqual([]);
  });

  it('checks that an address fits the website', async () => {
    expect((await a.api('POST', '/connections', { kind: 'discord', name: 'x', url: 'https://example.com/hook' })).body.error).toContain('Discord');
    expect((await a.api('POST', '/connections', { kind: 'slack', name: 'x', url: DISCORD })).status).toBe(400);
    expect((await a.api('POST', '/connections', { kind: 'custom', name: 'x', url: 'https://192.168.0.1/' })).status).toBe(400);
    expect((await a.api('POST', '/connections', { kind: 'myspace', name: 'x', url: DISCORD })).status).toBe(400);
  });

  it('sends each website the shape it expects, without pinging anyone', async () => {
    const c = await connect(a);
    const s = await connect(a, { kind: 'slack', name: 'Team', url: 'https://hooks.slack.com/services/T/B/x' });
    sent.length = 0;
    const r = await a.api('POST', '/recipes', recipe({
      trigger_type: 'manual', name: 'Shout', actions: [{ action_id: 'web:send', params: { connection_id: c.id, message: 'Today is {{weekday}} @everyone' } }, { action_id: 'web:send', params: { connection_id: s.id, message: '<!channel> & co' } }],
    }));
    const run = await a.api('POST', `/recipes/${r.body.recipe.id}/run`);
    expect(run.body.success, JSON.stringify(run.body)).toBe(true);
    expect(sent[0].body).toMatchObject({ content: expect.stringMatching(/^Today is \w+day @everyone$/), allowed_mentions: { parse: [] } });
    expect(sent[1].body).toEqual({ text: '&lt;!channel&gt; &amp; co' });
  });

  it('runs a recipe when another website calls its address, using what was sent', async () => {
    const { body } = await a.api('POST', '/recipes', recipe({
      name: 'From a form', actions: [
        { action_id: 'page:create', params: { title: 'Note: {{title}}', initial_content: '{{body.text}}\nfrom {{missing}}nobody' } },
        { action_id: 'task:create-deadline', params: { title: '{{title}}', due_date: 'tomorrow' } },
      ],
    }));
    const { id, hook_token } = body.recipe;
    expect(hook_token).toMatch(/^[\w-]{32}$/);
    expect((await hook(hook_token, { title: 'Essay\nplan', body: { text: 'Write it' } })).status).toBe(202);
    expect((await runsOf(a, id))[0].status).toBe('queued');
    await scheduler.tick();
    expect((await runsOf(a, id))[0]).toMatchObject({ status: 'success', trigger_type: 'webhook' });
    const boot = (await a.api('GET', '/bootstrap')).body;
    const page = boot.pages.find((p) => p.title === 'Note: Essay plan');
    expect((await a.api('GET', `/pages/${page.id}/blocks`)).body.blocks.map((x) => x.content)).toEqual(['Write it', 'from nobody']);
    expect(boot.deadlines.some((d) => d.title === 'Essay plan')).toBe(true);
    expect(boot.recipes.find((r) => r.id === id).hook_token).toBe(hook_token);
    expect((await b.api('GET', '/bootstrap')).body.pages.some((p) => p.title.includes('Essay'))).toBe(false);

    // Run by hand nothing was sent, and the names in braces don't end up in a title.
    await a.api('POST', `/recipes/${id}/run`, {});
    await scheduler.tick();
    const after = (await a.api('GET', '/bootstrap')).body;
    expect(after.pages.some((p) => p.title === 'Note:')).toBe(true);
    expect([...after.pages, ...after.deadlines].filter((x) => x.title.includes('{{'))).toEqual([]);

    // A new address replaces the old one. A recipe that is off does not answer at all.
    const next = (await a.api('POST', `/recipes/${id}/hook`)).body.hook_token;
    expect((await hook(hook_token, {})).status).toBe(404);
    expect((await hook(next, {})).status).toBe(202);
    await a.api('PATCH', `/recipes/${id}`, { enabled: false });
    expect((await runsOf(a, id))[0].status).toBe('stopped');
    expect((await hook(next, {})).status).toBe(404);
    expect((await b.api('POST', `/recipes/${id}/hook`)).status).toBe(404);
    expect(h.logs.some((l) => JSON.stringify(l).includes(next))).toBe(false);
  });

  it('answers every call in turn, and limits how many can wait', async () => {
    const page = (await a.api('POST', '/pages', { title: 'Inbox' })).body.page;
    const { body } = await a.api('POST', '/recipes', recipe({ actions: [{ action_id: 'page:append', params: { page_id: page.id, content: '{{text}}' } }] }));
    const token = body.recipe.hook_token;
    for (let i = 0; i < 20; i++) expect((await hook(token, `line ${i}`, 'text/plain')).status).toBe(202);
    expect((await hook(token, 'one too many', 'text/plain')).status).toBe(429);
    expect((await hook(token, 'x'.repeat(70_000), 'text/plain')).status).toBe(413);
    while (await scheduler.tick());
    expect((await a.api('GET', `/pages/${page.id}/blocks`)).body.blocks.map((x) => x.content).filter(Boolean)).toEqual(Array.from({ length: 20 }, (_, i) => `line ${i}`));
    for (let i = 0; i < 18; i++) await hook(token, '', 'text/plain');
    expect((await hook(token, '', 'text/plain')).status).toBe(429);
  });

  it('tries again when a website is away, then says that it gave up', async () => {
    const c = await connect(a);
    const { body } = await a.api('POST', '/recipes', recipe({ name: 'Tell them', actions: [{ action_id: 'web:send', params: { connection_id: c.id, message: '{{text}}' } }] }));
    const { id, hook_token } = body.recipe;
    sent.length = 0;
    answer = async () => { throw new TemporaryError('discord.com is busy (503).'); };
    await hook(hook_token, { text: 'hi' });
    await scheduler.tick();
    for (const attempt of [1, 2]) {
      const [run] = await runsOf(a, id);
      expect(run).toMatchObject({ status: 'failed', attempt });
      expect(run.retry_at).not.toBeNull();
      await h.stack.pg.query('UPDATE public.workspace_recipe_runs SET retry_at = NOW() WHERE id = $1', [run.id]);
      await scheduler.tick();
    }
    expect((await runsOf(a, id))[0]).toMatchObject({ status: 'failed', attempt: 3, retry_at: null });
    expect(sent).toHaveLength(3);
    const news = (await a.api('GET', '/notifications')).body.notifications;
    expect(news.find((n) => n.kind === 'run_failed').data).toMatchObject({ recipe_id: id, name: 'Tell them' });
    expect((await a.api('GET', '/connections')).body.connections.find((x) => x.id === c.id).last_error).toContain('busy');
    // Someone who is waiting gets the answer at once instead.
    const mine = await a.api('POST', `/recipes/${id}/run`);
    expect(mine.body).toMatchObject({ success: false, message: 'Step 1 failed: discord.com is busy (503).' });
    answer = async () => {};
    expect((await a.api('POST', `/connections/${c.id}/test`)).body.connections.find((x) => x.id === c.id).last_error).toBeNull();
  });

  it('gives a calendar the deadlines at a private address', async () => {
    await b.api('POST', '/deadlines', { title: 'Exam; part 1, maths', due_date: '2030-02-28', mode: 'Personal' });
    const token = (await b.api('POST', '/calendar')).body.calendar;
    const get = (t) => fetch(`${h.base}/api/calendar/${t}.ics`);
    const res = await get(token);
    const text = await res.text();
    expect(res.headers.get('content-type')).toContain('text/calendar');
    expect(text).toContain('SUMMARY:Exam\\; part 1\\, maths\r\n');
    expect(text).toContain('DTSTART;VALUE=DATE:20300228\r\nDTEND;VALUE=DATE:20300301');
    expect(text).not.toContain('Essay');
    const fresh = (await b.api('POST', '/calendar')).body.calendar;
    expect((await get(token)).status).toBe(404);
    await b.api('DELETE', '/calendar');
    expect((await get(fresh)).status).toBe(404);
    expect(h.logs.some((l) => JSON.stringify(l).includes(fresh))).toBe(false);
  });

  it('stores the new kinds of blocks', async () => {
    const { body } = await a.api('POST', '/pages', {
      title: 'Blocks', initialBlocks: [
        block('Open me', 'toggle', { open: false, extra: 1 }), block('Inside **bold**', 'paragraph', { indent: 1 }), block('Said', 'quote'), block('Mind', 'callout', { icon: '🔥' }),
        block('', 'divider'), block('a\tb\n1\t2', 'table'), block('deep', 'paragraph', { indent: 99 }),
      ],
    });
    const { blocks } = (await a.api('GET', `/pages/${body.page.id}/blocks`)).body;
    expect(blocks.map((x) => x.properties)).toEqual([{ open: false }, { indent: 1 }, {}, { icon: '🔥' }, {}, { header: true }, { indent: 6 }]);
    expect(body.page.content).toBe('Open me Inside bold Said Mind a b\n1 2 deep');
  });
});

describe('notifications', () => {
  let h, owner, friend;
  beforeAll(async () => {
    h = await startHarness();
    owner = await h.signUp({ name: 'Asha', verified: true });
    friend = await h.signUp({ name: 'Ben' });
  });
  afterAll(() => h?.close());
  const news = async (u) => (await u.api('GET', '/notifications')).body.notifications;

  it('tells an invited person once their address is confirmed, and the owner when they come', async () => {
    const { page } = (await owner.api('POST', '/pages', { title: 'Biology', icon: '🧬' })).body;
    await owner.api('POST', `/pages/${page.id}/share/people`, { email: friend.email, role: 'edit' });
    expect(await news(friend)).toEqual([]);
    await h.stack.pg.query('UPDATE neon_auth."user" SET "emailVerified" = TRUE WHERE id = $1', [friend.id]);
    const [invite, ...rest] = await news(friend);
    expect(rest).toEqual([]);
    expect(invite).toMatchObject({ kind: 'invite', read_at: null, data: { page_id: page.id, title: 'Biology', person: 'Asha', role: 'edit' } });
    expect(await news(friend)).toHaveLength(1);
    expect((await friend.api('GET', '/shared')).body.shared[0].unopened).toBe(true);

    const { blocks, revision } = (await friend.api('GET', `/pages/${page.id}/blocks`)).body;
    await friend.api('GET', `/pages/${page.id}/blocks`);
    expect((await friend.api('GET', '/shared')).body.shared[0].unopened).toBe(false);
    for (let i = 0; i < 2; i++) await friend.api('PUT', `/pages/${page.id}/blocks`, { base_revision: revision + i, blocks: [{ ...blocks[0], content: `x${i}` }] });
    expect((await news(owner)).map((n) => n.kind).sort()).toEqual(['edited', 'opened']);
    // Reading one's own page is no news.
    await owner.api('GET', `/pages/${page.id}/blocks`);
    expect(await news(owner)).toHaveLength(2);

    await friend.api('POST', '/notifications/read', { ids: [invite.id] });
    expect((await news(friend))[0].read_at).not.toBeNull();
    await owner.api('POST', '/notifications/read', { ids: [invite.id] });
    expect((await news(owner)).every((n) => !n.read_at)).toBe(true);
    await owner.api('POST', '/notifications/read', {});
    await owner.api('DELETE', '/notifications');
    expect(await news(owner)).toEqual([]);
  });

  it('forgets an invitation that was taken back', async () => {
    const { page } = (await owner.api('POST', '/pages', { title: 'Secret' })).body;
    const { people } = (await owner.api('POST', `/pages/${page.id}/share/people`, { email: friend.email })).body;
    expect((await news(friend)).some((n) => n.data.title === 'Secret')).toBe(true);
    await owner.api('DELETE', `/pages/${page.id}/share/people/${people[0].id}`);
    expect((await news(friend)).some((n) => n.data.title === 'Secret')).toBe(false);
  });

  it('reminds of a deadline on its day, once, even after the list was cleared', async () => {
    h.clock.now = new Date('2031-05-05T20:00:00Z');
    // Already the 6th in this person's time zone.
    for (const [title, due_date] of [['Due', '2031-05-06'], ['Later', '2031-05-07']]) await owner.api('POST', '/deadlines', { title, due_date, mode: 'Personal' });
    expect((await news(owner)).map((n) => n.data.title)).toEqual(['Due']);
    await owner.api('POST', '/notifications/read', {});
    await owner.api('DELETE', '/notifications');
    expect(await news(owner)).toEqual([]);
    h.clock.now = null;
  });

  it('keeps “Shared” for the shared space', async () => {
    expect((await owner.api('POST', '/modes', { name: 'shared', tone: 'teal', symbol: 'star' })).status).toBe(400);
    expect((await owner.api('PATCH', '/modes/Work', { name: 'Shared' })).status).toBe(400);
  });
});
