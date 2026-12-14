import type { ComponentAssessment, Condition, TwinComponentType } from './model';

/**
 * Mapping of a visually assessed condition (gut/mittel/schlecht) to age and remaining life of a
 * building component for the scenario inputs (`property.components`).
 *
 * ANNAHMEN (status: assumption – im UI sichtbar und vor Übernahme prüfbar):
 * 1. Typische technische Lebensdauer je Bauteil wie `COMPONENT_LIFETIMES` in
 *    packages/engine/src/config/defaults/component-lifetimes.ts (Dach 40, Heizung 20, Fenster 30,
 *    Fassade 40, Leitungen 50, Bäder 25 Jahre; Orientierung Paritätische Lebensdauertabelle /
 *    BTE-Lebensdauertabelle). Hier gespiegelt, weil die Engine die Tabelle nicht exportiert.
 * 2. Zustand → Anteil der Restnutzungsdauer an der Lebensdauer (Band, Standardwert):
 *    - gut:      50–100 %, Standard 65 %
 *    - mittel:   20–50 %,  Standard 35 %
 *    - schlecht:  0–20 %,  Standard 10 %
 * 3. Liefert die Analyse eine geschätzte Restnutzungsdauer, wird sie in das Band des Zustands
 *    geklemmt. Sonst, wenn ein geschätztes Alter vorliegt, gilt Restnutzung = Lebensdauer − Alter,
 *    ebenfalls ins Band geklemmt. Sonst der Standardwert des Bands.
 * 4. Alter = geschätztes Alter, sonst Lebensdauer − Restnutzung (≥ 0).
 * 5. Erneuerungskosten, Kostenanteil und WEG-Rücklage werden aus dem bestehenden Szenario-Bauteil
 *    übernommen; fehlt das Bauteil, gelten die Kosten-Defaults unten (€/m² Wohnfläche, grobe
 *    Orientierungswerte, status: uncertain) mit Kostenanteil 1.
 * Ein Foto zeigt nur Oberflächen: Leitungen, Dach und Heizung sind selten sicher beurteilbar.
 */
export const TYPICAL_LIFETIME_YEARS: Record<TwinComponentType, number> = {
  roof: 40,
  heating: 20,
  windows: 30,
  facade: 40,
  pipes: 50,
  bathrooms: 25,
};

export const CONDITION_REMAINING_SHARE: Record<
  Condition,
  { min: number; max: number; default: number }
> = {
  gut: { min: 0.5, max: 1, default: 0.65 },
  mittel: { min: 0.2, max: 0.5, default: 0.35 },
  schlecht: { min: 0, max: 0.2, default: 0.1 },
};

/** Fallback renewal costs (€/m² Wohnfläche) when the scenario has no such component. Uncertain. */
export const DEFAULT_RENEWAL_COST_PER_SQM: Record<TwinComponentType, number> = {
  roof: 180,
  heating: 120,
  windows: 90,
  facade: 150,
  pipes: 110,
  bathrooms: 250,
};

export interface MappedComponent {
  type: TwinComponentType;
  ageYears: number;
  remainingLifeYears: number;
  /** How the remaining life was derived (German, for the UI). */
  basis: string;
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

export function mapConditionToLife(a: ComponentAssessment): MappedComponent {
  const life = TYPICAL_LIFETIME_YEARS[a.type];
  const band = CONDITION_REMAINING_SHARE[a.condition];
  const lo = band.min * life;
  const hi = band.max * life;
  let remaining: number;
  let basis: string;
  if (a.estimatedRemainingLifeYears !== undefined) {
    remaining = clamp(a.estimatedRemainingLifeYears, lo, hi);
    basis =
      remaining === a.estimatedRemainingLifeYears
        ? 'Schätzung aus der Analyse'
        : 'Schätzung aus der Analyse, ins Zustandsband geklemmt';
  } else if (a.estimatedAgeYears !== undefined) {
    remaining = clamp(life - a.estimatedAgeYears, lo, hi);
    basis = 'Lebensdauer − geschätztes Alter, ins Zustandsband geklemmt';
  } else {
    remaining = band.default * life;
    basis = `Standardanteil ${Math.round(band.default * 100)} % der Lebensdauer`;
  }
  remaining = Math.round(remaining);
  const age = Math.round(a.estimatedAgeYears ?? Math.max(0, life - remaining));
  return { type: a.type, ageYears: age, remainingLifeYears: remaining, basis };
}

export interface ScenarioComponentLike {
  type: TwinComponentType;
  ageYears: number;
  remainingLifeYears: number;
  renewalCostPerSqm: number;
  costShare?: number;
  paidFromWegReserve?: boolean;
}

/**
 * Merges assessed components into the scenario's component list: existing entries keep their cost
 * parameters and get new age/remaining life; missing types are appended with default costs.
 * If several assessments exist for one type, the worst condition wins.
 */
export function applyAssessments<T extends ScenarioComponentLike>(
  existing: readonly T[],
  assessments: readonly ComponentAssessment[],
): (T | ScenarioComponentLike)[] {
  const rank: Record<Condition, number> = { gut: 0, mittel: 1, schlecht: 2 };
  const worst = new Map<TwinComponentType, ComponentAssessment>();
  for (const a of assessments) {
    const prev = worst.get(a.type);
    if (!prev || rank[a.condition] > rank[prev.condition]) worst.set(a.type, a);
  }
  const result: (T | ScenarioComponentLike)[] = existing.map((c) => {
    const a = worst.get(c.type);
    if (!a) return c;
    const m = mapConditionToLife(a);
    return { ...c, ageYears: m.ageYears, remainingLifeYears: m.remainingLifeYears };
  });
  for (const [type, a] of worst) {
    if (existing.some((c) => c.type === type)) continue;
    const m = mapConditionToLife(a);
    result.push({
      type,
      ageYears: m.ageYears,
      remainingLifeYears: m.remainingLifeYears,
      renewalCostPerSqm: DEFAULT_RENEWAL_COST_PER_SQM[type],
      costShare: 1,
      paidFromWegReserve: false,
    });
  }
  return result;
}
