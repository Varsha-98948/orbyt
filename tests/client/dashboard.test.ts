import { describe, expect, it } from 'vitest'
import { addMonths, nextHolidays, sameDayIn, weeksOf } from '../../src/dashboard/month'
import { findDay } from '../../src/lib/when'

// A Tuesday.
const now = new Date(2027, 0, 5, 15, 0)

describe('finding a day in a sentence', () => {
  it.each([
    ['Essay friday', '2027-01-08', 'Essay'], ['Call mum tomorrow', '2027-01-06', 'Call mum'], ['Fees due 5 march', '2027-03-05', 'Fees'], ['Fees by Mar 5th', '2027-03-05', 'Fees'],
    ['Lab report due on Tuesday', '2027-01-12', 'Lab report'], ['Next friday party', '2027-01-15', 'party'], ['Trip in 2 weeks', '2027-01-19', 'Trip'], ['Renew 2 jan', '2028-01-02', 'Renew'],
    ['Exam 2027-02-09 maths', '2027-02-09', 'Exam maths'], ['Submit today!', '2027-01-05', 'Submit!'], ['Pay day after tomorrow', '2027-01-07', 'Pay'], ['Quiz wed', '2027-01-06', 'Quiz'],
  ])('%s', (text, date, rest) => expect(findDay(text, now)).toEqual({ date, rest }))

  it.each(['Buy milk', 'Buy sun cream', 'Read sundial essay', 'March through chapter two', 'Meet 31 february', 'Friday’s notes', 'Maybe later', 'Summary of may'])('leaves “%s” alone', (text) => expect(findDay(text, now)).toBeNull())
})

describe('the month', () => {
  const holiday = (date: string, isPublic = true) => ({ date, name: date, public: isPublic, note: '' })

  it('has six whole weeks, from the day a week starts on', () => {
    const monday = weeksOf('2027-01', 1)
    expect([monday.length, monday[0], monday[5][6]]).toEqual([6, ['2026-12-28', '2026-12-29', '2026-12-30', '2026-12-31', '2027-01-01', '2027-01-02', '2027-01-03'], '2027-02-07'])
    expect(weeksOf('2027-01', 7)[0][0]).toBe('2026-12-27')
    expect(weeksOf('2027-02', 1)[0][0]).toBe('2027-02-01')
    expect(weeksOf('2028-02', 7).flat()).toContain('2028-02-29')
  })

  it('moves between months without skipping one', () => {
    expect([addMonths('2027-01', -1), addMonths('2027-12', 1), sameDayIn('2027-02', '2027-01-31'), sameDayIn('2027-03', '2027-02-15')]).toEqual(['2026-12', '2028-01', '2027-02-28', '2027-03-15'])
  })

  it('names the next days off, or anything with a name', () => {
    const days = [holiday('2027-01-01'), holiday('2027-01-14', false), holiday('2027-01-26'), holiday('2027-03-05')]
    expect(nextHolidays(days, '2027-01-01', 1).map((h) => h.date)).toEqual(['2027-01-26'])
    expect(nextHolidays(days.slice(0, 2), '2027-01-01').map((h) => h.date)).toEqual(['2027-01-14'])
  })
})
