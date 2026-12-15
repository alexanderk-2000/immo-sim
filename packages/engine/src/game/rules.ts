import {
  marketYearsFromPaths,
  simulatePath,
  type Decisions,
  type MarketYear,
  type PathResult,
} from '../engine/path';
import { simulateMarketPaths } from '../market/paths';
import { drawPathEvents } from '../mc/events';
import { runMonteCarlo, type MonteCarloResult } from '../mc/run';
import type { ScenarioInput } from '../schema/input';
import { quantile } from '../stats';
import type { FixedTerm, LoanTerm } from '../config/defaults/game';
import { compilePlan, emptyPlan, periodInForce, type BaseContext, type Plan } from './plan';
import { offeredRate } from './rates';

export type Comparator = '>' | '>=' | '<' | '<=';

/**
 * Rule conditions (JSON). All are evaluated at the start of simulation year t with information available then:
 * the path state at the end of year t − 1 and the market data of year t (rate offered in t, multiple of t).
 * - followUpRate: rate of the follow-up period in force in t (for a refix in t: the rate offered under the scenario's
 *   term before any choice); false before the first refix;
 * - refixThisYear: a fixed-rate period of an original tranche ends in t;
 * - ltv, dscr, cumulativeLiquidity: end of t − 1 (year 1: LTV = principal / price, DSCR undefined → false,
 *   liquidity 0);
 * - year: simulation year t (1-based); priceMultiple: market multiple of year t.
 */
export type Condition =
  | { kind: 'followUpRate'; op: Comparator; value: number }
  | { kind: 'refixThisYear' }
  | { kind: 'ltv'; op: Comparator; value: number }
  | { kind: 'dscr'; op: Comparator; value: number }
  | { kind: 'cumulativeLiquidity'; op: Comparator; value: number }
  | { kind: 'year'; op: Comparator; value: number }
  | { kind: 'priceMultiple'; op: Comparator; value: number }
  | { kind: 'all'; conditions: Condition[] }
  | { kind: 'any'; conditions: Condition[] };

/** Actions (JSON), applied in year t: Sondertilgung / cash-out at the end of t, sale at the end of t, term at a refix in t. */
export type Action =
  | { kind: 'maxSpecialRepayment' }
  | { kind: 'cashOutRefinance'; targetLtv: number; term?: FixedTerm }
  | { kind: 'sell' }
  | { kind: 'chooseFixedPeriod'; term: LoanTerm };

export interface Rule {
  id: string;
  label?: string;
  when: Condition;
  then: Action;
}

export interface RuleFiring {
  year: number;
  calendarYear: number;
  ruleId: string;
  action: Action;
}

export interface ResolvedRules {
  decisions: Decisions;
  /** Input to simulate with (yearly refixes when a term choice is possible, see `compilePlan`). */
  input: ScenarioInput;
  plan: Plan;
  firings: RuleFiring[];
  /** simulatePath runs needed (speculative re-runs). */
  runs: number;
  result: PathResult;
}

interface Snapshot {
  year: number;
  calendarYear: number;
  ltv: number | null;
  dscr: number | null;
  cumulativeLiquidity: number;
  priceMultiple: number;
  followUpRate: number | null;
  refixThisYear: boolean;
}

function compare(a: number, op: Comparator, b: number): boolean {
  switch (op) {
    case '>':
      return a > b;
    case '>=':
      return a >= b;
    case '<':
      return a < b;
    case '<=':
      return a <= b;
  }
}

export function evaluateCondition(c: Condition, s: Snapshot): boolean {
  switch (c.kind) {
    case 'all':
      return c.conditions.every((x) => evaluateCondition(x, s));
    case 'any':
      return c.conditions.some((x) => evaluateCondition(x, s));
    case 'refixThisYear':
      return s.refixThisYear;
    case 'followUpRate':
      return s.followUpRate !== null && compare(s.followUpRate, c.op, c.value);
    case 'ltv':
      return s.ltv !== null && compare(s.ltv, c.op, c.value);
    case 'dscr':
      return s.dscr !== null && compare(s.dscr, c.op, c.value);
    case 'cumulativeLiquidity':
      return compare(s.cumulativeLiquidity, c.op, c.value);
    case 'year':
      return compare(s.year, c.op, c.value);
    case 'priceMultiple':
      return compare(s.priceMultiple, c.op, c.value);
  }
}

function usesTermChoice(rules: Rule[]): boolean {
  return rules.some((r) => r.then.kind === 'chooseFixedPeriod');
}

/** Plan with the actions of year t (calendar year cy) applied. */
function applyActions(plan: Plan, cy: number, actions: Action[]): void {
  for (const a of actions) {
    if (a.kind === 'maxSpecialRepayment') plan.specialRepaymentAll[cy] = Infinity;
    else if (a.kind === 'cashOutRefinance')
      plan.cashOuts[cy] = { targetLtv: a.targetLtv, term: a.term ?? 10 };
    else if (a.kind === 'sell') plan.sellYear = cy;
    else plan.refixTermAll[cy] = a.term;
  }
}

function clearYear(plan: Plan, cy: number): void {
  delete plan.specialRepaymentAll[cy];
  delete plan.cashOuts[cy];
  delete plan.refixTermAll[cy];
  if (plan.sellYear === cy) delete plan.sellYear;
}

const actionsKey = (a: Action[]): string => JSON.stringify(a);

/**
 * Turns rules into decisions for one path without look-ahead. Sequential resolution: the path is simulated with the
 * current plan; for t = 1 … the rules are evaluated on the state at the end of t − 1 (which only depends on decisions
 * of years < t) and the market of year t. When the fired actions of t differ from the plan, the plan is corrected and
 * — speculating that the same actions persist — also set for all later years, then the path is re-simulated. Later
 * years are checked again, so the speculation never leaks information: the decision of year t is a function of the
 * path up to t only. The first matching rule per action kind wins; a sale ends the evaluation.
 */
export function resolveRules(
  rules: Rule[],
  input: ScenarioInput,
  opts: { market: MarketYear[]; context: BaseContext; seed?: number; pathIndex?: number },
): ResolvedRules {
  const { market, context } = opts;
  const { startYear, horizonYears: H } = input.simulation;
  const seedInfo = { seed: opts.seed ?? input.simulation.seed, pathIndex: opts.pathIndex ?? 0 };
  // Resolution runs over the whole horizon unless the scenario holds for a fixed period ('optimal' would look ahead).
  const holding = input.exit.holdingPeriod === 'optimal' ? H : input.exit.holdingPeriod;
  const resolveInput: ScenarioInput = { ...input, exit: { ...input.exit, holdingPeriod: holding } };
  const forceYearlyRefix = usesTermChoice(rules);
  const plan = emptyPlan();
  const planned = new Map<number, Action[]>();
  const firings: RuleFiring[] = [];
  let runs = 0;
  const simulate = () => {
    runs++;
    const c = compilePlan(resolveInput, market, context, plan, seedInfo, { forceYearlyRefix });
    return { c, r: simulatePath(c.input, market, c.ctx) };
  };
  let cur = simulate();
  const principal = input.financing.tranches.reduce((a, t) => a + t.principal, 0);

  for (let t = 1; t <= holding; t++) {
    if (cur.r.summary.exitYear < t) break;
    const cy = startYear + t - 1;
    const prev = cur.r.years[t - 2];
    // Rate in force / offered in t, ignoring a term choice in t itself.
    const ownTerm = plan.refixTermAll[cy];
    delete plan.refixTermAll[cy];
    const sched = compilePlan(resolveInput, market, context, plan, seedInfo).schedule;
    if (ownTerm !== undefined) plan.refixTermAll[cy] = ownTerm;
    let rate: number | null = null;
    let refixThisYear = false;
    for (const starts of Object.values(sched)) {
      const p = periodInForce(starts, cy);
      if (p) {
        const r = p.term === 'variable' ? offeredRate(input, market, cy, 'variable') : p.rate;
        rate = rate === null ? r : Math.max(rate, r);
      }
      if (starts.some((s) => s.calendarYear === cy)) refixThisYear = true;
    }
    const snap: Snapshot = {
      year: t,
      calendarYear: cy,
      ltv: prev ? prev.ltv : principal / input.purchase.price,
      dscr: prev ? prev.dscr : null,
      cumulativeLiquidity: prev ? prev.cumulativeLiquidity : 0,
      priceMultiple: market[t - 1]!.priceMultiple,
      followUpRate: rate,
      refixThisYear,
    };
    const actions: Action[] = [];
    const seen = new Set<string>();
    for (const rule of rules) {
      if (seen.has(rule.then.kind) || !evaluateCondition(rule.when, snap)) continue;
      seen.add(rule.then.kind);
      actions.push(rule.then);
      firings.push({ year: t, calendarYear: cy, ruleId: rule.id, action: rule.then });
    }
    const sell = actions.some((a) => a.kind === 'sell');
    if (actionsKey(actions) !== actionsKey(planned.get(t) ?? [])) {
      for (let s = t; s <= H; s++) {
        clearYear(plan, startYear + s - 1);
        planned.delete(s);
      }
      applyActions(plan, cy, actions);
      planned.set(t, actions);
      if (!sell) {
        const persistent = actions.filter((a) => a.kind !== 'sell');
        for (let s = t + 1; s <= H; s++) {
          applyActions(plan, startYear + s - 1, persistent);
          planned.set(s, persistent);
        }
      }
      cur = simulate();
    }
    if (sell) break;
  }
  // Drop speculative actions after the last evaluated year (they never affected an evaluated state).
  return {
    decisions: cur.c.ctx.decisions ?? {},
    input: cur.c.input,
    plan,
    firings,
    runs,
    result: cur.r,
  };
}

/** Decisions implementing `rules` on one path (see `resolveRules`; information up to the decision year only). */
export function decisionsFromRules(
  rules: Rule[],
  input: ScenarioInput,
  opts: { market: MarketYear[]; context: BaseContext; seed?: number; pathIndex?: number },
): Decisions {
  return resolveRules(rules, input, opts).decisions;
}

export interface FlexStats {
  p10: number;
  p50: number;
  p90: number;
  mean: number;
  /** P(minimum cumulative liquidity < 0), i.e. the investor had to inject money. */
  pTopUp: number;
  /** Mean VOFI advantage over the ETF benchmark (terminal wealth property − ETF). */
  meanAdvantageVsEtf: number;
}

export interface ValueOfFlexibility {
  paths: number;
  seed: number;
  without: FlexStats;
  with: FlexStats;
  /** with − without for every statistic. */
  delta: FlexStats;
  /** Mean of the pathwise differences in terminal wealth (Common Random Numbers) and its standard error. */
  meanPairedDelta: number;
  standardError: number;
  /** Share of paths on which at least one rule fired. */
  shareFired: number;
  firingsByRule: Record<string, number>;
}

function stats(mc: MonteCarloResult): FlexStats {
  const tw = mc.terminalWealthProperty;
  const sorted = Float64Array.from(tw).sort();
  let sum = 0;
  let adv = 0;
  let topUp = 0;
  for (let i = 0; i < mc.paths; i++) {
    sum += tw[i]!;
    adv += tw[i]! - mc.terminalWealthEtf[i]!;
    if (mc.minCumulativeLiquidity[i]! < 0) topUp++;
  }
  return {
    p10: quantile(sorted, 0.1),
    p50: quantile(sorted, 0.5),
    p90: quantile(sorted, 0.9),
    mean: sum / mc.paths,
    pTopUp: topUp / mc.paths,
    meanAdvantageVsEtf: adv / mc.paths,
  };
}

/**
 * „Wert der Flexibilität“ (real options, cf. de Neufville/Scholtes, Geltner): Monte Carlo with and without the rules on
 * the same seed (Common Random Numbers: identical market paths and events), rules resolved per path without
 * look-ahead. Note: terminal wealth is measured at the exit year; with a sale rule exits differ in time, the VOFI
 * advantage over the ETF (which mirrors all cash flows, incl. Sondertilgungen) is the fairer comparison.
 */
export function valueOfFlexibility(
  input: ScenarioInput,
  rules: Rule[],
  opts: { paths: number; seed?: number },
): ValueOfFlexibility {
  const seed = opts.seed ?? input.simulation.seed;
  const n = opts.paths;
  const without = runMonteCarlo(input, { paths: n, seed });
  const mp = simulateMarketPaths({ ...input.simulation, seed }, { paths: n });
  const decisions: Decisions[] = [];
  const firingsByRule: Record<string, number> = {};
  let fired = 0;
  let simInput = input;
  for (let p = 0; p < n; p++) {
    const market = marketYearsFromPaths(mp, p, input.simulation.startYear);
    const ev = drawPathEvents(input, seed, p, market);
    const res = resolveRules(rules, input, {
      market,
      context: {
        leaseEvents: ev.leaseEvents,
        componentCostFactors: ev.componentCostFactors,
        renewalYearOverrides: ev.renewalYearOverrides,
        specialLevies: ev.specialLevies,
        etfReturns: ev.etfReturns,
      },
      seed,
      pathIndex: p,
    });
    decisions.push(res.decisions);
    simInput = { ...input, financing: res.input.financing };
    if (res.firings.length > 0) fired++;
    for (const f of res.firings) firingsByRule[f.ruleId] = (firingsByRule[f.ruleId] ?? 0) + 1;
  }
  const withRules = runMonteCarlo(simInput, { paths: n, seed, decisions: (p) => decisions[p] });
  const a = stats(without);
  const b = stats(withRules);
  let sum = 0;
  let sq = 0;
  for (let i = 0; i < n; i++) {
    const d = withRules.terminalWealthProperty[i]! - without.terminalWealthProperty[i]!;
    sum += d;
    sq += d * d;
  }
  const mean = sum / n;
  const variance = n > 1 ? (sq - n * mean * mean) / (n - 1) : 0;
  return {
    paths: n,
    seed,
    without: a,
    with: b,
    delta: {
      p10: b.p10 - a.p10,
      p50: b.p50 - a.p50,
      p90: b.p90 - a.p90,
      mean: b.mean - a.mean,
      pTopUp: b.pTopUp - a.pTopUp,
      meanAdvantageVsEtf: b.meanAdvantageVsEtf - a.meanAdvantageVsEtf,
    },
    meanPairedDelta: mean,
    standardError: Math.sqrt(Math.max(0, variance) / n),
    shareFired: fired / n,
    firingsByRule,
  };
}
