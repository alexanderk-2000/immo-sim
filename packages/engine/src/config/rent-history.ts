import type { ConfigMeta } from './meta';

/**
 * Assumptions about the rent history before the simulation starts. The input only knows the
 * current rent and the date of the last increase, but § 558 Abs. 3 BGB needs the rent in force
 * 3 years before each increase.
 */
export const RENT_HISTORY_ASSUMPTIONS = {
  value: {
    /**
     * Share of the Kappungsgrenze assumed to have been used by the last increase before the
     * simulation: rent before `lastIncreaseDate` = current rent / (1 + cappingLimit × share).
     * 1 = conservative (last increase exhausted the cap), 0 = optimistic (no prior increase).
     */
    priorIncreaseCapUsage: 1,
    /** § 557b BGB: CPI at the last adjustment before the simulation is unknown; the index value of the year before the start (1.0) is used. */
    priorCpiIndex: 1,
  },
  meta: {
    source: 'Modellannahme (keine Mietkontohistorie im Input)',
    retrievedAt: '2026-12-14',
    validFrom: '2019-01-01',
    validTo: null,
    status: 'assumption',
    note: 'Konservativ: unterschätzt das Erhöhungspotenzial in den ersten 36 Monaten nach der letzten Erhöhung.',
  },
} as const satisfies { value: object; meta: ConfigMeta };
