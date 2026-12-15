import type { PathResult } from '../engine/path';
import { parseScenario, type ScenarioInput } from '../schema/input';
import { simulateDeterministicDetailed } from '../simulate';
import { bisectMax } from './bisect';
import {
  criterionLabel,
  evaluateDeterministicCriterion,
  evaluateMcCriterion,
  isDeterministic,
  type CriterionValue,
  type McMetrics,
  type SolverCriterion,
} from './criteria';
import { defaultMcRunner } from './mc-runner';
import { annualNetColdRent, withPrice, type FinancingMode } from './price';

/** Runs the Monte Carlo simulation for one scenario; must be deterministic for a fixed seed (CRN). */
export type McRunner = (input: ScenarioInput, opts: { paths: number; seed: number }) => McMetrics;

export type MaxPrice = number | null | 'unbounded';

export interface SolverProgress {
  /** Model runs so far (MC runs + deterministic runs). */
  evaluations: number;
  /** Index of the criterion being solved. */
  criterionIndex: number;
  criterionCount: number;
  /** Price of the last evaluation. */
  price: number;
}

export interface SolveOptions {
  /** MC paths per evaluation (default 2000). */
  paths?: number;
  /** CRN seed used for every evaluation (default input.simulation.seed). */
  seed?: number;
  /** Bisection precision in EUR (default 500). */
  tolerance?: number;
  /** Lower bracket end (default 0.3 × offer price). */
  lo?: number;
  /** Upper bracket end (default 2 × offer price). */
  hi?: number;
  /** Bracket expansions per side (lo/2, hi×2), default 3. */
  maxExpansions?: number;
  financing?: FinancingMode;
  /** Per-criterion bracket overriding lo/hi (e. g. from an earlier solve). */
  brackets?: ({ lo: number; hi: number } | undefined)[];
  /**
   * Only the overall maximum is needed (sensitivity table): criteria are solved cheapest first (deterministic,
   * then MC), and a criterion already satisfied at the running minimum is not solved further (its result is
   * then the lower bound `maxPrice` with `lowerBoundOnly: true`).
   */
  overallOnly?: boolean;
  /** Root finder on the price; default 'interpolation' (safeguarded regula falsi), see `bisectMax`. */
  method?: 'bisection' | 'interpolation';
  runMc?: McRunner;
  onProgress?: (p: SolverProgress) => void;
  /** Clock for `runtimeMs` (default performance.now); not used in the computation itself. */
  now?: () => number;
}

export interface SolverWarning {
  criterionIndex: number;
  kind: 'nonMonotonic';
  message: string;
  /** Evaluated prices that contradict the monotonicity assumption. */
  prices: number[];
}

export interface CriterionResult {
  criterion: SolverCriterion;
  label: string;
  /** Highest price satisfying the criterion (± tolerance); null = not even at the lowest price; 'unbounded' = still at the highest. */
  maxPrice: MaxPrice;
  /** Bracket at the end: lo satisfied, hi not satisfied. */
  bracket: [number, number] | null;
  /** Criterion statistic at `maxPrice` (if numeric). */
  valueAtMax: number | null;
  iterations: number;
  /** maxPrice is only a lower bound (overallOnly mode: satisfied at the binding price, not solved further). */
  lowerBoundOnly?: boolean;
}

export interface SolveResult {
  offerPrice: number;
  maxPriceByCriterion: CriterionResult[];
  /** Minimum over the criteria; null if any criterion is never satisfiable; 'unbounded' if all are unbounded. */
  maxPrice: MaxPrice;
  binding: SolverCriterion | null;
  bindingIndex: number | null;
  /** maxPrice / annual net cold rent (Kaufpreisfaktor). */
  factor: number | null;
  perSqm: number | null;
  /** maxPrice − offer price (EUR) and relative to the offer price. */
  deltaEur: number | null;
  deltaPct: number | null;
  iterations: number;
  evaluations: number;
  warnings: SolverWarning[];
  runtimeMs: number;
}

interface CacheEntry {
  input: ScenarioInput;
  mc?: McMetrics;
  det?: PathResult;
}

function defaultNow(): number {
  return globalThis.performance ? globalThis.performance.now() : 0;
}

/**
 * Maximum purchase price under combinable target criteria. Per criterion a bisection on the price with Common
 * Random Numbers: every MC evaluation uses the same seed and path count, so the simulated market paths and
 * idiosyncratic events are identical at every price and the criterion is (nearly) monotone in the price. MC runs
 * are cached by price and shared across criteria (known points tighten the other criteria's brackets).
 */
export function solveMaxPrice(
  rawInput: ScenarioInput | unknown,
  criteria: SolverCriterion[],
  opts: SolveOptions = {},
): SolveResult {
  const now = opts.now ?? defaultNow;
  const t0 = now();
  const input = parseScenario(rawInput);
  const offerPrice = input.purchase.price;
  const paths = opts.paths ?? 2000;
  const seed = opts.seed ?? input.simulation.seed;
  const tolerance = opts.tolerance ?? 500;
  const runMc = opts.runMc ?? defaultMcRunner;
  const financing = opts.financing ?? 'keepLtv';

  const cache = new Map<number, CacheEntry>();
  let evaluations = 0;
  let criterionIndex = 0;

  const entry = (price: number): CacheEntry => {
    let e = cache.get(price);
    if (!e) {
      e = { input: withPrice(input, price, { financing }) };
      cache.set(price, e);
    }
    return e;
  };
  const progress = (price: number) =>
    opts.onProgress?.({ evaluations, criterionIndex, criterionCount: criteria.length, price });

  const evaluate = (c: SolverCriterion, price: number): CriterionValue => {
    const e = entry(price);
    if (isDeterministic(c)) {
      if (!e.det) {
        e.det = simulateDeterministicDetailed(e.input);
        evaluations++;
        progress(price);
      }
      return evaluateDeterministicCriterion(c, e.input, e.det);
    }
    if (!e.mc) {
      e.mc = runMc(e.input, { paths, seed });
      evaluations++;
      progress(price);
    }
    return evaluateMcCriterion(c, e.mc);
  };

  /** Prices already simulated with the data `c` needs, with the criterion value. */
  const knownValues = (c: SolverCriterion): [number, CriterionValue][] => {
    const out: [number, CriterionValue][] = [];
    for (const [price, e] of cache) {
      if (isDeterministic(c) ? e.det : e.mc) out.push([price, evaluate(c, price)]);
    }
    return out.sort((a, b) => a[0] - b[0]);
  };

  const results: CriterionResult[] = new Array<CriterionResult>(criteria.length);
  const warnings: SolverWarning[] = [];
  let iterations = 0;
  const order = criteria.map((_, i) => i);
  if (opts.overallOnly) {
    order.sort(
      (a, b) => Number(!isDeterministic(criteria[a]!)) - Number(!isDeterministic(criteria[b]!)),
    );
  }
  let runningMin: number | null = null;
  for (criterionIndex of order) {
    const c = criteria[criterionIndex]!;
    if (opts.overallOnly && runningMin !== null) {
      const v = evaluate(c, runningMin);
      if (v.satisfied) {
        results[criterionIndex] = {
          criterion: c,
          label: criterionLabel(c),
          maxPrice: runningMin,
          bracket: null,
          valueAtMax: v.value,
          iterations: 0,
          lowerBoundOnly: true,
        };
        continue;
      }
    }
    const br = opts.brackets?.[criterionIndex];
    let lo = br?.lo ?? opts.lo ?? 0.3 * offerPrice;
    let hi = br?.hi ?? opts.hi ?? 2 * offerPrice;
    if (opts.overallOnly && runningMin !== null) {
      hi = Math.min(hi, runningMin);
      lo = Math.min(lo, hi / 2);
    }
    const outcome = bisectMax((p) => evaluate(c, p).margin, {
      lo,
      hi,
      tolerance,
      ...(opts.maxExpansions !== undefined ? { maxExpansions: opts.maxExpansions } : {}),
      ...(opts.method ? { method: opts.method } : {}),
      known: () => knownValues(c).map(([p, v]) => [p, v.margin] as [number, number]),
    });
    let maxPrice: MaxPrice;
    let bracket: [number, number] | null = null;
    let valueAtMax: number | null = null;
    if (outcome.kind === 'found') {
      iterations += outcome.iterations;
      maxPrice = outcome.lo;
      bracket = [outcome.lo, outcome.hi];
      valueAtMax = evaluate(c, outcome.lo).value;
    } else {
      maxPrice = outcome.kind === 'never' ? null : 'unbounded';
    }
    results[criterionIndex] = {
      criterion: c,
      label: criterionLabel(c),
      maxPrice,
      bracket,
      valueAtMax,
      iterations: outcome.kind === 'found' ? outcome.iterations : 0,
    };
    if (typeof maxPrice === 'number' && (runningMin === null || maxPrice < runningMin)) {
      runningMin = maxPrice;
    }
    if (opts.overallOnly && maxPrice === null) {
      // The overall result is null already; the remaining criteria are not evaluated.
      for (const j of order) {
        results[j] ??= {
          criterion: criteria[j]!,
          label: criterionLabel(criteria[j]!),
          maxPrice: 'unbounded',
          bracket: null,
          valueAtMax: null,
          iterations: 0,
          lowerBoundOnly: true,
        };
      }
      break;
    }
    const w = monotonicityWarning(criterionIndex, c, knownValues(c));
    if (w) warnings.push(w);
  }

  const agg = aggregate(results);
  const finite = typeof agg.maxPrice === 'number' ? agg.maxPrice : null;
  return {
    offerPrice,
    maxPriceByCriterion: results,
    maxPrice: agg.maxPrice,
    binding: agg.bindingIndex === null ? null : criteria[agg.bindingIndex]!,
    bindingIndex: agg.bindingIndex,
    factor: finite === null ? null : finite / annualNetColdRent(input),
    perSqm: finite === null ? null : finite / input.property.livingArea,
    deltaEur: finite === null ? null : finite - offerPrice,
    deltaPct: finite === null ? null : finite / offerPrice - 1,
    iterations,
    evaluations,
    warnings,
    runtimeMs: now() - t0,
  };
}

/** Overall maximum price: minimum over the criteria. */
export function aggregate(results: { maxPrice: MaxPrice; lowerBoundOnly?: boolean }[]): {
  maxPrice: MaxPrice;
  bindingIndex: number | null;
} {
  if (results.length === 0) return { maxPrice: 'unbounded', bindingIndex: null };
  let best: number | null = null;
  let bindingIndex: number | null = null;
  for (let i = 0; i < results.length; i++) {
    const m = results[i]!.maxPrice;
    if (m === null) return { maxPrice: null, bindingIndex: i };
    // Lower bounds (overallOnly) are ≥ the price of a solved criterion and never bind.
    if (m !== 'unbounded' && !results[i]!.lowerBoundOnly && (best === null || m < best)) {
      best = m;
      bindingIndex = i;
    }
  }
  return best === null
    ? { maxPrice: 'unbounded', bindingIndex: null }
    : { maxPrice: best, bindingIndex };
}

/**
 * Checks the monotonicity assumption on all evaluated prices: a satisfied price above a non-satisfied one means
 * the criterion is not monotone in the price (or MC noise despite CRN), so the bisection result may not be the
 * global maximum.
 */
function monotonicityWarning(
  criterionIndex: number,
  c: SolverCriterion,
  points: [number, CriterionValue][],
): SolverWarning | null {
  let firstFail: number | null = null;
  const bad: number[] = [];
  for (const [price, v] of points) {
    if (!v.satisfied && firstFail === null) firstFail = price;
    else if (v.satisfied && firstFail !== null) bad.push(price);
  }
  if (bad.length === 0) return null;
  const fmt = (x: number) => `${Math.round(x).toLocaleString('de-DE')} €`;
  return {
    criterionIndex,
    kind: 'nonMonotonic',
    prices: [firstFail!, ...bad],
    message: `${criterionLabel(c)}: nicht monoton im Kaufpreis – verletzt bei ${fmt(firstFail!)}, aber erfüllt bei ${bad.map(fmt).join(', ')}. Ergebnis ggf. nicht das globale Maximum.`,
  };
}
