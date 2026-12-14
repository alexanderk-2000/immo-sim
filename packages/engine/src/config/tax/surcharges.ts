import type { ConfigMeta } from '../meta';

/** Solidaritätszuschlag (SolZG 1995). */
export interface SoliParams {
  year: number;
  rate: number;
  /** Freigrenze on assessed income tax, single assessment (§ 3 Abs. 3 SolZG). Doubled for joint assessment. */
  exemptionLimitSingle: number;
  /** Milderungszone: Soli is capped at this share of the income tax exceeding the limit (§ 4 Satz 2 SolZG). */
  phaseInRate: number;
  meta: ConfigMeta;
}

export const SOLI_PARAMS: readonly SoliParams[] = [
  {
    year: 2025,
    rate: 0.055,
    exemptionLimitSingle: 19_950,
    phaseInRate: 0.119,
    meta: {
      source: '§ 3 Abs. 3, § 4 SolZG i. d. F. Steuerfortentwicklungsgesetz v. 23.12.2024',
      retrievedAt: '2026-12-14',
      validFrom: '2025',
      validTo: '2025',
      status: 'verified',
    },
  },
  {
    year: 2026,
    rate: 0.055,
    exemptionLimitSingle: 20_350,
    phaseInRate: 0.119,
    meta: {
      source: '§ 3 Abs. 3, § 4 SolZG i. d. F. Steuerfortentwicklungsgesetz v. 23.12.2024',
      retrievedAt: '2026-12-14',
      validFrom: '2026',
      validTo: null,
      status: 'uncertain',
      note: 'Für 2026 verifiziert; ab 2027 fortgeschrieben, bis eine Anpassung beschlossen ist.',
    },
  },
];

/** Kirchensteuer: 8 % in Bayern und Baden-Württemberg, sonst 9 % der Einkommensteuer. */
export const CHURCH_TAX_RATES = {
  value: { BY: 0.08, BW: 0.08, default: 0.09 },
  meta: {
    source: 'Kirchensteuergesetze der Länder',
    retrievedAt: '2026-12-14',
    validFrom: '2015',
    validTo: null,
    status: 'verified',
    note: 'Kappung der Kirchensteuer (2,75–4 % des zvE je Land) und Sonderausgabenabzug (§ 10 Abs. 1 Nr. 4 EStG) noch nicht modelliert.',
  },
} as const satisfies { value: Record<string, number>; meta: ConfigMeta };
