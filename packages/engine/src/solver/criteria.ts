import type { PathResult } from '../engine/path';
import type { ScenarioInput } from '../schema/input';
import { quantiles } from '../stats';
import { monthsFromDateInYear } from '../util/date';

/**
 * Target criteria of the max-price solver. Each is optional and they combine with AND; the overall maximum
 * price is the minimum over the per-criterion maxima.
 */
export type SolverCriterion =
  /** Median terminal wealth of the property investor ≥ median terminal wealth of the ETF investor (VOFI). */
  | { kind: 'p50VsEtf' }
  /** P(terminal wealth property > terminal wealth ETF) ≥ min. */
  | { kind: 'pBeatsEtf'; min: number }
  /** P(top-up) ≤ max, top-up = min cumulative liquidity < −buffer (buffer default 0 €). */
  | { kind: 'pTopUp'; max: number; buffer?: number }
  /** P90 of the largest cumulative shortfall max(0, −min cumulative liquidity) ≤ max (EUR). */
  | { kind: 'maxShortfallP90'; max: number }
  /** Median IRR after tax ≥ min (decimal). Paths without IRR count as −100 %. */
  | { kind: 'irrP50'; min: number }
  /** Deterministic: monthly cash flow after tax in the first holding year ≥ min (EUR per month). */
  | { kind: 'cfYear1Monthly'; min: number };

export type CriterionKind = SolverCriterion['kind'];

/** Per-path Monte Carlo metrics the stochastic criteria need (path-major, length = paths). */
export interface McMetrics {
  terminalWealthProperty: Float64Array;
  terminalWealthEtf: Float64Array;
  /** NaN where the IRR is undefined. */
  irrAfterTax: Float64Array;
  minCumulativeLiquidity: Float64Array;
}

export function isDeterministic(c: SolverCriterion): boolean {
  return c.kind === 'cfYear1Monthly';
}

/** German label for UI and reports. */
export function criterionLabel(c: SolverCriterion): string {
  const pct = (v: number) => `${(v * 100).toLocaleString('de-DE', { maximumFractionDigits: 2 })} %`;
  const eur = (v: number) => `${Math.round(v).toLocaleString('de-DE')} €`;
  switch (c.kind) {
    case 'p50VsEtf':
      return 'P50-Endvermögen Immobilie ≥ P50 ETF';
    case 'pBeatsEtf':
      return `P(Immobilie > ETF) ≥ ${pct(c.min)}`;
    case 'pTopUp':
      return `P(Nachschuss${c.buffer ? ` > ${eur(c.buffer)}` : ''}) ≤ ${pct(c.max)}`;
    case 'maxShortfallP90':
      return `P90 max. kumulierter Nachschuss ≤ ${eur(c.max)}`;
    case 'irrP50':
      return `IRR nach Steuern (P50) ≥ ${pct(c.min)}`;
    case 'cfYear1Monthly':
      return `Cashflow n. St. Jahr 1 ≥ ${eur(c.min)}/Monat`;
  }
}

export interface CriterionValue {
  /** The measured statistic (same unit as the threshold). */
  value: number;
  /** Signed distance to the threshold, ≥ 0 ⇔ satisfied; assumed non-increasing in the price. */
  margin: number;
  satisfied: boolean;
}

function done(value: number, margin: number): CriterionValue {
  return { value, margin, satisfied: margin >= 0 };
}

/** Fraction of paths where `pred` holds. */
function share(n: number, pred: (i: number) => boolean): number {
  if (n === 0) return Number.NaN;
  let k = 0;
  for (let i = 0; i < n; i++) if (pred(i)) k++;
  return k / n;
}

/** Monthly cash flow after tax in the first year with ownership (months from handover). */
export function cashFlowYear1Monthly(input: ScenarioInput, det: PathResult): number {
  for (const y of det.years) {
    const months = monthsFromDateInYear(input.purchase.handoverDate, y.calendarYear);
    if (months > 0) return y.cashFlowAfterTax / months;
  }
  return Number.NaN;
}

/** Evaluates a stochastic criterion on MC metrics. */
export function evaluateMcCriterion(c: SolverCriterion, m: McMetrics): CriterionValue {
  const n = m.terminalWealthProperty.length;
  switch (c.kind) {
    case 'p50VsEtf': {
      const pp = quantiles(m.terminalWealthProperty, [0.5])[0]!;
      const pe = quantiles(m.terminalWealthEtf, [0.5])[0]!;
      return done(pp - pe, pp - pe);
    }
    case 'pBeatsEtf': {
      const p = share(n, (i) => m.terminalWealthProperty[i]! > m.terminalWealthEtf[i]!);
      return done(p, p - c.min);
    }
    case 'pTopUp': {
      const buffer = c.buffer ?? 0;
      const p = share(n, (i) => m.minCumulativeLiquidity[i]! < -buffer);
      return done(p, c.max - p);
    }
    case 'maxShortfallP90': {
      const s = new Float64Array(n);
      for (let i = 0; i < n; i++) s[i] = Math.max(0, -m.minCumulativeLiquidity[i]!);
      const q = quantiles(s, [0.9])[0]!;
      return done(q, c.max - q);
    }
    case 'irrP50': {
      const v = new Float64Array(n);
      for (let i = 0; i < n; i++) {
        const x = m.irrAfterTax[i]!;
        v[i] = Number.isFinite(x) ? x : -1;
      }
      const q = quantiles(v, [0.5])[0]!;
      return done(q, q - c.min);
    }
    case 'cfYear1Monthly':
      throw new Error('cfYear1Monthly is deterministic');
  }
}

/** Evaluates the deterministic criterion on the base case. */
export function evaluateDeterministicCriterion(
  c: SolverCriterion,
  input: ScenarioInput,
  det: PathResult,
): CriterionValue {
  if (c.kind !== 'cfYear1Monthly') throw new Error(`${c.kind} is stochastic`);
  const cf = cashFlowYear1Monthly(input, det);
  return done(cf, Number.isNaN(cf) ? -Infinity : cf - c.min);
}
