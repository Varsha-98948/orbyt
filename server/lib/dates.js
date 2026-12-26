/** Calendar helpers. Dates are plain `YYYY-MM-DD` strings in the user's own time zone. */

export const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
export const SHORT_DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

export function isTimeZone(tz) {
  if (typeof tz !== 'string' || !tz || tz.length > 64) return false;
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

/** Wall-clock parts of an instant in a time zone. */
export function zonedParts(date, tz) {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-CA', {
      timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit',
    }).formatToParts(date).map((p) => [p.type, p.value])
  );
  return { date: `${parts.year}-${parts.month}-${parts.day}`, hour: +parts.hour, minute: +parts.minute, second: +parts.second };
}

export const todayIn = (tz, now = new Date()) => zonedParts(now, tz).date;

export function addDays(dateStr, days) {
  const d = new Date(`${dateStr}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

export const weekdayOf = (dateStr) => new Date(`${dateStr}T00:00:00Z`).getUTCDay();

export function isDate(v) {
  if (typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return false;
  const d = new Date(`${v}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v;
}

/**
 * The instant at which a wall-clock time occurs in a zone. A time skipped by a daylight-saving
 * change moves forward by the size of the gap; a repeated time uses its first occurrence.
 */
export function zonedTimeToInstant(dateStr, hour, minute, tz) {
  const asUtc = Date.parse(`${dateStr}T00:00:00Z`) + (hour * 60 + minute) * 60_000;
  const offsetAt = (ms) => {
    const p = zonedParts(new Date(ms), tz);
    return Date.parse(`${p.date}T00:00:00Z`) + (p.hour * 3600 + p.minute * 60 + p.second) * 1000 - Math.floor(ms / 1000) * 1000;
  };
  const before = offsetAt(asUtc - 86_400_000);
  const after = offsetAt(asUtc + 86_400_000);
  for (const offset of [before, after]) {
    const instant = asUtc - offset;
    if (offsetAt(instant) === offset) return new Date(instant);
  }
  return new Date(asUtc - before);
}
