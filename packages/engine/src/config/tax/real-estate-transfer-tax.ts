import type { ConfigMeta } from '../meta';

export const FEDERAL_STATES = [
  'BW',
  'BY',
  'BE',
  'BB',
  'HB',
  'HH',
  'HE',
  'MV',
  'NI',
  'NW',
  'RP',
  'SL',
  'SN',
  'ST',
  'SH',
  'TH',
] as const;
export type FederalState = (typeof FEDERAL_STATES)[number];

export const FEDERAL_STATE_NAMES: Record<FederalState, string> = {
  BW: 'Baden-Württemberg',
  BY: 'Bayern',
  BE: 'Berlin',
  BB: 'Brandenburg',
  HB: 'Bremen',
  HH: 'Hamburg',
  HE: 'Hessen',
  MV: 'Mecklenburg-Vorpommern',
  NI: 'Niedersachsen',
  NW: 'Nordrhein-Westfalen',
  RP: 'Rheinland-Pfalz',
  SL: 'Saarland',
  SN: 'Sachsen',
  ST: 'Sachsen-Anhalt',
  SH: 'Schleswig-Holstein',
  TH: 'Thüringen',
};

export interface TransferTaxRate {
  state: FederalState;
  rate: number;
  meta: ConfigMeta;
}

const common = (
  validFrom: string,
  source: string,
  status: ConfigMeta['status'] = 'verified',
): ConfigMeta => ({
  source,
  retrievedAt: '2026-12-14',
  validFrom,
  validTo: null,
  status,
});

/** Grunderwerbsteuersatz je Land (§ 11 GrEStG i. V. m. Art. 105 Abs. 2a Satz 2 GG). Stichtag: Kaufvertrag. */
export const TRANSFER_TAX_RATES: readonly TransferTaxRate[] = [
  { state: 'BW', rate: 0.05, meta: common('2011-11-05', 'GrEStSatzG BW') },
  { state: 'BY', rate: 0.035, meta: common('1997-01-01', '§ 11 Abs. 1 GrEStG (Bundessatz)') },
  { state: 'BE', rate: 0.06, meta: common('2014-01-01', 'GrESt-Satzgesetz Berlin') },
  {
    state: 'BB',
    rate: 0.065,
    meta: common('2015-07-01', 'Gesetz über den Steuersatz der GrESt Brandenburg'),
  },
  {
    state: 'HB',
    rate: 0.055,
    meta: common(
      '2025-07-01',
      'Bremisches GrESt-Satzgesetz, Änderung v. 22.01.2025 (Brem.GBl. 2025 Nr. 9)',
    ),
  },
  { state: 'HH', rate: 0.055, meta: common('2023-01-01', 'Hamburgisches GrESt-Satzgesetz') },
  { state: 'HE', rate: 0.06, meta: common('2014-08-01', 'Hessisches GrESt-Satzgesetz') },
  { state: 'MV', rate: 0.06, meta: common('2019-07-01', 'GrESt-Satzgesetz M-V') },
  {
    state: 'NI',
    rate: 0.05,
    meta: common('2014-01-01', 'Niedersächsisches Haushaltsbegleitgesetz 2014'),
  },
  { state: 'NW', rate: 0.065, meta: common('2015-01-01', 'GrESt-Satzgesetz NRW') },
  {
    state: 'RP',
    rate: 0.05,
    meta: common('2012-03-01', 'Landesgesetz über den Steuersatz der GrESt RP'),
  },
  {
    state: 'SL',
    rate: 0.065,
    meta: common('2015-01-01', 'Gesetz über den Steuersatz der GrESt Saarland'),
  },
  {
    state: 'SN',
    rate: 0.055,
    meta: {
      ...common(
        '2023-01-01',
        'Sächsisches GrESt-Satzgesetz v. 20.12.2022 (revosax.sachsen.de/vorschrift/19800)',
      ),
      note: 'Anhebung von 3,5 % auf 5,5 %. Einige Sekundärquellen nennen fälschlich 3,5 % bzw. 5,0 %.',
    },
  },
  { state: 'ST', rate: 0.05, meta: common('2012-03-01', 'GrESt-Satzgesetz Sachsen-Anhalt') },
  { state: 'SH', rate: 0.065, meta: common('2014-01-01', 'GrESt-Satzgesetz Schleswig-Holstein') },
  {
    state: 'TH',
    rate: 0.05,
    meta: common('2024-01-01', 'Thüringer GrESt-Satzgesetz, Senkung von 6,5 % auf 5 %'),
  },
];

export function transferTaxRateFor(state: FederalState): TransferTaxRate {
  const found = TRANSFER_TAX_RATES.find((r) => r.state === state);
  if (!found) throw new Error(`No transfer tax rate for ${state}`);
  return found;
}
