import type { ConfigMeta } from '../meta';
import type { BuildingComponent } from '../../schema/input';

export type ComponentType = BuildingComponent['type'];

/** Typical technical lifetime of building components in years, used to repeat renewals after the first one. */
export const COMPONENT_LIFETIMES = {
  value: {
    roof: 40,
    heating: 20,
    windows: 30,
    facade: 40,
    pipes: 50,
    bathrooms: 25,
  } satisfies Record<ComponentType, number>,
  meta: {
    source:
      'Orientierung: Paritätische Lebensdauertabelle (HEV Schweiz/Mieterverband) und BTE-Lebensdauertabelle; ' +
      'gerundete Mittelwerte',
    retrievedAt: '2026-12-14',
    validFrom: '2026',
    validTo: null,
    status: 'assumption',
    note: 'Bandbreiten je Bauteil groß (z. B. Heizung 15–25 J., Dach 30–50 J.); im UI überschreibbar.',
  },
} as const satisfies { value: object; meta: ConfigMeta };

/** German UI labels for generated renewal events. */
export const COMPONENT_LABELS: Record<ComponentType, string> = {
  roof: 'Dach',
  heating: 'Heizung',
  windows: 'Fenster',
  facade: 'Fassade',
  pipes: 'Leitungen',
  bathrooms: 'Bäder',
};
