/** Private month arithmetic for the lease model. Month index g = year × 12 + (month − 1). */

export interface IsoParts {
  year: number;
  month: number;
  day: number;
}

export function parseIsoDate(iso: string): IsoParts {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (!m) throw new Error(`Invalid ISO date: ${iso}`);
  const parts = { year: Number(m[1]), month: Number(m[2]), day: Number(m[3]) };
  if (
    parts.month < 1 ||
    parts.month > 12 ||
    parts.day < 1 ||
    parts.day > daysInMonth(parts.year, parts.month)
  ) {
    throw new Error(`Invalid ISO date: ${iso}`);
  }
  return parts;
}

export function daysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

export function monthIndex(year: number, month: number): number {
  return year * 12 + (month - 1);
}

/** Month index of the month containing the date. */
export function monthOf(iso: string): number {
  const p = parseIsoDate(iso);
  return monthIndex(p.year, p.month);
}

/** Month index of the first first-of-month on or after the date. */
export function monthOnOrAfter(iso: string): number {
  const p = parseIsoDate(iso);
  return monthIndex(p.year, p.month) + (p.day === 1 ? 0 : 1);
}

export function yearOfMonth(g: number): number {
  return Math.floor(g / 12);
}

export function firstOfMonthIso(g: number): string {
  const year = yearOfMonth(g);
  const month = g - year * 12 + 1;
  return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-01`;
}
