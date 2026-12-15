import type { ConfigMeta } from '../meta';

/** One annual observation; values are decimals (0.036 = 3,6 %) or index levels. */
export type AnnualSeries = Readonly<Record<number, number>>;

export interface HistoricalSeries {
  /** Short German label for the UI. */
  label: string;
  unit: 'rate' | 'multiple';
  values: AnnualSeries;
  meta: ConfigMeta;
}

/**
 * Annual German market series 2010–2025 for the historical replay of the game mode.
 * All values are rounded approximations of annual averages (no false precision): rates to 0,1 pp, rent growth to
 * 0,5 pp, price factors to 0,5. They are meant to reproduce the shape of the cycle (low-rate decade, 2022 rate shock),
 * not to serve as statistics.
 */
export const HISTORY_GERMANY = {
  /**
   * Effektivzins Wohnungsbaukredite an private Haushalte, anfängliche Zinsbindung über 5 bis 10 Jahre
   * (Deutsche Bundesbank, MFI-Zinsstatistik, Neugeschäft; Reihe BBK01.SUD118), Jahresdurchschnitt gerundet.
   */
  mortgageRate10y: {
    label: 'Effektivzins Wohnungsbaukredite (5–10 J. Zinsbindung)',
    unit: 'rate',
    values: {
      2010: 0.039,
      2011: 0.039,
      2012: 0.03,
      2013: 0.028,
      2014: 0.025,
      2015: 0.019,
      2016: 0.017,
      2017: 0.018,
      2018: 0.019,
      2019: 0.014,
      2020: 0.012,
      2021: 0.012,
      2022: 0.026,
      2023: 0.039,
      2024: 0.036,
      2025: 0.036,
    },
    meta: {
      source:
        'Deutsche Bundesbank, MFI-Zinsstatistik, Effektivzinssätze Wohnungsbaukredite an private Haushalte, ' +
        'anfängliche Zinsbindung über 5 bis 10 Jahre (Neugeschäft), Reihe BBK01.SUD118; Monatswerte gemittelt',
      retrievedAt: '2026-12-15',
      validFrom: '2010',
      validTo: '2025',
      status: 'uncertain',
      note:
        'Näherungsweise Jahresdurchschnitte, auf 0,1 Prozentpunkte gerundet; vor produktiver Nutzung gegen die ' +
        'Bundesbank-Zeitreihe prüfen. 2025 vorläufig.',
    },
  },
  /** Veränderung des Verbraucherpreisindex (VPI, 2020 = 100) gegenüber dem Vorjahr, Jahresdurchschnitt. */
  cpiInflation: {
    label: 'Inflationsrate (VPI)',
    unit: 'rate',
    values: {
      2010: 0.011,
      2011: 0.021,
      2012: 0.02,
      2013: 0.015,
      2014: 0.01,
      2015: 0.005,
      2016: 0.005,
      2017: 0.015,
      2018: 0.018,
      2019: 0.014,
      2020: 0.005,
      2021: 0.031,
      2022: 0.069,
      2023: 0.059,
      2024: 0.022,
      2025: 0.022,
    },
    meta: {
      source:
        'Destatis, Verbraucherpreisindex für Deutschland (Tabelle 61111-0001), Jahresdurchschnitt',
      retrievedAt: '2026-12-15',
      validFrom: '2010',
      validTo: '2025',
      status: 'uncertain',
      note: 'Auf 0,1 Prozentpunkte gerundet; 2025 vorläufig/geschätzt. Gegen GENESIS-Online prüfen.',
    },
  },
  /** Wachstum der Angebotsmieten (Neuvermietung) Bestandswohnungen, bundesweit. */
  offerRentGrowth: {
    label: 'Wachstum Angebotsmieten (Neuvermietung)',
    unit: 'rate',
    values: {
      2010: 0.015,
      2011: 0.03,
      2012: 0.035,
      2013: 0.04,
      2014: 0.03,
      2015: 0.035,
      2016: 0.045,
      2017: 0.045,
      2018: 0.045,
      2019: 0.04,
      2020: 0.03,
      2021: 0.035,
      2022: 0.05,
      2023: 0.06,
      2024: 0.055,
      2025: 0.045,
    },
    meta: {
      source:
        'Orientierung: BBSR-Angebotsmieten (IDN ImmoDaten / VALUE Marktdatenbank) und empirica-Mietpreisindex, ' +
        'bundesweit, Bestand; eigene Rundung',
      retrievedAt: '2026-12-15',
      validFrom: '2010',
      validTo: '2025',
      status: 'assumption',
      note:
        'Grobe Näherung des bundesweiten Trends, auf 0,5 Prozentpunkte gerundet. Regional (Großstädte) deutlich ' +
        'abweichend. Nicht als Statistik zitieren.',
    },
  },
  /** Kaufpreisfaktor Eigentumswohnungen (Kaufpreis / Jahresnettokaltmiete), bundesweiter Trend. */
  priceFactor: {
    label: 'Kaufpreisfaktor ETW (Trend)',
    unit: 'multiple',
    values: {
      2010: 18,
      2011: 19,
      2012: 20,
      2013: 21,
      2014: 22,
      2015: 23,
      2016: 24.5,
      2017: 26,
      2018: 27,
      2019: 28,
      2020: 29,
      2021: 31,
      2022: 29.5,
      2023: 26.5,
      2024: 26,
      2025: 26.5,
    },
    meta: {
      source:
        'Orientierung: vdp-Immobilienpreisindex Wohnen (Preis- und Mietindex Eigentumswohnungen) und ' +
        'empirica-Kaufpreisfaktoren; als Verhältnis Preis- zu Mietindex fortgeschrieben, eigene Rundung',
      retrievedAt: '2026-12-15',
      validFrom: '2010',
      validTo: '2025',
      status: 'assumption',
      note:
        'Nur der relative Verlauf wird verwendet (Faktor_t / Faktor_Basisjahr); das Niveau ist eine grobe ' +
        'Annahme. Höhepunkt 2021, Korrektur 2022–2024 nach dem Zinsanstieg.',
    },
  },
} as const satisfies Record<string, HistoricalSeries>;

export type HistorySeriesId = keyof typeof HISTORY_GERMANY;

export const HISTORY_FIRST_YEAR = 2010;
export const HISTORY_LAST_YEAR = 2025;
