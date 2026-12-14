import type { ConfigMeta } from '../meta';

/**
 * Income tax tariff § 32a Abs. 1 EStG for single assessment.
 * Joint assessment (splitting, § 32a Abs. 5 EStG): 2 × tariff(zvE / 2).
 *
 * Zones (x = zvE rounded down to full euros):
 *   x ≤ basicAllowance:            0
 *   ≤ zone2Limit:                  (a1 · y + b1) · y,          y = (x − basicAllowance) / 10 000
 *   ≤ zone3Limit:                  (a2 · z + b2) · z + c2,     z = (x − zone2Limit) / 10 000
 *   ≤ zone4Limit:                  0.42 · x − c3
 *   >  zone4Limit:                 0.45 · x − c4
 * The result is rounded down to full euros.
 */
export interface IncomeTaxTariff {
  year: number;
  basicAllowance: number;
  zone2Limit: number;
  zone3Limit: number;
  zone4Limit: number;
  a1: number;
  b1: number;
  a2: number;
  b2: number;
  c2: number;
  c3: number;
  c4: number;
  meta: ConfigMeta;
}

export const INCOME_TAX_TARIFFS: readonly IncomeTaxTariff[] = [
  {
    year: 2025,
    basicAllowance: 12_096,
    zone2Limit: 17_443,
    zone3Limit: 68_480,
    zone4Limit: 277_825,
    a1: 932.3,
    b1: 1_400,
    a2: 176.64,
    b2: 2_397,
    c2: 1_015.13,
    c3: 10_911.92,
    c4: 19_246.67,
    meta: {
      source:
        '§ 32a Abs. 1 EStG i. d. F. Steuerfortentwicklungsgesetz v. 23.12.2024 (BGBl. 2024 I Nr. 449)',
      retrievedAt: '2026-12-14',
      validFrom: '2025',
      validTo: '2025',
      status: 'verified',
    },
  },
  {
    year: 2026,
    basicAllowance: 12_348,
    zone2Limit: 17_799,
    zone3Limit: 69_878,
    zone4Limit: 277_825,
    a1: 914.51,
    b1: 1_400,
    a2: 173.1,
    b2: 2_397,
    c2: 1_034.87,
    c3: 11_135.63,
    c4: 19_470.38,
    meta: {
      source:
        '§ 32a Abs. 1 EStG ab VZ 2026 (gesetze-im-internet.de/estg/__32a.html; Finanzamt NRW, Einkommensteuertarif 2026)',
      retrievedAt: '2026-12-14',
      validFrom: '2026',
      validTo: null,
      status: 'uncertain',
      note:
        'Für 2026 verifiziert. Ab 2027 fortgeschrieben: Einkommensteuerreformgesetz 2027 (BT-Drs. 21/8235) ist Stand ' +
        '14.12.2026 nicht verabschiedet (nur BR-Stellungnahme 16.10.2026, Gegenäußerung BT-Drs. 21/8823). Entwurf VZ 2027: ' +
        'Grundfreibetrag 12.564 €, Zonen bis 17.799 / 70.600 / 249.999 / 279.999, 47 % ab 280.000 € – sechs Zonen, ' +
        'Tarifstruktur muss nach Verkündung erweitert werden.',
    },
  },
];
