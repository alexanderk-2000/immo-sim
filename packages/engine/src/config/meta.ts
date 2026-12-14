/**
 * Every assumption in the engine is a versioned config entry with a source, a
 * retrieval date and a validity period. `status: 'uncertain'` marks values that
 * could not be verified against a primary source and must be reviewed.
 */
export type ConfigStatus = 'verified' | 'uncertain' | 'assumption';

export interface ConfigMeta {
  /** Human-readable source (statute, BMF letter, URL). */
  source: string;
  /** ISO date on which the source was checked. */
  retrievedAt: string;
  /** First calendar year / ISO date the value applies to (inclusive). */
  validFrom: string;
  /** Last calendar year / ISO date the value applies to (inclusive); null = open-ended. */
  validTo: string | null;
  status: ConfigStatus;
  note?: string;
}

export interface Versioned<T> {
  value: T;
  meta: ConfigMeta;
}

/** Picks the entry whose validity period contains `year`; falls back to the latest one. */
export function pickByYear<T extends { meta: ConfigMeta }>(
  entries: readonly T[],
  year: number,
): { entry: T; exact: boolean } {
  if (entries.length === 0) throw new Error('pickByYear: no entries');
  const sorted = [...entries].sort(
    (a, b) => Number(a.meta.validFrom.slice(0, 4)) - Number(b.meta.validFrom.slice(0, 4)),
  );
  for (const entry of sorted) {
    const from = Number(entry.meta.validFrom.slice(0, 4));
    const to = entry.meta.validTo === null ? Infinity : Number(entry.meta.validTo.slice(0, 4));
    if (year >= from && year <= to) return { entry, exact: true };
  }
  const first = sorted[0]!;
  if (year < Number(first.meta.validFrom.slice(0, 4))) return { entry: first, exact: false };
  return { entry: sorted[sorted.length - 1]!, exact: false };
}
