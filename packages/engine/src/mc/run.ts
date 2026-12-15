import {
  marketYearsFromPaths,
  precomputePathStatic,
  simulatePath,
  type Decisions,
  type MarketYear,
} from '../engine/path';
import { simulateMarketPaths } from '../market/paths';
import type { ScenarioInput } from '../schema/input';
import type { YearState } from '../schema/output';
import { drawPathEvents } from './events';

export interface MonteCarloOptions {
  /** Total number of paths (default simulation.paths). */
  paths?: number;
  /** Default simulation.seed. */
  seed?: number;
  /** Decisions per (global) path index; undefined = none. Decisions never shift random draws. */
  decisions?: (pathIndex: number) => Decisions | undefined;
  /** Compute IRRs for every exit-matrix row (default false; only the exit year's IRR is computed). */
  exitMatrixIrr?: boolean;
  /** Simulate only paths [start, end) of `paths` (worker sharding); path indices stay global (CRN). */
  pathRange?: [start: number, end: number];
  /** Keep the full YearStates per path (memory-heavy; default false). */
  keepYearStates?: boolean;
  /** Called every `progressEvery` paths and at the end with (paths done, paths in this run). */
  onProgress?: (done: number, total: number) => void;
  /** Default 250. */
  progressEvery?: number;
}

/** Names of the per-path drivers in `MonteCarloResult.inputs` (for the Spearman ranking). */
export const MC_DRIVERS = [
  'interestAtRefix',
  'inflation',
  'rentGrowth',
  'terminalMultiple',
  'turnovers',
  'capexTotal',
  'etfReturn',
] as const;
export type McDriver = (typeof MC_DRIVERS)[number];

export interface MonteCarloResult {
  /** Number of paths in this result. */
  paths: number;
  /** Global index of the first path (0 for a full or merged run). */
  pathOffset: number;
  years: number;
  startYear: number;
  // Path-major, idx = p * years + t; NaN after the exit year.
  netWorth: Float64Array;
  outstandingDebt: Float64Array;
  cumulativeLiquidity: Float64Array;
  cashFlowAfterTax: Float64Array;
  /** NaN where the DSCR is undefined (no debt service) and after the exit. */
  dscr: Float64Array;
  marketValue: Float64Array;
  // Per path.
  terminalWealthProperty: Float64Array;
  terminalWealthEtf: Float64Array;
  /** NaN where the IRR does not exist. */
  irrAfterTax: Float64Array;
  minCumulativeLiquidity: Float64Array;
  /** Simulation year of the sale (1-based). */
  exitYear: Int32Array;
  /**
   * Per-path drivers over the holding period: interestAtRefix = mean market rate in the years a fixed-rate period
   * ends (mean over the holding period if none), inflation / rentGrowth / etfReturn = arithmetic means,
   * terminalMultiple = price multiple at exit, turnovers = drawn tenant turnovers, capexTotal = investor cash for
   * capex and special levies.
   */
  inputs: Record<McDriver, Float64Array>;
  yearStates?: YearState[][];
}

/** Calendar years in which a fixed-rate period of any tranche ends (follow-ups every followUpFixedRatePeriodYears). */
function refixYears(input: ScenarioInput): Set<number> {
  const out = new Set<number>();
  const end = input.simulation.startYear + input.simulation.horizonYears;
  for (const tr of input.financing.tranches) {
    const first = (tr.disbursements ?? [{ date: input.purchase.handoverDate }])
      .map((d) => d.date)
      .sort()[0]!;
    let y = Number(first.slice(0, 4)) + tr.fixedRatePeriodYears;
    while (y < end) {
      out.add(y);
      y += input.financing.followUpFixedRatePeriodYears;
    }
  }
  return out;
}

function allocate(
  paths: number,
  years: number,
  offset: number,
  startYear: number,
): MonteCarloResult {
  const n = paths * years;
  const f = () => new Float64Array(n).fill(Number.NaN);
  const inputs = {} as Record<McDriver, Float64Array>;
  for (const k of MC_DRIVERS) inputs[k] = new Float64Array(paths);
  return {
    paths,
    pathOffset: offset,
    years,
    startYear,
    netWorth: f(),
    outstandingDebt: f(),
    cumulativeLiquidity: f(),
    cashFlowAfterTax: f(),
    dscr: f(),
    marketValue: f(),
    terminalWealthProperty: new Float64Array(paths),
    terminalWealthEtf: new Float64Array(paths),
    irrAfterTax: new Float64Array(paths),
    minCumulativeLiquidity: new Float64Array(paths),
    exitYear: new Int32Array(paths),
    inputs,
  };
}

/**
 * Monte Carlo simulation: correlated market paths (simulateMarketPaths) + idiosyncratic events (drawPathEvents) →
 * `simulatePath` per path with CPI-linked costs. Path p depends only on (seed, p), so it is identical regardless of
 * the total number of paths, of sharding (`pathRange`) and of the decisions taken on other paths.
 * Pure: same input and options → same result.
 */
export function runMonteCarlo(
  input: ScenarioInput,
  opts: MonteCarloOptions = {},
): MonteCarloResult {
  const sim = input.simulation;
  const total = opts.paths ?? sim.paths;
  if (!Number.isInteger(total) || total < 1)
    throw new RangeError('paths must be a positive integer');
  const seed = opts.seed ?? sim.seed;
  const [start, end] = opts.pathRange ?? [0, total];
  if (
    !Number.isInteger(start) ||
    !Number.isInteger(end) ||
    start < 0 ||
    end > total ||
    start >= end
  )
    throw new RangeError(`invalid pathRange [${start}, ${end}) for ${total} paths`);
  const H = sim.horizonYears;
  const startYear = sim.startYear;
  // simulateMarketPaths has no offset: paths 0 … end − 1 are generated, the first `start` are discarded (cheap).
  const mp = simulateMarketPaths(seed === sim.seed ? sim : { ...sim, seed }, { paths: end });
  const pre = precomputePathStatic(input);
  const refix = refixYears(input);
  const handoverYear = pre.handoverYear;
  const withIrr = opts.exitMatrixIrr === true;
  const n = end - start;
  const out = allocate(n, H, start, startYear);
  const states: YearState[][] | undefined = opts.keepYearStates ? [] : undefined;
  const every = Math.max(1, Math.floor(opts.progressEvery ?? 250));

  for (let k = 0; k < n; k++) {
    const p = start + k;
    const market: MarketYear[] = marketYearsFromPaths(mp, p, startYear);
    const ev = drawPathEvents(input, seed, p, market);
    const decisions = opts.decisions?.(p);
    const r = simulatePath(
      input,
      market,
      {
        leaseEvents: ev.leaseEvents,
        componentCostFactors: ev.componentCostFactors,
        renewalYearOverrides: ev.renewalYearOverrides,
        specialLevies: ev.specialLevies,
        etfReturns: ev.etfReturns,
        costIndexMode: 'inflationLinked',
        exitMatrixIrr: withIrr,
        fullExitMatrix: withIrr,
        ...(decisions ? { decisions } : {}),
      },
      pre,
    );
    const base = k * H;
    const ys = r.years;
    for (let t = 0; t < ys.length; t++) {
      const y = ys[t]!;
      out.netWorth[base + t] = y.netWorth;
      out.outstandingDebt[base + t] = y.outstandingDebt;
      out.cumulativeLiquidity[base + t] = y.cumulativeLiquidity;
      out.cashFlowAfterTax[base + t] = y.cashFlowAfterTax;
      out.dscr[base + t] = y.dscr ?? Number.NaN;
      out.marketValue[base + t] = y.marketValue;
    }
    const s = r.summary;
    out.terminalWealthProperty[k] = s.terminalWealthProperty;
    out.terminalWealthEtf[k] = s.terminalWealthEtf;
    out.irrAfterTax[k] = s.irrAfterTax ?? Number.NaN;
    out.minCumulativeLiquidity[k] = s.minCumulativeLiquidity;
    out.exitYear[k] = s.exitYear;

    const ex = s.exitYear;
    let infl = 0;
    let rent = 0;
    let etf = 0;
    let rAll = 0;
    let rRefix = 0;
    let nRefix = 0;
    for (let t = 0; t < ex; t++) {
      const m = market[t]!;
      infl += m.inflation;
      rent += m.marketRentGrowth;
      etf += ev.etfReturns[t]!;
      rAll += m.interestRate;
      if (refix.has(startYear + t)) {
        rRefix += m.interestRate;
        nRefix++;
      }
    }
    let turnovers = 0;
    for (const evs of Object.values(ev.leaseEvents))
      for (let t = 0; t < ex; t++)
        if (evs[t]!.turnover && startYear + t >= handoverYear) turnovers++;
    let capex = 0;
    for (const y of ys) capex -= (y.capexCashOut ?? 0) + (y.specialLevies ?? 0);
    out.inputs.interestAtRefix[k] = nRefix > 0 ? rRefix / nRefix : rAll / ex;
    out.inputs.inflation[k] = infl / ex;
    out.inputs.rentGrowth[k] = rent / ex;
    out.inputs.terminalMultiple[k] = market[ex - 1]!.priceMultiple;
    out.inputs.turnovers[k] = turnovers;
    out.inputs.capexTotal[k] = capex;
    out.inputs.etfReturn[k] = etf / ex;
    if (states) states.push(ys);
    if (opts.onProgress && ((k + 1) % every === 0 || k + 1 === n)) opts.onProgress(k + 1, n);
  }
  if (states) out.yearStates = states;
  return out;
}

/** Concatenates shards in path order (sorted by pathOffset); they must be contiguous and have equal dimensions. */
export function mergeMonteCarlo(parts: MonteCarloResult[]): MonteCarloResult {
  if (parts.length === 0) throw new RangeError('mergeMonteCarlo: no parts');
  const sorted = [...parts].sort((a, b) => a.pathOffset - b.pathOffset);
  const first = sorted[0]!;
  let paths = 0;
  for (const p of sorted) {
    if (p.years !== first.years || p.startYear !== first.startYear)
      throw new RangeError('mergeMonteCarlo: dimensions differ');
    if (p.pathOffset !== first.pathOffset + paths)
      throw new RangeError('mergeMonteCarlo: shards are not contiguous');
    paths += p.paths;
  }
  const out = allocate(paths, first.years, first.pathOffset, first.startYear);
  const series = [
    'netWorth',
    'outstandingDebt',
    'cumulativeLiquidity',
    'cashFlowAfterTax',
    'dscr',
    'marketValue',
  ] as const;
  const perPath = [
    'terminalWealthProperty',
    'terminalWealthEtf',
    'irrAfterTax',
    'minCumulativeLiquidity',
  ] as const;
  let off = 0;
  const keep = sorted.every((p) => p.yearStates !== undefined);
  const states: YearState[][] = [];
  for (const p of sorted) {
    for (const k of series) out[k].set(p[k], off * first.years);
    for (const k of perPath) out[k].set(p[k], off);
    out.exitYear.set(p.exitYear, off);
    for (const k of MC_DRIVERS) out.inputs[k].set(p.inputs[k], off);
    if (keep) states.push(...p.yearStates!);
    off += p.paths;
  }
  if (keep) out.yearStates = states;
  return out;
}
