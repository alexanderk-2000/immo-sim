import type { ConfigMeta } from './meta';

/** Mietrechtliche Parameter (BGB). */
export const RENT_LAW = {
  value: {
    /** § 558 Abs. 3 BGB: Kappungsgrenze 20 % in 3 Jahren; 15 % in per Landesverordnung bestimmten Gebieten. */
    cappingLimitDefault: 0.2,
    cappingLimitTight: 0.15,
    cappingPeriodMonths: 36,
    /** § 558 Abs. 1 BGB: Miete seit 15 Monaten unverändert; Erhöhungsverlangen frühestens 1 Jahr nach letzter Erhöhung. */
    minMonthsSinceLastIncrease: 15,
    /** § 556d Abs. 1 BGB: Wiedervermietungsmiete max. ortsübliche Vergleichsmiete + 10 %. */
    rentControlMarkup: 0.1,
    /** § 556f BGB: Neubau (erstmalige Nutzung nach 01.10.2014) ausgenommen. */
    rentControlNewBuildCutoff: '2014-10-01',
    /** § 559 Abs. 1 BGB: Modernisierungsumlage 8 % der aufgewendeten Kosten p. a. */
    modernizationLevyRate: 0.08,
    /** § 559 Abs. 3a BGB: Kappung 3 €/m² innerhalb von 6 Jahren; 2 €/m² bei Miete < 7 €/m². */
    modernizationCapPerSqm: 3,
    modernizationCapPerSqmLowRent: 2,
    modernizationLowRentThreshold: 7,
    modernizationCapPeriodYears: 6,
    /** § 557b BGB: Indexmiete – Anpassung frühestens nach 12 Monaten unveränderter Miete. */
    indexMinMonthsBetweenAdjustments: 12,
    /** § 557a BGB: Staffelmiete – Staffeln mind. 1 Jahr unverändert. */
    graduatedMinMonthsBetweenSteps: 12,
  },
  meta: {
    source: '§§ 556d, 556f, 557a, 557b, 558, 559 BGB',
    retrievedAt: '2026-12-14',
    validFrom: '2019-01-01',
    validTo: null,
    status: 'verified',
  },
} as const satisfies { value: object; meta: ConfigMeta };

/** Geltungsdauer der Mietpreisbremse (§ 556d Abs. 2 BGB: Landesverordnungen befristet). */
export const RENT_CONTROL_SUNSET = {
  value: { federalAuthorizationUntil: '2029-12-31' },
  meta: {
    source:
      'Gesetz zur Verlängerung der Mietpreisbremse (BT 26.06.2025, BR 11.07.2025, in Kraft 23.07.2025), § 556d Abs. 2 BGB',
    retrievedAt: '2026-12-14',
    validFrom: '2025-07-23',
    validTo: '2029-12-31',
    status: 'verified',
    note:
      'BGBl.-Fundstelle nachtragen. Simulation über 2029 hinaus: Fortgeltung ist Annahme (Szenario-Flag). ' +
      'Landesverordnungen je Gemeinde prüfen.',
  },
} as const satisfies { value: object; meta: ConfigMeta };
