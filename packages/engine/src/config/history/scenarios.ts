import type { ConfigMeta } from '../meta';

export interface HistoricalScenario {
  id: string;
  label: string;
  description: string;
  /** First historical calendar year replayed as simulation year 1. */
  fromYear: number;
  /** Last replayed historical year; afterwards the model's expected path continues from the last observed state. */
  toYear: number;
  meta: ConfigMeta;
}

const scenarioMeta: ConfigMeta = {
  source:
    'Zusammenstellung aus HISTORY_GERMANY (Bundesbank, Destatis, Mietpreis-/Preisindizes; gerundet)',
  retrievedAt: '2026-12-15',
  validFrom: '2010',
  validTo: '2025',
  status: 'assumption',
  note:
    'Replay: die historischen Jahre werden auf die Simulationsjahre ab startYear gelegt (Kalenderjahre des ' +
    'Szenarios bleiben); danach erwarteter Modellpfad ohne Schocks, gestartet im letzten beobachteten Zustand.',
};

export const HISTORICAL_SCENARIOS = [
  {
    id: 'zinsanstieg-2022',
    label: 'Zinsanstieg 2022',
    description:
      'Kauf in der Niedrigzinsphase 2020, Zinswende 2022 (Effektivzins von ca. 1 % auf fast 4 %), ' +
      'Inflationsspitze 2022/23 und Preiskorrektur; ab 2026 erwarteter Modellpfad.',
    fromYear: 2020,
    toYear: 2025,
    meta: scenarioMeta,
  },
  {
    id: 'niedrigzinsphase-2012',
    label: 'Niedrigzinsphase ab 2012',
    description:
      'Kauf 2012: fallende Zinsen bis 2021, stark steigende Kaufpreisfaktoren, danach Zinswende; ab 2026 ' +
      'erwarteter Modellpfad.',
    fromYear: 2012,
    toYear: 2025,
    meta: scenarioMeta,
  },
] as const satisfies readonly HistoricalScenario[];

export type HistoricalScenarioId = (typeof HISTORICAL_SCENARIOS)[number]['id'];
