import https from 'node:https';
import http from 'node:http';
import net from 'node:net';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { DeliveryError, TemporaryError, createCalendarFetcher } from '../../server/lib/outbound.js';
import { COUNTRIES, countryOf, createHolidays, readHolidays } from '../../server/services/holidays.js';
import { startHarness } from '../support/harness.js';

const ICS = 'BEGIN:VCALENDAR\r\nX-WR-CALNAME:Timetable\r\nBEGIN:VEVENT\r\nUID:a\r\nSUMMARY:Physics lab\r\nDTSTART;TZID=Asia/Kolkata:20270104T090000\r\nDURATION:PT1H\r\nEND:VEVENT\r\nEND:VCALENDAR\r\n';
const SECRET = 'https://calendar.example.com/private-9f2c/basic.ics';
const day = (date, name, about = 'Public holiday', end = '') => `BEGIN:VEVENT\r\nUID:${date}${name}\r\nSUMMARY:${name}\r\nDTSTART;VALUE=DATE:${date}\r\n${end && `DTEND;VALUE=DATE:${end}\r\n`}DESCRIPTION:${about}\r\nEND:VEVENT\r\n`;
const calendar = (...days) => `BEGIN:VCALENDAR\r\n${days.join('')}END:VCALENDAR\r\n`;

describe('fetching a calendar', () => {
  it('reads calendars only, follows checked redirects only, and stops at a limit', async () => {
    let answer;
    const seen = [];
    const server = http.createServer((req, res) => { seen.push(`${req.headers.host}${req.url}`); answer(req, res); });
    await new Promise((r) => server.listen(0, '127.0.0.1', () => r(undefined)));
    const agent = Object.assign(new https.Agent(), { createConnection: () => net.connect(/** @type {any} */ (server.address()).port, '127.0.0.1') });
    const read = createCalendarFetcher({ resolve: async (host) => [{ address: host === 'inside.example.com' ? '10.0.0.5' : '8.8.8.8', family: 4 }], request: { agent } });
    answer = (_, res) => res.end(ICS);
    expect(await read(SECRET)).toBe(ICS);
    answer = (_, res) => res.end('<html>secret admin page</html>');
    await expect(read(SECRET)).rejects.toThrow(/isn’t a calendar/);
    answer = (req, res) => (req.url === '/next.ics' ? res.end(ICS) : res.writeHead(302, { location: '/next.ics' }).end());
    expect(await read(SECRET)).toBe(ICS);
    for (const location of ['http://calendar.example.com/a', 'https://127.0.0.1/a', 'https://inside.example.com/a', 'https://localhost/']) {
      seen.length = 0;
      answer = (_, res) => res.writeHead(302, { location }).end();
      await expect(read(SECRET), location).rejects.toBeInstanceOf(DeliveryError);
      expect(seen).toHaveLength(1);
    }
    answer = (_, res) => res.writeHead(302, { location: SECRET }).end();
    await expect(read(SECRET)).rejects.toThrow(/circles/);
    answer = (_, res) => res.end(`${ICS}${'x'.repeat(6 * 1024 * 1024)}`);
    await expect(read(SECRET)).rejects.toThrow(/too large/);
    for (const [code, kind] of [[401, DeliveryError], [404, DeliveryError], [503, TemporaryError]]) {
      answer = (_, res) => res.writeHead(code).end();
      await expect(read(SECRET)).rejects.toBeInstanceOf(kind);
    }
    server.close();
    server.closeAllConnections();
  });
});

describe('reading holidays', () => {
  it('tells days off from observances, and says where or how sure', () => {
    const days = readHolidays(calendar(
      day('20270126', 'Republic Day'), day('20270214', 'Valentine\'s Day', 'Observance\\nTo hide observances\\, go to Google Calendar Settings'),
      day('20270311', 'Eid', 'Public holiday\\nDate is tentative and may change.'), day('20270215', 'Family Day', 'Public holiday in Alberta\\, Ontario'),
      day('20270101', 'New Year', 'Observance'), day('20270101', 'New Year'), day('20271001', 'Golden Week', 'Public holiday', '20271004'),
    ));
    expect(days.map((d) => [d.date, d.name, d.public, d.note])).toEqual([
      ['2027-01-01', 'New Year', true, ''], ['2027-01-26', 'Republic Day', true, ''], ['2027-02-14', 'Valentine\'s Day', false, ''], ['2027-02-15', 'Family Day', true, 'Alberta, Ontario'],
      ['2027-03-11', 'Eid', true, 'Date may change'], ['2027-10-01', 'Golden Week', true, ''], ['2027-10-02', 'Golden Week', true, ''], ['2027-10-03', 'Golden Week', true, ''],
    ]);
  });

  it('finds the country of a time zone', () => {
    expect(['Asia/Kolkata', 'Asia/Calcutta', 'America/New_York', 'Europe/London', 'Asia/Singapore', 'Australia/Sydney', 'Asia/Dubai', 'UTC', 'Nowhere/None'].map(countryOf)).toEqual(['IN', 'IN', 'US', 'GB', 'SG', 'AU', 'AE', null, null]);
    expect(COUNTRIES.length).toBeGreaterThan(60);
  });
});

describe('the holiday calendar', () => {
  let h;
  let asked = [];
  let answer;
  let time = 0;
  const problems = [];
  beforeAll(async () => {
    h = await startHarness({ holidays: createHolidays({ fetchCalendar: async (url) => { asked.push(url); return answer(url); }, clock: () => time, onProblem: (err) => problems.push(err.message) }) });
  });
  beforeEach(() => { asked = []; time += 48 * 3600_000; answer = () => calendar(day('20270126', 'Republic Day'), day('20261225', 'Christmas'), day('20280126', 'Republic Day'), day('20280815', 'Independence Day')); });
  afterAll(() => h.close());

  it('needs no setup: the time zone chooses the country, and one answer serves everyone', async () => {
    const [a, b] = [await h.signUp(), await h.signUp()];
    const [one, two] = await Promise.all([a.api('GET', '/holidays?year=2027'), b.api('GET', '/holidays?year=2027')]);
    expect(one.body).toMatchObject({ country: 'IN', days: [{ date: '2026-12-25' }, { date: '2027-01-26', name: 'Republic Day', public: true }, { date: '2028-01-26' }] });
    expect(one.body.countries).toContainEqual({ code: 'IN', name: 'India' });
    expect(two.body.days).toEqual(one.body.days);
    expect((await a.api('GET', '/holidays?year=2028&country=IN')).body.days).toMatchObject([{ name: 'Republic Day' }, { name: 'Independence Day' }]);
    expect(asked).toEqual(['https://calendar.google.com/calendar/ical/en.indian%23holiday%40group.v.calendar.google.com/public/basic.ics']);
  });

  it('shows another country, and refuses what isn’t one', async () => {
    const a = await h.signUp();
    expect((await a.api('GET', '/holidays?year=2027&country=JP')).body.country).toBe('JP');
    expect(asked[0]).toContain('en.japanese%23');
    for (const q of ['year=2027&country=ZZ', 'year=2027&country=constructor', 'year=2027&country=../x', 'year=1', 'year=x', '']) expect((await a.api('GET', `/holidays?${q}`)).status).toBe(400);
    expect((await h.call(null, 'GET', '/api/workspace/holidays?year=2027')).status).toBe(401);
    expect(asked).toHaveLength(1);
    await a.api('PATCH', '', { timezone: 'UTC' });
    expect((await a.api('GET', '/holidays?year=2027')).body).toMatchObject({ country: null, days: [] });
  });

  it('keeps what it knew when the source is down, and does not ask again at once', async () => {
    const a = await h.signUp();
    answer = () => { throw new TemporaryError('busy'); };
    expect(await a.api('GET', '/holidays?year=2027&country=PE')).toMatchObject({ status: 503, body: { code: 'holidays_unavailable' } });
    await a.api('GET', '/holidays?year=2027&country=PE');
    expect(asked).toHaveLength(1);
    expect(problems).toContain('busy');
    time += 6 * 60_000;
    answer = () => calendar(day('20270728', 'Independence Day'));
    expect((await a.api('GET', '/holidays?year=2027&country=PE')).body.days).toHaveLength(1);
    time += 25 * 3600_000;
    answer = () => { throw new DeliveryError('gone'); };
    expect((await a.api('GET', '/holidays?year=2027&country=PE')).body.days).toHaveLength(1);
  });

  it('remembers the country chosen for the calendar', async () => {
    const a = await h.signUp();
    const tiles = (country) => ({ widgets: [{ id: 'c', type: 'agenda', title: 'Calendar', enabled: true, settings: { size: 4, country } }] });
    const saved = async (country) => (await a.api('PUT', '/interface', { mode: 'Personal', dashboard_layout: tiles(country) })).body;
    expect(JSON.stringify(await saved('JP'))).toContain('"country":"JP"');
    expect(JSON.stringify(await saved('ZZ'))).not.toContain('country');
  });
});
