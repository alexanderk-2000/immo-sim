import type { ConfigMeta } from '../meta';

/** Verlustvortrag, § 10d Abs. 2 EStG (Mindestbesteuerung). */
export interface LossCarryforwardParams {
  /** Amount of the Gesamtbetrag der Einkünfte up to which a carryforward is deductible without restriction (single). Doubled for joint assessment. */
  unrestrictedLimitSingle: number;
  /** Share of the Gesamtbetrag der Einkünfte above the limit that can be offset by a carryforward. */
  rateAboveLimit: number;
  meta: ConfigMeta;
}

export const LOSS_CARRYFORWARD_PARAMS: readonly LossCarryforwardParams[] = [
  {
    unrestrictedLimitSingle: 1_000_000,
    rateAboveLimit: 0.6,
    meta: {
      source: '§ 10d Abs. 2 Satz 1 EStG i. d. F. vor Wachstumschancengesetz',
      retrievedAt: '2026-12-14',
      validFrom: '2004',
      validTo: '2023',
      status: 'verified',
    },
  },
  {
    unrestrictedLimitSingle: 1_000_000,
    rateAboveLimit: 0.7,
    meta: {
      source:
        '§ 10d Abs. 2 Satz 1 i. V. m. § 52 Abs. 18b EStG i. d. F. Wachstumschancengesetz v. 27.03.2024 (BGBl. 2024 I Nr. 108)',
      retrievedAt: '2026-12-14',
      validFrom: '2024',
      validTo: '2027',
      status: 'verified',
      note: 'Temporär 70 % für VZ 2024–2027 (Regierungsentwurf 80 %, im Vermittlungsausschuss auf 70 % reduziert).',
    },
  },
  {
    unrestrictedLimitSingle: 1_000_000,
    rateAboveLimit: 0.6,
    meta: {
      source:
        '§ 10d Abs. 2 Satz 1 EStG i. d. F. Wachstumschancengesetz v. 27.03.2024 (BGBl. 2024 I Nr. 108)',
      retrievedAt: '2026-12-14',
      validFrom: '2028',
      validTo: null,
      status: 'verified',
      note:
        'Ab VZ 2028 wieder 60 %. Verlustrücktrag (§ 10d Abs. 1 EStG: 2 Jahre, max. 10 Mio. €) wird nicht modelliert; ' +
        'Verluste werden ausschließlich vorgetragen.',
    },
  },
];
