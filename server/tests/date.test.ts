import { describe, expect, it } from 'vitest';
import { addDaysISO, diffDaysISO, isISODate, isValidTimezone, rangeISO, todayISO, weekdayISO } from '../src/lib/date.js';

describe('IST-safe date helpers', () => {
  it('computes todayISO in Asia/Kolkata without UTC day-flip bug', () => {
    // 2026-12-29 19:00 UTC is 2026-12-30 00:30 IST (+05:30)
    const lateUtc = new Date('2026-12-29T19:00:00.000Z');
    expect(todayISO('UTC', lateUtc)).toBe('2026-12-29');
    expect(todayISO('Asia/Kolkata', lateUtc)).toBe('2026-12-30');

    // 2026-12-29 18:29 UTC is 2026-12-29 23:59 IST
    const justBeforeMidnightIst = new Date('2026-12-29T18:29:00.000Z');
    expect(todayISO('Asia/Kolkata', justBeforeMidnightIst)).toBe('2026-12-29');
  });

  it('adds calendar days accurately across month-end, year-end, and leap years', () => {
    // Year-end boundary (acceptance criterion §11)
    expect(addDaysISO('2026-12-29', 3)).toBe('2027-01-01');
    expect(addDaysISO('2026-12-31', 7)).toBe('2027-01-07');

    // Leap year Feb 28/29
    expect(addDaysISO('2024-02-28', 1)).toBe('2024-02-29');
    expect(addDaysISO('2024-02-28', 3)).toBe('2024-03-02');
    expect(addDaysISO('2024-01-31', 30)).toBe('2024-03-01');

    // Non-leap year
    expect(addDaysISO('2026-02-28', 1)).toBe('2026-03-01');
    expect(addDaysISO('2026-01-31', 30)).toBe('2026-03-02');

    // Negative offset
    expect(addDaysISO('2026-01-01', -1)).toBe('2025-12-31');
  });

  it('validates ISO dates, diffs, weekdays, and ranges', () => {
    expect(isISODate('2026-02-29')).toBe(false);
    expect(isISODate('2024-02-29')).toBe(true);
    expect(isISODate('2026-12-17')).toBe(true);
    expect(diffDaysISO('2026-12-29', '2027-01-01')).toBe(3);
    expect(weekdayISO('2026-12-20')).toBe(0); // Sunday
    expect(rangeISO('2026-12-30', '2027-01-02')).toEqual([
      '2026-12-30',
      '2026-12-31',
      '2027-01-01',
      '2027-01-02',
    ]);
    expect(isValidTimezone('Asia/Kolkata')).toBe(true);
    expect(isValidTimezone('Invalid/Zone')).toBe(false);
  });
});
