/**
 * Pure helpers for ISO calendar dates (`YYYY-MM-DD`), proleptic Gregorian calendar, no time zones.
 * Months in `IsoDateParts` are 1-based (January = 1); `monthIndex` is 0-based.
 */

export interface IsoDateParts {
  year: number;
  /** 1–12 */
  month: number;
  /** 1–31 */
  day: number;
}

const ISO_DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

export function isLeapYear(year: number): boolean {
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
}

export function daysInMonth(year: number, month: number): number {
  if (!Number.isInteger(month) || month < 1 || month > 12) {
    throw new RangeError(`Invalid month: ${month}`);
  }
  if (month === 2) return isLeapYear(year) ? 29 : 28;
  return month === 4 || month === 6 || month === 9 || month === 11 ? 30 : 31;
}

export function daysInYear(year: number): number {
  return isLeapYear(year) ? 366 : 365;
}

export function isValidIsoDate(s: string): boolean {
  const m = ISO_DATE_RE.exec(s);
  if (!m) return false;
  const month = Number(m[2]);
  const day = Number(m[3]);
  return month >= 1 && month <= 12 && day >= 1 && day <= daysInMonth(Number(m[1]), month);
}

export function parseIsoDate(s: string): IsoDateParts {
  if (!isValidIsoDate(s)) throw new RangeError(`Invalid ISO date: ${s}`);
  return { year: Number(s.slice(0, 4)), month: Number(s.slice(5, 7)), day: Number(s.slice(8, 10)) };
}

export function formatIsoDate(p: IsoDateParts): string {
  if (!Number.isInteger(p.year) || p.year < 0 || p.year > 9999) {
    throw new RangeError(`Year out of range: ${p.year}`);
  }
  if (p.day < 1 || p.day > daysInMonth(p.year, p.month) || !Number.isInteger(p.day)) {
    throw new RangeError(`Invalid day: ${p.year}-${p.month}-${p.day}`);
  }
  const pad = (n: number, w: number) => String(n).padStart(w, '0');
  return `${pad(p.year, 4)}-${pad(p.month, 2)}-${pad(p.day, 2)}`;
}

/** Days since 1970-01-01 (may be negative). Algorithm by H. Hinnant (days_from_civil). */
export function toDayNumber(s: string): number {
  const { year, month, day } = parseIsoDate(s);
  const y = month <= 2 ? year - 1 : year;
  const era = Math.floor(y / 400);
  const yoe = y - era * 400;
  const mp = (month + 9) % 12;
  const doy = Math.floor((153 * mp + 2) / 5) + day - 1;
  const doe = yoe * 365 + Math.floor(yoe / 4) - Math.floor(yoe / 100) + doy;
  return era * 146_097 + doe - 719_468;
}

/** Inverse of `toDayNumber` (civil_from_days). */
export function fromDayNumber(n: number): string {
  if (!Number.isInteger(n)) throw new RangeError(`Day number must be an integer: ${n}`);
  const z = n + 719_468;
  const era = Math.floor(z / 146_097);
  const doe = z - era * 146_097;
  const yoe = Math.floor(
    (doe - Math.floor(doe / 1460) + Math.floor(doe / 36_524) - Math.floor(doe / 146_096)) / 365,
  );
  const doy = doe - (365 * yoe + Math.floor(yoe / 4) - Math.floor(yoe / 100));
  const mp = Math.floor((5 * doy + 2) / 153);
  const day = doy - Math.floor((153 * mp + 2) / 5) + 1;
  const month = mp < 10 ? mp + 3 : mp - 9;
  const year = yoe + era * 400 + (month <= 2 ? 1 : 0);
  return formatIsoDate({ year, month, day });
}

export function addDays(s: string, days: number): string {
  return fromDayNumber(toDayNumber(s) + days);
}

/** Calendar months; the day is clamped to the target month's length (2024-01-31 + 1 → 2024-02-29). */
export function addMonths(s: string, months: number): string {
  if (!Number.isInteger(months)) throw new RangeError(`months must be an integer: ${months}`);
  const { year, month, day } = parseIsoDate(s);
  const abs = year * 12 + (month - 1) + months;
  const ty = Math.floor(abs / 12);
  const tm = abs - ty * 12 + 1;
  return formatIsoDate({ year: ty, month: tm, day: Math.min(day, daysInMonth(ty, tm)) });
}

/** 29 February + 1 year → 28 February. */
export function addYears(s: string, years: number): string {
  if (!Number.isInteger(years)) throw new RangeError(`years must be an integer: ${years}`);
  return addMonths(s, years * 12);
}

/** Signed number of days from `a` to `b` (b − a). */
export function daysBetween(a: string, b: string): number {
  return toDayNumber(b) - toDayNumber(a);
}

/** −1, 0, 1 like a comparator (ISO strings sort lexicographically). */
export function compareIsoDates(a: string, b: string): number {
  const d = daysBetween(b, a);
  return d < 0 ? -1 : d > 0 ? 1 : 0;
}

export function yearOf(s: string): number {
  return parseIsoDate(s).year;
}

/** 0-based month within the year (January = 0). */
export function monthIndex(s: string): number {
  return parseIsoDate(s).month - 1;
}

/** Absolute month counter `year × 12 + monthIndex`; useful for month arithmetic and comparisons. */
export function absoluteMonth(s: string): number {
  const { year, month } = parseIsoDate(s);
  return year * 12 + month - 1;
}

/** First day of the month with the given absolute month counter. */
export function fromAbsoluteMonth(abs: number): string {
  if (!Number.isInteger(abs)) throw new RangeError(`Absolute month must be an integer: ${abs}`);
  const year = Math.floor(abs / 12);
  return formatIsoDate({ year, month: abs - year * 12 + 1, day: 1 });
}

/** Whole calendar months from `a` to `b` (b − a), ignoring days. */
export function monthsBetween(a: string, b: string): number {
  return absoluteMonth(b) - absoluteMonth(a);
}

export function startOfMonth(s: string): string {
  const { year, month } = parseIsoDate(s);
  return formatIsoDate({ year, month, day: 1 });
}

export function endOfMonth(s: string): string {
  const { year, month } = parseIsoDate(s);
  return formatIsoDate({ year, month, day: daysInMonth(year, month) });
}

/**
 * Months of `calendarYear` on or after `date`, counting the month containing `date` in full
 * (2027-07-01 → 6, 2027-07-15 → 6). 12 if the date lies before the year, 0 if after.
 */
export function monthsFromDateInYear(date: string, calendarYear: number): number {
  const abs = absoluteMonth(date);
  const first = calendarYear * 12;
  return Math.max(0, Math.min(12, first + 12 - Math.max(abs, first)));
}

/** Share of `calendarYear` (by days) on or after `date`; 1 before the year, 0 after it. */
export function yearFractionFrom(date: string, calendarYear: number): number {
  const start = `${String(calendarYear).padStart(4, '0')}-01-01`;
  const d = daysBetween(start, date);
  const total = daysInYear(calendarYear);
  return Math.max(0, Math.min(total, total - d)) / total;
}
