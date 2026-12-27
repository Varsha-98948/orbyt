import { readCalendar } from '../lib/ics.js';
import { addDays } from '../lib/dates.js';
import { HttpError, badRequest } from '../lib/http.js';

/** Holidays of every country, from the public calendars Google publishes. No account or key is needed. */

/** What Google calls each country’s calendar. */
const CALENDARS = {
  AE: 'ae', AR: 'ar', AT: 'austrian', AU: 'australian', BD: 'bd', BE: 'be', BG: 'bulgarian', BH: 'bh', BR: 'brazilian', CA: 'canadian', CH: 'ch', CL: 'cl', CN: 'china',
  CO: 'co', CZ: 'czech', DE: 'german', DK: 'danish', EG: 'eg', ES: 'spain', ET: 'et', FI: 'finnish', FR: 'french', GB: 'uk', GH: 'gh', GR: 'greek', HK: 'hong_kong', HU: 'hungarian',
  ID: 'indonesian', IE: 'irish', IN: 'indian', IT: 'italian', JP: 'japanese', KE: 'ke', KR: 'south_korea', KW: 'kw', LK: 'lk', LU: 'lu', MX: 'mexican', MY: 'malaysia', NG: 'ng',
  NL: 'dutch', NO: 'norwegian', NP: 'np', NZ: 'new_zealand', OM: 'om', PE: 'pe', PH: 'philippines', PK: 'pk', PL: 'polish', PT: 'portuguese', QA: 'qa', RO: 'romanian', RU: 'russian',
  SA: 'saudiarabian', SE: 'swedish', SG: 'singapore', SK: 'slovak', TH: 'th', TR: 'turkish', TW: 'taiwan', UA: 'ukrainian', US: 'usa', VN: 'vietnamese', ZA: 'sa',
};
export const COUNTRIES = Object.keys(CALENDARS);
export const isCountry = (v) => typeof v === 'string' && Object.hasOwn(CALENDARS, v);
const addressOf = (country) => `https://calendar.google.com/calendar/ical/en.${CALENDARS[country]}%23holiday%40group.v.calendar.google.com/public/basic.ics`;

const NAMES = new Intl.DisplayNames('en', { type: 'region' });
const LIST = COUNTRIES.map((code) => ({ code, name: NAMES.of(code) ?? code })).sort((a, b) => a.name.localeCompare(b.name));

const sameZone = (zone) => new Intl.DateTimeFormat('en', { timeZone: zone }).resolvedOptions().timeZone;
/** @type {Map<string, string> | null} */
let zones = null;
/** The country a time zone belongs to, or null, as for UTC. */
export function countryOf(timezone) {
  zones ??= new Map(COUNTRIES.flatMap((code) => (/** @type {any} */ (new Intl.Locale('und', { region: code })).getTimeZones() ?? []).map((z) => [sameZone(z), code])));
  try {
    return zones.get(sameZone(timezone)) ?? null;
  } catch {
    return null;
  }
}

const FRESH_MS = 24 * 3600_000;
const RETRY_MS = 5 * 60_000;
const KNOWN = { from: new Date('2015-01-01T00:00:00Z'), to: new Date('2045-01-01T00:00:00Z'), timezone: 'UTC', limit: 5000 };

/** “Public holiday in Kerala” and the like, as a flag and the part worth showing. */
function explain(about) {
  const [first = '', ...rest] = about.split('\n').map((l) => l.trim());
  const where = /^(?:public holiday|observance) in (.+)$/i.exec(first)?.[1] ?? '';
  const notes = [where, rest.some((l) => /tentative/i.test(l)) && 'Date may change', rest.some((l) => /half-day/i.test(l)) && 'Half day'].filter(Boolean);
  return { public: /^public holiday/i.test(first), note: notes.join('. ') };
}

export function readHolidays(source) {
  const days = new Map();
  for (const e of readCalendar(source, KNOWN).events) {
    if (!e.allDay) continue;
    const about = explain(e.about);
    // Anything longer is a mistake in the calendar.
    for (let date = e.start, n = 0; date < e.end && n < 31; date = addDays(date, 1), n++) {
      const key = `${date} ${e.title}`;
      if (!days.has(key) || (about.public && !days.get(key).public)) days.set(key, { date, name: e.title, ...about });
    }
  }
  return [...days.values()].sort((a, b) => a.date.localeCompare(b.date) || Number(b.public) - Number(a.public) || a.name.localeCompare(b.name));
}

/**
 * @param {{ fetchCalendar: (url: string) => Promise<string>, clock?: () => number, onProblem?: (err: any) => void }} deps
 */
export function createHolidays({ fetchCalendar, clock = Date.now, onProblem = () => {} }) {
  /** @type {Map<string, { days: ReturnType<typeof readHolidays> | null, next: number, asking: Promise<void> | null }>} */
  const kept = new Map();

  function ask(country, entry) {
    entry.asking ??= fetchCalendar(addressOf(country)).then((text) => {
      entry.days = readHolidays(text);
      entry.next = clock() + FRESH_MS;
    }).catch((err) => {
      onProblem(err);
      entry.next = clock() + RETRY_MS;
    }).finally(() => { entry.asking = null; });
    return entry.asking;
  }

  return {
    /** A year, the weeks before it that January also shows, and enough of the next to name what comes after December. */
    async read({ country, timezone, year }) {
      if (country !== null && !isCountry(country)) throw badRequest('Choose a country from the list.', 'unknown_country');
      if (!Number.isInteger(year) || year < 2000 || year > 2100) throw badRequest('Choose a year between 2000 and 2100.', 'invalid_year');
      const code = country ?? countryOf(timezone);
      if (!code) return { country: null, countries: LIST, days: [] };
      let entry = kept.get(code);
      if (!entry) kept.set(code, entry = { days: null, next: 0, asking: null });
      if (clock() >= entry.next) {
        const asking = ask(code, entry);
        // Last year’s answer is still right. Only the first visit waits.
        if (!entry.days) await asking;
      } else if (!entry.days && entry.asking) await entry.asking;
      if (!entry.days) throw new HttpError(503, 'holidays_unavailable', 'Holidays can’t be loaded right now.');
      return { country: code, countries: LIST, days: entry.days.filter((d) => d.date >= `${year - 1}-12-15` && d.date <= `${year + 1}-04-30`) };
    },
  };
}
