import type { ConfigMeta } from '../meta';

/** Movable inventory (e. g. fitted kitchen): linear AfA, § 7 Abs. 1 EStG. */
export const INVENTORY_DEPRECIATION = {
  value: { usefulLifeYears: 10 },
  meta: {
    source:
      'BFH v. 03.08.2016, IX R 14/15 (Einbauküche eigenständiges Wirtschaftsgut, ND 10 Jahre)',
    retrievedAt: '2026-12-14',
    validFrom: '2016',
    validTo: null,
    status: 'assumption',
    note: 'Einheitlich 10 Jahre für sämtliches Inventar; tatsächliche ND je Gegenstand kann abweichen.',
  },
} as const satisfies { value: object; meta: ConfigMeta };

/**
 * Switch from degressive (§ 7 Abs. 5a) to linear AfA. Modelled criterion: switch in the first year in which
 * remaining book value / remaining useful life exceeds 5 % of the book value; afterwards straight-line over the
 * remaining useful life.
 */
export const DEGRESSIVE_SWITCH = {
  value: { criterion: 'remainingUsefulLife' as const },
  meta: {
    source:
      '§ 7 Abs. 5a Satz 7 und 8 EStG (Wortlaut geprüft über dejure.org, Abruf 2026-12-14; gesetze-im-internet.de nicht erreichbar)',
    retrievedAt: '2026-12-14',
    validFrom: '2023-10-01',
    validTo: null,
    status: 'verified',
    note:
      'Satz 8: "Die weitere Absetzung für Abnutzung bemisst sich nach dem Übergang zur Absetzung für Abnutzung im Sinne ' +
      'des Absatzes 4 vom Restwert und dem nach Absatz 4 unter Berücksichtigung der Restnutzungsdauer maßgebenden ' +
      'Prozentsatz." → Restwert / Restnutzungsdauer (nicht Restwert × 3 %). Restnutzungsdauer = typisierte ' +
      'Nutzungsdauer (33 1/3 J.) abzüglich abgelaufener Zeit. Wechselzeitpunkt (Modellannahme): erstes Jahr, in dem ' +
      '1 / Restnutzungsdauer > 5 %.',
  },
} as const satisfies { value: object; meta: ConfigMeta };

/**
 * Land value from Bodenrichtwert: land value = standard land value × plot area × ownership share; land share =
 * min(1, land value / real estate price). Simplification of the BMF Arbeitshilfe zur Kaufpreisaufteilung, which
 * splits the price in proportion to land value and building value (Sachwertverfahren).
 */
export const LAND_VALUE_SPLIT = {
  value: { method: 'residualBuildingValue' as const },
  meta: {
    source:
      'BMF Arbeitshilfe zur Aufteilung eines Gesamtkaufpreises (Stand 04/2024); BFH IX R 26/19',
    retrievedAt: '2026-12-14',
    validFrom: '2020',
    validTo: null,
    status: 'assumption',
    note:
      'Vereinfachung: Gebäude = Kaufpreis − Bodenwert (Residualmethode), keine Sachwertberechnung des Gebäudes. ' +
      'Führt bei Kaufpreisen über dem Sachwert zu einem höheren Gebäudeanteil als die Arbeitshilfe.',
  },
} as const satisfies { value: object; meta: ConfigMeta };

/**
 * Capex events usually carry only a calendar year. For the 3-year window of § 6 Abs. 1 Nr. 1a EStG an undated
 * event is assumed to occur on the later of 1 July of its year and the handover date.
 */
export const CAPEX_TIMING = {
  value: { undatedEventMonthDay: '07-01' },
  meta: {
    source: 'Modellannahme (Jahresmitte-Konvention)',
    retrievedAt: '2026-12-14',
    validFrom: '2026',
    validTo: null,
    status: 'assumption',
  },
} as const satisfies { value: object; meta: ConfigMeta };

/**
 * Measures paid from the WEG maintenance reserve are deductible when the WEG spends them (BFH v. 14.01.2025,
 * IX R 19/24). Assumption: they also count toward the 15 % test of § 6 Abs. 1 Nr. 1a EStG.
 */
export const WEG_RESERVE_TREATMENT = {
  value: { countsTowardAcquisitionRelatedTest: true },
  meta: {
    source: 'BFH v. 14.01.2025, IX R 19/24; § 6 Abs. 1 Nr. 1a EStG',
    retrievedAt: '2026-12-14',
    validFrom: '2025-01-14',
    validTo: null,
    status: 'assumption',
    note: 'Keine Rechtsprechung zur Einbeziehung in die 15 %-Grenze bekannt.',
  },
} as const satisfies { value: object; meta: ConfigMeta };
