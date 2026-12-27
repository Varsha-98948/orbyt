import { describe, expect, it } from 'vitest';
import { isCalendar, readCalendar } from '../../server/lib/ics.js';

const cal = (...events) => ['BEGIN:VCALENDAR', 'X-WR-CALNAME:College', ...events.flatMap((e) => ['BEGIN:VEVENT', ...e, 'END:VEVENT']), 'END:VCALENDAR'].join('\r\n');
const read = (source, from = '2027-01-04', to = '2027-01-18', timezone = 'Asia/Kolkata') =>
  readCalendar(source, { from: new Date(`${from}T00:00:00Z`), to: new Date(`${to}T00:00:00Z`), timezone });
const starts = (...args) => read(...args).events.map((e) => e.start);

describe('reading calendars', () => {
  it('knows a calendar from a web page', () => {
    expect(isCalendar('BEGIN:VCALENDAR\r\n')).toBe(true);
    expect(isCalendar('<!doctype html>')).toBe(false);
  });

  it('reads names, folded lines, escapes and times in their own zone', () => {
    const { name, events } = read(cal(['UID:1', 'SUMMARY:Physics\\, optics', '  lab', 'LOCATION:Room 4\\nBlock B', 'DTSTART;TZID="Asia/Kolkata":20270105T090000', 'DTEND;TZID=Asia/Kolkata:20270105T103000', 'BEGIN:VALARM', 'SUMMARY:Not this', 'END:VALARM']));
    expect(name).toBe('College');
    expect(events).toEqual([{ id: expect.stringMatching(/^1@/), title: 'Physics, optics lab', place: 'Room 4 Block B', about: '', allDay: false, url: null, start: '2027-01-05T03:30:00.000Z', end: '2027-01-05T05:00:00.000Z' }]);
  });

  it('understands UTC, floating, Outlook and unknown zones', () => {
    const at = (line, before = '') => starts(before + cal([`DTSTART${line}`, 'DURATION:PT1H']))[0];
    expect(at(':20270105T090000Z')).toBe('2027-01-05T09:00:00.000Z');
    expect(at(':20270105T090000')).toBe('2027-01-05T03:30:00.000Z');
    expect(at(';TZID=Eastern Standard Time:20270105T090000')).toBe('2027-01-05T14:00:00.000Z');
    expect(at(';TZID=/mozilla.org/20050126_1/Europe/Berlin:20270105T090000')).toBe('2027-01-05T08:00:00.000Z');
    const own = 'BEGIN:VCALENDAR\r\nBEGIN:VTIMEZONE\r\nTZID:School\r\nBEGIN:STANDARD\r\nTZOFFSETTO:+0800\r\nEND:STANDARD\r\nEND:VTIMEZONE\r\nBEGIN:VEVENT\r\nDTSTART;TZID=School:20270105T090000\r\nEND:VEVENT\r\nEND:VCALENDAR';
    expect(starts(own)).toEqual(['2027-01-05T01:00:00.000Z']);
  });

  it('shows whole days as days, including ones that started earlier', () => {
    const { events } = read(cal(['SUMMARY:Holiday', 'DTSTART;VALUE=DATE:20270106'], ['SUMMARY:Trip', 'DTSTART;VALUE=DATE:20270101', 'DTEND;VALUE=DATE:20270107'], ['SUMMARY:Over', 'DTSTART;VALUE=DATE:20270101', 'DTEND;VALUE=DATE:20270104']));
    expect(events.map((e) => [e.title, e.start, e.end])).toEqual([['Trip', '2027-01-01', '2027-01-07'], ['Holiday', '2027-01-06', '2027-01-07']]);
  });

  it('repeats weekly on chosen days, for ever or up to an end', () => {
    const lecture = ['UID:w', 'DTSTART;TZID=Asia/Kolkata:20200106T090000', 'DURATION:PT1H'];
    expect(starts(cal([...lecture, 'RRULE:FREQ=WEEKLY;BYDAY=MO,WE']))).toEqual(['2027-01-04T03:30:00.000Z', '2027-01-06T03:30:00.000Z', '2027-01-11T03:30:00.000Z', '2027-01-13T03:30:00.000Z']);
    expect(starts(cal([...lecture, 'RRULE:FREQ=WEEKLY;BYDAY=MO,WE;UNTIL=20270106T033000Z']))).toHaveLength(2);
    expect(starts(cal([...lecture, 'RRULE:FREQ=WEEKLY;UNTIL=20270104']))).toHaveLength(1);
    // 4 January 2027 is 365 weeks later, so every other week skips it.
    expect(starts(cal([...lecture, 'RRULE:FREQ=WEEKLY;INTERVAL=2']))).toEqual(['2027-01-11T03:30:00.000Z']);
  });

  it('keeps the clock time when daylight saving changes', () => {
    expect(starts(cal(['DTSTART;TZID=Europe/London:20270322T090000', 'RRULE:FREQ=WEEKLY']), '2027-03-22', '2027-03-31', 'Europe/London')).toEqual(['2027-03-22T09:00:00.000Z', '2027-03-29T08:00:00.000Z']);
  });

  it('counts from the first one', () => {
    const daily = ['DTSTART:20270101T090000Z', 'RRULE:FREQ=DAILY;COUNT=5'];
    expect(starts(cal(daily))).toEqual(['2027-01-04T09:00:00.000Z', '2027-01-05T09:00:00.000Z']);
  });

  it('repeats monthly and yearly', () => {
    const on = (rule, start = '20260113T090000Z') => starts(cal([`DTSTART:${start}`, `RRULE:${rule}`]), '2027-01-01', '2027-03-31').map((s) => s.slice(0, 10));
    expect(on('FREQ=MONTHLY')).toEqual(['2027-01-13', '2027-02-13', '2027-03-13']);
    expect(on('FREQ=MONTHLY;BYDAY=2TU')).toEqual(['2027-01-12', '2027-02-09', '2027-03-09']);
    expect(on('FREQ=MONTHLY;BYDAY=-1FR')).toEqual(['2027-01-29', '2027-02-26', '2027-03-26']);
    expect(on('FREQ=MONTHLY;BYMONTHDAY=-1')).toEqual(['2027-01-31', '2027-02-28']);
    expect(on('FREQ=MONTHLY;BYDAY=MO,TU,WE,TH,FR;BYSETPOS=1')).toEqual(['2027-01-01', '2027-02-01', '2027-03-01']);
    // Months without a 31st are skipped.
    expect(on('FREQ=MONTHLY', '20260131T090000Z')).toEqual(['2027-01-31']);
    expect(on('FREQ=YEARLY', '20000214T090000Z')).toEqual(['2027-02-14']);
    expect(on('FREQ=YEARLY;BYMONTH=3;BYDAY=2SU', '20200308T090000Z')).toEqual(['2027-03-14']);
  });

  it('leaves out cancelled days and moves changed ones', () => {
    const weekly = ['UID:x', 'SUMMARY:Seminar', 'DTSTART;TZID=Asia/Kolkata:20270104T100000', 'DURATION:PT1H', 'RRULE:FREQ=DAILY;COUNT=5', 'EXDATE;TZID=Asia/Kolkata:20270105T100000'];
    const changed = ['UID:x', 'SUMMARY:Seminar (moved)', 'RECURRENCE-ID;TZID=Asia/Kolkata:20270106T100000', 'DTSTART;TZID=Asia/Kolkata:20270106T150000', 'DURATION:PT1H'];
    const off = ['UID:x', 'STATUS:CANCELLED', 'RECURRENCE-ID:20270107T043000Z', 'DTSTART:20270107T043000Z'];
    expect(read(cal(weekly, changed, off)).events.map((e) => [e.title, e.start])).toEqual([['Seminar', '2027-01-04T04:30:00.000Z'], ['Seminar (moved)', '2027-01-06T09:30:00.000Z'], ['Seminar', '2027-01-08T04:30:00.000Z']]);
  });

  it('survives nonsense and huge repeats quickly', () => {
    const odd = cal(['DTSTART:tomorrow'], ['SUMMARY:No start'], ['DTSTART:20270105T090000Z', 'RRULE:FREQ=SECONDLY'], ['DTSTART:20270106T090000Z', 'RRULE:FREQ=MONTHLY;BYMONTHDAY=31;BYMONTH=2'], ['DTSTART:19000101T090000Z', 'RRULE:FREQ=DAILY;COUNT=999999999']);
    const began = performance.now();
    expect(starts(odd)).toEqual(['2027-01-05T09:00:00.000Z', '2027-01-06T09:00:00.000Z']);
    expect(performance.now() - began).toBeLessThan(500);
  });

  it('never offers a link that isn’t a web address', () => {
    const { events } = read(cal(['DTSTART:20270105T090000Z', 'URL:javascript:alert(1)'], ['DTSTART:20270106T090000Z', 'URL:https://meet.example.com/a']));
    expect(events.map((e) => e.url)).toEqual([null, 'https://meet.example.com/a']);
  });
});
