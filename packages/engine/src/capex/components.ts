import { COMPONENT_LABELS, COMPONENT_LIFETIMES } from '../config/defaults/component-lifetimes';
import type { ScenarioInput } from '../schema/input';

export interface CapexEvent {
  calendarYear: number;
  label: string;
  /** Gross amount (incl. VAT) borne by the investor. */
  amount: number;
  kind: 'maintenance' | 'improvement';
  paidFromWegReserve: boolean;
  /** Routine annual maintenance (excluded from the 15 % test, § 6 Abs. 1 Nr. 1a Satz 2 EStG). */
  routine?: boolean;
  /** Optional exact date (ISO); used for the 3-year window of § 6 Abs. 1 Nr. 1a EStG. */
  date?: string;
}

export interface ComponentRenewalOptions {
  /** Multiplier per component type (e. g. stochastic cost shocks). */
  costFactors?: Record<string, number>;
  /** First renewal as calendar year per component type; repetitions follow every typical lifetime. */
  renewalYearOverrides?: Record<string, number>;
}

/**
 * Component renewals and immediate measures within the simulation horizon.
 * `costIndex[t]` is the construction cost index of simulation year t + 1 (1.0 = start year).
 */
export function componentRenewals(
  input: ScenarioInput,
  costIndex: number[],
  opts: ComponentRenewalOptions = {},
): CapexEvent[] {
  const { startYear, horizonYears } = input.simulation;
  if (costIndex.length < horizonYears) {
    throw new RangeError(`costIndex has ${costIndex.length} entries, need ${horizonYears}`);
  }
  const endYear = startYear + horizonYears - 1;
  const events: CapexEvent[] = [];

  const handoverDate = input.purchase.handoverDate;
  const handoverYear = Number(handoverDate.slice(0, 4));
  if (handoverYear >= startYear && handoverYear <= endYear) {
    for (const m of input.purchase.immediateMeasures) {
      if (m.amount <= 0) continue;
      events.push({
        calendarYear: handoverYear,
        label: m.label,
        amount: m.amount,
        kind: m.kind,
        paidFromWegReserve: false,
        routine: false,
        date: handoverDate,
      });
    }
  }

  for (const c of input.property.components) {
    const lifetime = COMPONENT_LIFETIMES.value[c.type];
    const firstYear =
      opts.renewalYearOverrides?.[c.type] ?? startYear + Math.floor(c.remainingLifeYears);
    const factor = opts.costFactors?.[c.type] ?? 1;
    for (let y = firstYear; y <= endYear; y += lifetime) {
      if (y < startYear) continue;
      const index = costIndex[y - startYear]!;
      const amount = c.renewalCostPerSqm * input.property.livingArea * c.costShare * index * factor;
      if (amount <= 0) continue;
      events.push({
        calendarYear: y,
        label: `Erneuerung ${COMPONENT_LABELS[c.type]}`,
        amount,
        // Like-for-like replacement is Erhaltungsaufwand (R 21.1 Abs. 1 EStR).
        kind: 'maintenance',
        paidFromWegReserve: c.paidFromWegReserve,
        routine: false,
      });
    }
  }
  return events.sort((a, b) => a.calendarYear - b.calendarYear);
}
