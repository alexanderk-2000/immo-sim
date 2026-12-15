import type { ConfigMeta } from '../meta';

/** Zuschläge auf die Abgeltungsteuer (Soli, Kirchensteuer) für den ETF-Benchmark. */
export const CAPITAL_INCOME_SURCHARGES = {
  value: {
    /** § 4 Satz 1 SolZG: 5,5 % der Kapitalertragsteuer; bei Abgeltungsteuer ohne Freigrenze. */
    soliRate: 0.055,
    /** § 32d Abs. 1 Satz 4 EStG: Divisor = 1 + Faktor × Kirchensteuersatz (Faktor 0,25 = Abgeltungsteuersatz). */
    churchTaxDeductionFactor: 0.25,
  },
  meta: {
    source: '§ 4 SolZG; § 32d Abs. 1 EStG',
    retrievedAt: '2026-12-14',
    validFrom: '2021',
    validTo: null,
    status: 'verified',
  },
} as const satisfies { value: object; meta: ConfigMeta };
