import type { ConfigMeta } from '../meta';
import type { ComponentType } from './component-lifetimes';

export type ComponentCondition = 'gut' | 'mittel' | 'schlecht';

/**
 * Visually assessed condition → share of the typical lifetime that remains (band and default).
 * Used by the 3D twin to turn photo assessments into `property.components` age/remaining life.
 */
export const CONDITION_REMAINING_SHARE = {
  value: {
    gut: { min: 0.5, max: 1, default: 0.65 },
    mittel: { min: 0.2, max: 0.5, default: 0.35 },
    schlecht: { min: 0, max: 0.2, default: 0.1 },
  } satisfies Record<ComponentCondition, { min: number; max: number; default: number }>,
  meta: {
    source:
      'Eigene Annahme (Zustandsklassen analog Bauteil-Zustandsbewertung in Wertermittlungspraxis)',
    retrievedAt: '2026-12-15',
    validFrom: '2026',
    validTo: null,
    status: 'assumption',
    note: 'Grobe Abbildung; Fotos zeigen nur Oberflächen. Im UI vor Übernahme prüfbar.',
  },
} as const satisfies { value: object; meta: ConfigMeta };

/** Fallback renewal costs in €/m² living area when the scenario has no such component. */
export const DEFAULT_RENEWAL_COST_PER_SQM = {
  value: {
    roof: 180,
    heating: 120,
    windows: 90,
    facade: 150,
    pipes: 110,
    bathrooms: 250,
  } satisfies Record<ComponentType, number>,
  meta: {
    source: 'Grobe Orientierungswerte, nicht recherchiert',
    retrievedAt: '2026-12-15',
    validFrom: '2026',
    validTo: null,
    status: 'uncertain',
    note: 'Nur Platzhalter, wenn das Szenario das Bauteil nicht enthält; stark objektabhängig.',
  },
} as const satisfies { value: object; meta: ConfigMeta };
