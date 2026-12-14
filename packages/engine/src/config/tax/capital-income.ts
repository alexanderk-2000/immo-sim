import type { ConfigMeta } from '../meta';

/** Abgeltungsteuer und Investmentsteuer für den ETF-Benchmark. */
export const CAPITAL_INCOME_TAX = {
  value: {
    /** § 32d Abs. 1 EStG */
    flatTaxRate: 0.25,
    /** Sparer-Pauschbetrag § 20 Abs. 9 EStG (einzeln; Zusammenveranlagung doppelt). */
    saverAllowanceSingle: 1_000,
    /** Teilfreistellung Aktienfonds § 20 Abs. 1 InvStG. */
    partialExemptionEquityFund: 0.3,
    /** Vorabpauschale: Basisertrag = Fondswert Jahresanfang × Basiszins × 0,7 (§ 18 Abs. 1 InvStG). */
    baseYieldFactor: 0.7,
  },
  meta: {
    source: '§ 32d EStG; § 20 Abs. 9 EStG; §§ 18, 20 InvStG',
    retrievedAt: '2026-12-14',
    validFrom: '2023',
    validTo: null,
    status: 'verified',
  },
} as const satisfies { value: object; meta: ConfigMeta };

/** Basiszins für die Vorabpauschale, § 18 Abs. 4 InvStG, jährlich per BMF-Schreiben. */
export interface BaseRateEntry {
  year: number;
  rate: number;
  meta: ConfigMeta;
}

export const VORABPAUSCHALE_BASE_RATES: readonly BaseRateEntry[] = [
  {
    year: 2024,
    rate: 0.0229,
    meta: {
      source: 'BMF-Schreiben v. 05.01.2024, IV C 1 - S 1980-1/19/10038 :007',
      retrievedAt: '2026-12-14',
      validFrom: '2024',
      validTo: '2024',
      status: 'verified',
    },
  },
  {
    year: 2025,
    rate: 0.0253,
    meta: {
      source: 'BMF-Schreiben v. 10.01.2025, IV C 1 - S 1980/00230/009/002, BStBl. I 2025 S. 273',
      retrievedAt: '2026-12-14',
      validFrom: '2025',
      validTo: '2025',
      status: 'verified',
    },
  },
  {
    year: 2026,
    rate: 0.032,
    meta: {
      source: 'BMF-Schreiben v. 13.01.2026, IV C 1 - S 1980/00230/012/001, BStBl. I 2026 S. 155',
      retrievedAt: '2026-12-14',
      validFrom: '2026',
      validTo: '2026',
      status: 'verified',
    },
  },
];
