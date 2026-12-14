import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  absoluteMonth,
  addDays,
  addMonths,
  addYears,
  compareIsoDates,
  daysBetween,
  daysInMonth,
  daysInYear,
  endOfMonth,
  formatIsoDate,
  fromAbsoluteMonth,
  fromDayNumber,
  isLeapYear,
  isValidIsoDate,
  monthIndex,
  monthsBetween,
  monthsFromDateInYear,
  parseIsoDate,
  startOfMonth,
  toDayNumber,
  yearFractionFrom,
  yearOf,
} from '../src/util/date';

describe('date utils', () => {
  it('leap years and month lengths', () => {
    expect([1900, 2000, 2024, 2027].map(isLeapYear)).toEqual([false, true, true, false]);
    expect(daysInMonth(2024, 2)).toBe(29);
    expect(daysInMonth(2027, 2)).toBe(28);
    expect(daysInMonth(2027, 4)).toBe(30);
    expect(daysInMonth(2027, 12)).toBe(31);
    expect(() => daysInMonth(2027, 13)).toThrow(RangeError);
    expect(() => daysInMonth(2027, 0)).toThrow(RangeError);
    expect(daysInYear(2024)).toBe(366);
    expect(daysInYear(2027)).toBe(365);
  });

  it('parses, validates and formats', () => {
    expect(parseIsoDate('2027-07-01')).toEqual({ year: 2027, month: 7, day: 1 });
    expect(isValidIsoDate('2024-02-29')).toBe(true);
    for (const bad of [
      '2027-02-29',
      '2027-13-01',
      '2027-00-10',
      '2027-1-01',
      'x',
      '2027-04-31',
      '2027-01-00',
    ]) {
      expect(isValidIsoDate(bad)).toBe(false);
    }
    expect(() => parseIsoDate('2027-02-30')).toThrow(RangeError);
    expect(formatIsoDate({ year: 33, month: 3, day: 5 })).toBe('0033-03-05');
    expect(() => formatIsoDate({ year: 10_000, month: 1, day: 1 })).toThrow(RangeError);
    expect(() => formatIsoDate({ year: 2027, month: 2, day: 29 })).toThrow(RangeError);
  });

  it('day numbers', () => {
    expect(toDayNumber('1970-01-01')).toBe(0);
    expect(toDayNumber('2000-03-01')).toBe(11_017);
    expect(toDayNumber('1969-12-31')).toBe(-1);
    expect(fromDayNumber(11_017)).toBe('2000-03-01');
    expect(() => fromDayNumber(1.5)).toThrow(RangeError);
  });

  it('adds days, months, years with end-of-month clamping', () => {
    expect(addDays('2027-12-31', 1)).toBe('2028-01-01');
    expect(addDays('2024-03-01', -1)).toBe('2024-02-29');
    expect(addMonths('2024-01-31', 1)).toBe('2024-02-29');
    expect(addMonths('2027-11-15', 3)).toBe('2028-02-15');
    expect(addMonths('2027-01-15', -1)).toBe('2026-12-15');
    expect(addYears('2024-02-29', 1)).toBe('2025-02-28');
    expect(addYears('2027-07-01', 10)).toBe('2037-07-01');
    expect(() => addMonths('2027-01-01', 0.5)).toThrow(RangeError);
    expect(() => addYears('2027-01-01', 0.5)).toThrow(RangeError);
  });

  it('days between: § 23 EStG style holding periods', () => {
    expect(daysBetween('2027-01-01', '2028-01-01')).toBe(365);
    expect(daysBetween('2024-01-01', '2025-01-01')).toBe(366);
    expect(daysBetween('2027-01-01', '2037-01-01')).toBe(3_653);
    expect(daysBetween('2028-01-01', '2027-01-01')).toBe(-365);
    expect(compareIsoDates('2027-01-01', '2027-01-02')).toBe(-1);
    expect(compareIsoDates('2027-01-02', '2027-01-01')).toBe(1);
    expect(compareIsoDates('2027-01-02', '2027-01-02')).toBe(0);
  });

  it('month helpers', () => {
    expect(yearOf('2027-07-01')).toBe(2027);
    expect(monthIndex('2027-01-31')).toBe(0);
    expect(monthIndex('2027-12-01')).toBe(11);
    expect(absoluteMonth('2027-07-15')).toBe(2027 * 12 + 6);
    expect(fromAbsoluteMonth(2027 * 12 + 6)).toBe('2027-07-01');
    expect(() => fromAbsoluteMonth(0.5)).toThrow(RangeError);
    expect(monthsBetween('2027-07-31', '2028-01-01')).toBe(6);
    expect(startOfMonth('2027-07-15')).toBe('2027-07-01');
    expect(endOfMonth('2024-02-10')).toBe('2024-02-29');
  });

  it('months and year fraction from a date within a year', () => {
    expect(monthsFromDateInYear('2027-07-01', 2027)).toBe(6);
    expect(monthsFromDateInYear('2027-07-20', 2027)).toBe(6);
    expect(monthsFromDateInYear('2026-12-31', 2027)).toBe(12);
    expect(monthsFromDateInYear('2028-01-01', 2027)).toBe(0);
    expect(yearFractionFrom('2027-01-01', 2027)).toBe(1);
    expect(yearFractionFrom('2026-05-01', 2027)).toBe(1);
    expect(yearFractionFrom('2028-03-01', 2027)).toBe(0);
    expect(yearFractionFrom('2027-07-01', 2027)).toBeCloseTo(184 / 365, 12);
  });

  const dateArb = fc
    .record({
      y: fc.integer({ min: 200, max: 9000 }),
      m: fc.integer({ min: 1, max: 12 }),
      d: fc.integer({ min: 1, max: 31 }),
    })
    .map(({ y, m, d }) =>
      formatIsoDate({ year: y, month: m, day: Math.min(d, daysInMonth(y, m)) }),
    );

  it('property: day-number round trip and addDays consistency', () => {
    fc.assert(
      fc.property(dateArb, fc.integer({ min: -60_000, max: 60_000 }), (s, n) => {
        expect(fromDayNumber(toDayNumber(s))).toBe(s);
        expect(daysBetween(s, addDays(s, n))).toBe(n);
      }),
    );
  });

  it('property: consecutive day numbers walk the calendar', () => {
    fc.assert(
      fc.property(dateArb, (s) => {
        const next = fromDayNumber(toDayNumber(s) + 1);
        const p = parseIsoDate(s);
        const q = parseIsoDate(next);
        if (p.day < daysInMonth(p.year, p.month)) expect(q).toEqual({ ...p, day: p.day + 1 });
        else expect(q.day).toBe(1);
      }),
    );
  });

  it('property: addMonths moves the absolute month and never overflows the month', () => {
    fc.assert(
      fc.property(dateArb, fc.integer({ min: -1200, max: 1200 }), (s, k) => {
        const t = addMonths(s, k);
        expect(absoluteMonth(t) - absoluteMonth(s)).toBe(k);
        expect(parseIsoDate(t).day).toBeLessThanOrEqual(parseIsoDate(s).day);
      }),
    );
  });
});
