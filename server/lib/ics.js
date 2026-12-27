import { addDays, isTimeZone, weekdayOf, zonedParts, zonedTimeToInstant } from './dates.js';

/**
 * Reads the calendar format that Google, Outlook, Apple and most school systems publish (RFC 5545),
 * including repeating events, their exceptions and time zones.
 */

const DAY = 86_400_000;
const CODES = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA'];
/** Enough for something daily over fifty years. */
const MAX_STEPS = 20_000;

/** Names that Outlook uses instead of the usual ones. */
const WINDOWS_ZONES = {
  'India Standard Time': 'Asia/Kolkata', 'UTC': 'UTC', 'GMT Standard Time': 'Europe/London', 'Greenwich Standard Time': 'Atlantic/Reykjavik',
  'W. Europe Standard Time': 'Europe/Berlin', 'Romance Standard Time': 'Europe/Paris', 'Central Europe Standard Time': 'Europe/Budapest', 'Central European Standard Time': 'Europe/Warsaw',
  'E. Europe Standard Time': 'Europe/Chisinau', 'GTB Standard Time': 'Europe/Bucharest', 'FLE Standard Time': 'Europe/Kiev', 'Turkey Standard Time': 'Europe/Istanbul', 'Russian Standard Time': 'Europe/Moscow',
  'Eastern Standard Time': 'America/New_York', 'Central Standard Time': 'America/Chicago', 'Mountain Standard Time': 'America/Denver', 'US Mountain Standard Time': 'America/Phoenix', 'Pacific Standard Time': 'America/Los_Angeles',
  'Alaskan Standard Time': 'America/Anchorage', 'Hawaiian Standard Time': 'Pacific/Honolulu', 'Atlantic Standard Time': 'America/Halifax', 'E. South America Standard Time': 'America/Sao_Paulo', 'Argentina Standard Time': 'America/Buenos_Aires', 'SA Pacific Standard Time': 'America/Bogota',
  'Arabian Standard Time': 'Asia/Dubai', 'Arab Standard Time': 'Asia/Riyadh', 'Israel Standard Time': 'Asia/Jerusalem', 'Egypt Standard Time': 'Africa/Cairo', 'South Africa Standard Time': 'Africa/Johannesburg', 'W. Central Africa Standard Time': 'Africa/Lagos', 'E. Africa Standard Time': 'Africa/Nairobi',
  'Pakistan Standard Time': 'Asia/Karachi', 'Sri Lanka Standard Time': 'Asia/Colombo', 'Nepal Standard Time': 'Asia/Kathmandu', 'Bangladesh Standard Time': 'Asia/Dhaka', 'SE Asia Standard Time': 'Asia/Bangkok', 'Singapore Standard Time': 'Asia/Singapore',
  'China Standard Time': 'Asia/Shanghai', 'Taipei Standard Time': 'Asia/Taipei', 'Tokyo Standard Time': 'Asia/Tokyo', 'Korea Standard Time': 'Asia/Seoul', 'AUS Eastern Standard Time': 'Australia/Sydney', 'E. Australia Standard Time': 'Australia/Brisbane', 'Cen. Australia Standard Time': 'Australia/Adelaide', 'W. Australia Standard Time': 'Australia/Perth', 'New Zealand Standard Time': 'Pacific/Auckland',
};

/** One line into its name, parameters and value. A quoted parameter may hold colons and semicolons. */
function readLine(line) {
  let quoted = false;
  let at = -1;
  const cuts = [];
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (c === '"') quoted = !quoted;
    else if (!quoted && c === ';') cuts.push(i);
    else if (!quoted && c === ':') { at = i; break; }
  }
  if (at < 1) return null;
  const parts = [];
  let from = 0;
  for (const cut of [...cuts, at]) { parts.push(line.slice(from, cut)); from = cut + 1; }
  const params = {};
  for (const p of parts.slice(1)) {
    const eq = p.indexOf('=');
    if (eq > 0) params[p.slice(0, eq).toUpperCase()] = p.slice(eq + 1).replace(/^"|"$/g, '');
  }
  return { name: parts[0].toUpperCase(), params, value: line.slice(at + 1) };
}

const plain = (v = '', max = 200) => v.replace(/\\([\\;,nN])/g, (_, c) => (c === 'n' || c === 'N' ? ' ' : c)).replace(/\s+/g, ' ').trim().slice(0, max);
/** The same, one line under the other. */
const paragraphs = (v = '', max = 500) => v.slice(0, max).split(/\\n/i).map((l) => plain(l, max)).filter(Boolean).join('\n');

function zoneFinder(offsets, home) {
  const known = new Map();
  return (id) => {
    if (!id) return home;
    if (!known.has(id)) {
      const name = id.replace(/^\/+/, '');
      const tail = name.split('/').slice(-2).join('/');
      known.set(id, [name, tail, WINDOWS_ZONES[name], offsets.get(id)].find((z) => z && isTimeZone(z)) ?? home);
    }
    return known.get(id);
  };
}

/** `20260105`, `20260105T090000` or `20260105T090000Z`. */
function readTime(prop, zoneOf) {
  const m = /^(\d{4})(\d\d)(\d\d)(?:T(\d\d)(\d\d)\d\d(Z)?)?$/.exec(prop.value.trim());
  if (!m) return null;
  const date = `${m[1]}-${m[2]}-${m[3]}`;
  if (Number.isNaN(Date.parse(`${date}T00:00:00Z`))) return null;
  if (m[4] === undefined) return { date, allDay: true, hour: 0, minute: 0, zone: 'UTC' };
  return { date, allDay: false, hour: +m[4], minute: +m[5], zone: m[6] ? 'UTC' : zoneOf(prop.params.TZID) };
}
const instantOf = (t, date = t.date) => (t.zone === 'UTC' ? Date.parse(`${date}T00:00:00Z`) + (t.hour * 60 + t.minute) * 60_000 : zonedTimeToInstant(date, t.hour, t.minute, t.zone).getTime());

function readDuration(value) {
  const m = /^\+?P(?:(\d+)W)?(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/.exec(value.trim());
  return m ? ((+(m[1] ?? 0) * 7 + +(m[2] ?? 0)) * 24 * 60 + +(m[3] ?? 0) * 60 + +(m[4] ?? 0)) * 60_000 + +(m[5] ?? 0) * 1000 : 0;
}

const num = (dateStr) => Date.parse(`${dateStr}T00:00:00Z`) / DAY;
const str = (day) => new Date(day * DAY).toISOString().slice(0, 10);
const lastOf = (y, m) => new Date(Date.UTC(y, m, 0)).getUTCDate();

function readRule(value) {
  const r = Object.fromEntries(value.split(';').map((p) => p.split('=')).filter((p) => p.length === 2).map(([k, v]) => [k.toUpperCase(), v]));
  const list = (v) => (v ? v.split(',').map(Number).filter(Number.isInteger) : null);
  return {
    freq: r.FREQ, every: Math.max(1, Number.parseInt(r.INTERVAL ?? '1', 10) || 1), count: r.COUNT ? Number.parseInt(r.COUNT, 10) : null, until: r.UNTIL ?? null,
    days: r.BYDAY ? r.BYDAY.split(',').map((d) => /^([+-]?\d+)?(SU|MO|TU|WE|TH|FR|SA)$/.exec(d.trim())).filter(Boolean).map((m) => ({ nth: m[1] ? +m[1] : 0, day: CODES.indexOf(m[2]) })) : null,
    monthDays: list(r.BYMONTHDAY), months: list(r.BYMONTH), pick: list(r.BYSETPOS), weekStart: Math.max(0, CODES.indexOf(r.WKST ?? 'MO')),
  };
}

/** The days of one month that a rule names, in order. */
function daysInMonth(rule, y, m, fallbackDay) {
  const last = lastOf(y, m);
  const first = Date.UTC(y, m - 1, 1) / DAY;
  let days = Array.from({ length: last }, (_, i) => i + 1);
  if (!rule.monthDays && !rule.days) return fallbackDay <= last ? [first + fallbackDay - 1] : [];
  if (rule.monthDays) days = days.filter((d) => rule.monthDays.includes(d) || rule.monthDays.includes(d - last - 1));
  if (rule.days) {
    days = days.filter((d) => rule.days.some(({ nth, day }) => new Date((first + d - 1) * DAY).getUTCDay() === day && (!nth || Math.ceil(d / 7) === nth || -Math.ceil((last - d + 1) / 7) === nth)));
  }
  return days.map((d) => first + d - 1);
}

/** Days on which a rule happens, up to `to`. Days before `from` may be left out, unless they have to be counted. */
function* ruleDays(rule, startDate, from, to) {
  const start = num(startDate);
  const [y, m, d] = startDate.split('-').map(Number);
  const inMonth = (day) => !rule.months || rule.months.includes(new Date(day * DAY).getUTCMonth() + 1);
  const skipTo = (length) => (rule.count ? 0 : Math.max(0, Math.floor((from - start) / (length * rule.every)) - 1));
  for (let k = skipTo({ DAILY: 1, WEEKLY: 7, MONTHLY: 31, YEARLY: 366 }[rule.freq] ?? 1), steps = 0; steps < MAX_STEPS; k++, steps++) {
    let days = [];
    let period;
    if (rule.freq === 'DAILY') {
      period = start + k * rule.every;
      const at = new Date(period * DAY);
      const last = lastOf(at.getUTCFullYear(), at.getUTCMonth() + 1);
      if ((!rule.days || rule.days.some((x) => x.day === at.getUTCDay())) && (!rule.monthDays || rule.monthDays.includes(at.getUTCDate()) || rule.monthDays.includes(at.getUTCDate() - last - 1))) days = [period];
    } else if (rule.freq === 'WEEKLY') {
      period = start - ((weekdayOf(startDate) - rule.weekStart + 7) % 7) + k * 7 * rule.every;
      const wanted = rule.days ? rule.days.map((x) => x.day) : [weekdayOf(startDate)];
      days = [...new Set(wanted.map((w) => period + ((w - rule.weekStart + 7) % 7)))].sort((a, b) => a - b);
    } else if (rule.freq === 'MONTHLY') {
      const month = m - 1 + k * rule.every;
      period = Date.UTC(y, month, 1) / DAY;
      const at = new Date(period * DAY);
      days = daysInMonth(rule, at.getUTCFullYear(), at.getUTCMonth() + 1, d);
    } else if (rule.freq === 'YEARLY') {
      const year = y + k * rule.every;
      period = Date.UTC(year, 0, 1) / DAY;
      const months = rule.months ?? (rule.days || rule.monthDays ? Array.from({ length: 12 }, (_, i) => i + 1) : [m]);
      days = [...months].sort((a, b) => a - b).flatMap((month) => daysInMonth(rule, year, month, d));
    } else return;
    if (period > to) return;
    days = days.filter(inMonth);
    if (rule.pick) days = rule.pick.map((p) => days.at(p > 0 ? p - 1 : p)).filter((x) => x !== undefined).sort((a, b) => a - b);
    for (const day of days) if (day >= start) yield day;
  }
}

/** Every time one event starts between two days, as instants keyed to their date. */
function* occurrences(event, fromDay, toDay, zoneOf) {
  const { start } = event;
  const at = (day) => ({ date: str(day), ms: instantOf(start, str(day)) });
  const first = num(start.date);
  if (!event.rule) {
    if (first >= fromDay && first <= toDay) yield at(first);
  } else {
    const rule = readRule(event.rule);
    const until = rule.until ? readTime({ value: rule.until, params: {} }, () => start.zone) : null;
    // An end without a time includes that whole day.
    const ended = (day) => until && (until.allDay || start.allDay ? day > num(until.date) : instantOf(start, str(day)) > instantOf(until));
    let seen = 0;
    let sawFirst = false;
    // The start always counts, even when the rule itself would not have picked it.
    const days = function* () {
      for (const day of ruleDays(rule, start.date, fromDay, toDay)) {
        if (!sawFirst) { sawFirst = true; if (day !== first && (rule.count || first >= fromDay)) yield first; }
        yield day;
      }
      if (!sawFirst) yield first;
    };
    for (const day of days()) {
      if (rule.count && seen >= rule.count) break;
      seen += 1;
      if (day > toDay || ended(day)) break;
      if (day >= fromDay) yield at(day);
    }
  }
  for (const extra of event.extra) {
    const t = readTime(extra, zoneOf);
    if (t && num(t.date) >= fromDay && num(t.date) <= toDay) yield { date: t.date, ms: instantOf(t) };
  }
}

export const isCalendar = (textValue) => /^\uFEFF?\s*BEGIN:VCALENDAR/i.test(textValue);

/**
 * What happens between two instants.
 * @param {string} source
 * @param {{ from: Date, to: Date, timezone: string, limit?: number }} options `timezone` is used for times that name none.
 * @returns {{ name: string | null, events: { id: string, title: string, start: string, end: string, allDay: boolean, place: string, about: string, url: string | null }[] }}
 */
export function readCalendar(source, { from, to, timezone, limit = 200 }) {
  const lines = source.replace(/\r?\n[ \t]/g, '').split(/\r?\n/);
  let name = null;
  const raw = [];
  const offsets = new Map();
  const stack = [];
  let event = null;
  let zone = null;
  for (const line of lines) {
    const p = readLine(line);
    if (!p) continue;
    if (p.name === 'BEGIN') {
      stack.push(p.value.trim().toUpperCase());
      if (stack.at(-1) === 'VEVENT') event = { extra: [], except: [] };
      if (stack.at(-1) === 'VTIMEZONE') zone = {};
      continue;
    }
    if (p.name === 'END') {
      const ended = stack.pop();
      if (ended === 'VEVENT' && event) { raw.push(event); event = null; }
      if (ended === 'VTIMEZONE' && zone) { if (zone.id && zone.offset) offsets.set(zone.id, zone.offset); zone = null; }
      continue;
    }
    const inside = stack.at(-1);
    if (inside === 'VCALENDAR' && p.name === 'X-WR-CALNAME') name = plain(p.value, 60) || null;
    else if (inside === 'VTIMEZONE' && zone && p.name === 'TZID') zone.id = p.value;
    else if (inside === 'STANDARD' && zone && p.name === 'TZOFFSETTO') zone.offset = p.value.replace(/^([+-]\d\d)(\d\d).*$/, '$1:$2');
    else if (inside === 'VEVENT' && event) {
      if (p.name === 'EXDATE' || p.name === 'RDATE') {
        const into = p.name === 'EXDATE' ? event.except : event.extra;
        for (const value of p.value.split(',')) into.push({ value: value.split('/')[0], params: p.params });
      } else if (['UID', 'SUMMARY', 'DTSTART', 'DTEND', 'DURATION', 'RRULE', 'LOCATION', 'STATUS', 'RECURRENCE-ID', 'URL', 'TRANSP', 'DESCRIPTION'].includes(p.name)) event[p.name] ??= p;
    }
  }

  const zoneOf = zoneFinder(offsets, timezone);
  const all = [];
  const moved = new Map();
  for (const e of raw) {
    const start = e.DTSTART && readTime(e.DTSTART, zoneOf);
    if (!start) continue;
    const end = e.DTEND && readTime(e.DTEND, zoneOf);
    const length = end && end.allDay === start.allDay ? instantOf(end) - instantOf(start) : e.DURATION ? readDuration(e.DURATION.value) : start.allDay ? DAY : 0;
    const uid = e.UID?.value.trim() || `${e.SUMMARY?.value ?? ''}${e.DTSTART.value}`;
    const replaces = e['RECURRENCE-ID'] && readTime(e['RECURRENCE-ID'], zoneOf);
    if (replaces) {
      if (!moved.has(uid)) moved.set(uid, new Set());
      moved.get(uid).add(instantOf(replaces));
    }
    if (/^CANCELLED$/i.test(e.STATUS?.value.trim() ?? '')) continue;
    all.push({ uid, start, length: Math.max(0, length), replaces, rule: replaces ? null : e.RRULE?.value ?? null, extra: e.extra, except: e.except, title: plain(e.SUMMARY?.value) || 'Busy', place: plain(e.LOCATION?.value), about: paragraphs(e.DESCRIPTION?.value), url: /^https?:\/\//i.test(e.URL?.value ?? '') ? e.URL.value.trim().slice(0, 500) : null });
  }

  const today = zonedParts(from, timezone).date;
  const lastDay = zonedParts(to, timezone).date;
  const events = [];
  for (const e of all) {
    // A day either side, because the event may be written in another time zone.
    const fromDay = num(today) - Math.ceil(e.length / DAY) - 1;
    const skip = new Set(e.except.map((x) => readTime(x, zoneOf)).filter(Boolean).map((t) => instantOf(t)));
    if (!e.replaces) for (const ms of moved.get(e.uid) ?? []) skip.add(ms);
    for (const o of occurrences(e, fromDay, num(lastDay) + 1, zoneOf)) {
      if (skip.has(o.ms)) continue;
      const days = Math.max(1, Math.round(e.length / DAY));
      const endDate = addDays(o.date, days);
      if (e.start.allDay ? endDate <= today || o.date > lastDay : o.ms + e.length < from.getTime() || o.ms >= to.getTime()) continue;
      events.push({
        id: `${e.uid.slice(0, 120)}@${o.ms}`, title: e.title, allDay: e.start.allDay, place: e.place, about: e.about, url: e.url,
        start: e.start.allDay ? o.date : new Date(o.ms).toISOString(), end: e.start.allDay ? endDate : new Date(o.ms + e.length).toISOString(),
      });
    }
  }
  events.sort((a, b) => a.start.localeCompare(b.start) || a.title.localeCompare(b.title));
  return { name, events: events.slice(0, limit) };
}
