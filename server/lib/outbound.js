import https from 'node:https';
import dns from 'node:dns/promises';
import net from 'node:net';
import { badRequest } from './http.js';
import { isCalendar } from './ics.js';

/**
 * Sends messages to, and reads calendars from, addresses that users type in. Such an address must never reach the server's own
 * network, so the name is looked up here, every answer is checked, and the connection is made to exactly
 * the address that was checked. A redirect is a new address
 * and is checked like the first. Messages never follow one.
 */

const TIMEOUT_MS = 8000;
const MAX_REPLY = 2048;
const MAX_CALENDAR = 5 * 1024 * 1024;
const MAX_HOPS = 3;

/** The other website was away or slow. Trying again later may work. */
export class TemporaryError extends Error {}
/** The other website refused, or the address may not be used. */
export class DeliveryError extends Error {}

const blocked = new net.BlockList();
for (const [range, bits] of [
  ['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16], ['172.16.0.0', 12], ['192.0.0.0', 24], ['192.0.2.0', 24],
  ['192.88.99.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15], ['198.51.100.0', 24], ['203.0.113.0', 24], ['224.0.0.0', 4], ['240.0.0.0', 4],
]) blocked.addSubnet(/** @type {string} */ (range), /** @type {number} */ (bits), 'ipv4');
// Of IPv6, only the public range is allowed, without the parts of it that carry an IPv4 address inside.
const publicV6 = new net.BlockList();
publicV6.addSubnet('2000::', 3, 'ipv6');
for (const [range, bits] of [['2001::', 23], ['2001:db8::', 32], ['2002::', 16], ['3fff::', 20]]) blocked.addSubnet(/** @type {string} */ (range), /** @type {number} */ (bits), 'ipv6');

/** Whether an address belongs to the open internet. */
export function isPublicAddress(address) {
  const family = net.isIP(address);
  if (family === 4) return !blocked.check(address, 'ipv4');
  if (family === 6) return publicV6.check(address, 'ipv6') && !blocked.check(address, 'ipv6');
  return false;
}

/** Checks an address when it is saved. What it points at is checked again every time it is used. */
export function webhookUrl(value) {
  let url;
  try {
    url = new URL(String(value ?? '').trim());
  } catch {
    throw badRequest('Paste the whole address, starting with https://.');
  }
  if (url.protocol !== 'https:') throw badRequest('The address must start with https://.');
  if (url.username || url.password) throw badRequest('The address can’t contain a user name or password.');
  if (url.port) throw badRequest('The address can’t contain a port number.');
  const host = url.hostname.replace(/^\[|\]$/g, '');
  if (net.isIP(host) ? !isPublicAddress(host) : !/\.[a-z][a-z0-9-]*$/i.test(host)) throw badRequest('That address isn’t on the public internet.');
  if (url.href.length > 2000) throw badRequest('That address is too long.');
  url.hash = '';
  return url.href;
}

/** @typedef {{ status: number, location: string | undefined, text: string, host: string }} Reply */

/**
 * @param {object} [options] For tests.
 * @param {(host: string) => Promise<{ address: string, family: number }[]>} [options.resolve]
 * @param {(address: string) => boolean} [options.allow]
 * @param {import('node:https').RequestOptions} [options.request]
 */
function createRequester({ resolve = (host) => dns.lookup(host, { all: true, verbatim: true }), allow = isPublicAddress, request = {} } = {}) {
  /**
   * @param {string} address
   * @param {{ body?: Buffer, keep: number, strict?: boolean }} options `strict` refuses a reply longer than `keep` instead of cutting it off.
   * @returns {Promise<Reply>}
   */
  return async function ask(address, { body, keep, strict = false }) {
    const url = new URL(address);
    if (url.protocol !== 'https:') throw new DeliveryError('The address must start with https://.');
    const host = url.hostname.replace(/^\[|\]$/g, '');
    let found;
    try {
      found = net.isIP(host) ? [{ address: host, family: net.isIP(host) }] : await resolve(host);
    } catch {
      throw new TemporaryError(`${host} could not be found.`);
    }
    if (!found.length || !found.every((a) => allow(a.address))) throw new DeliveryError('That address isn’t on the public internet.');
    const [target] = found;

    return new Promise((done, fail) => {
      const req = https.request(url, {
        method: body ? 'POST' : 'GET', agent: false,
        headers: { ...(body ? { 'Content-Type': 'application/json', 'Content-Length': body.length } : { Accept: 'text/calendar, text/plain;q=0.8, */*;q=0.5', 'Accept-Encoding': 'identity' }), 'User-Agent': 'Orbyt' },
        // The name was looked up above. A second lookup could give a different answer.
        lookup: (_, options, callback) => (options.all ? callback(null, [target]) : callback(null, target.address, target.family)),
        ...request,
      }, (res) => {
        /** @type {Buffer[]} */
        const chunks = [];
        let size = 0;
        const answer = () => done({ status: res.statusCode ?? 0, location: res.headers.location, text: Buffer.concat(chunks).toString('utf8'), host });
        // What a message is answered with doesn’t matter, only whether it was accepted.
        if (body) answer();
        res.on('data', (chunk) => {
          size += chunk.length;
          if (size <= keep) { if (!body) chunks.push(chunk); return; }
          if (strict) fail(new DeliveryError(`What ${host} sent is too large.`));
          res.destroy();
        });
        res.on('end', answer);
        res.on('error', () => fail(new TemporaryError(`${host} stopped answering.`)));
      });
      const timer = setTimeout(() => req.destroy(new Error('timeout')), TIMEOUT_MS);
      req.on('close', () => clearTimeout(timer));
      req.on('error', () => fail(new TemporaryError(`${host} did not answer.`)));
      req.end(body);
    });
  };
}

/** Posts JSON and says nothing about the reply except whether it was accepted. */
export function createSender(options) {
  const ask = createRequester(options);
  return async function send(address, body) {
    const { status, host } = await ask(address, { body: Buffer.from(JSON.stringify(body)), keep: MAX_REPLY });
    if (status >= 200 && status < 300) return;
    if (status >= 300 && status < 400) throw new DeliveryError(`${host} sent the message elsewhere, which Orbyt doesn’t follow. Check the address.`);
    if (status === 429 || status >= 500) throw new TemporaryError(`${host} is busy (${status}).`);
    throw new DeliveryError(status === 404 || status === 410 ? `${host} says that address no longer exists.` : `${host} refused the message (${status}).`);
  };
}

/** Reads a calendar. Only calendars: what any other page says is never passed on. */
export function createCalendarFetcher(options) {
  const ask = createRequester(options);
  return async function fetchCalendar(address) {
    let url = address;
    for (let hop = 0; hop <= MAX_HOPS; hop++) {
      const { status, location, text, host } = await ask(url, { keep: MAX_CALENDAR, strict: true });
      if (status >= 200 && status < 300) {
        if (!isCalendar(text)) throw new DeliveryError(`${host} answered with something that isn’t a calendar. Copy the address that ends in .ics.`);
        return text;
      }
      if (status >= 300 && status < 400 && location) {
        try {
          url = webhookUrl(new URL(location, url).href);
        } catch {
          throw new DeliveryError(`${host} sent Orbyt to an address it can’t use.`);
        }
        continue;
      }
      if (status === 429 || status >= 500) throw new TemporaryError(`${host} is busy (${status}).`);
      throw new DeliveryError(status === 404 || status === 410 ? `${host} says that calendar no longer exists.` : `${host} didn’t allow Orbyt to read that calendar (${status}).`);
    }
    throw new DeliveryError('That address leads round in circles.');
  };
}
