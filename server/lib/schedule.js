import { badRequest } from './http.js';
import { SHORT_DAYS, addDays, weekdayOf, zonedParts, zonedTimeToInstant } from './dates.js';

/**
 * Schedules are stored as `{ schedule_time: "HH:MM", days: ["Mon", ...] }`.
 * @param {any} config
 */
export function parseSchedule(config) {
  const time = config?.schedule_time;
  const match = typeof time === 'string' ? /^([01]\d|2[0-3]):([0-5]\d)$/.exec(time) : null;
  if (!match) throw badRequest('Choose a valid time for the schedule, such as 09:00.', 'invalid_schedule');
  if (!Array.isArray(config.days) || config.days.length === 0) {
    throw badRequest('Choose at least one day for the schedule.', 'invalid_schedule');
  }
  if (config.days.some((d) => !SHORT_DAYS.includes(d))) throw badRequest('The schedule contains an unknown day.', 'invalid_schedule');
  return { schedule_time: time, days: SHORT_DAYS.filter((d) => config.days.includes(d)) };
}

/**
 * First occurrence strictly after `after`.
 * @param {{ schedule_time: string, days: string[] }} schedule
 * @param {string} tz
 * @param {Date} after
 */
export function nextOccurrence(schedule, tz, after) {
  const [hour, minute] = schedule.schedule_time.split(':').map(Number);
  const start = zonedParts(after, tz).date;
  for (let i = 0; i <= 8; i++) {
    const day = addDays(start, i);
    if (!schedule.days.includes(SHORT_DAYS[weekdayOf(day)])) continue;
    const at = zonedTimeToInstant(day, hour, minute, tz);
    if (at > after) return at;
  }
  throw new Error('Schedule has no next occurrence');
}
