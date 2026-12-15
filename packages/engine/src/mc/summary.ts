import type { ScenarioInput } from '../schema/input';
import { simulateDeterministicDetailed } from '../simulate';
import {
  correlationRanking,
  fanChart,
  histogram,
  pathAtQuantile,
  probability,
  probPerYear,
  summary,
  tornado,
  type CorrelationRankItem,
  type FanChart,
  type Histogram,
  type Summary,
  type TornadoItem,
} from '../stats';
import type { MonteCarloResult } from './run';

export interface MonteCarloSummary {
  paths: number;
  years: number;
  startYear: number;
  /** Quantiles 5/25/50/75/95 % per simulation year (paths after their exit are excluded). */
  fan: { netWorth: FanChart; outstandingDebt: FanChart; cumulativeLiquidity: FanChart };
  terminal: { property: Summary; etf: Summary; advantage: Summary };
  irr: Summary;
  /** terminalProperty and terminalEtf share the same bin edges (overlay). */
  histograms: { terminalProperty: Histogram; terminalEtf: Histogram; irr: Histogram };
  /** P(min. cumulative liquidity < 0): the investor has to inject money at some point. */
  pTopUp: number;
  /** P(min. cumulative liquidity < −buffer): the cumulative top-up exceeds the liquidity buffer. */
  pTopUpBuffer: number;
  buffer: number;
  /** Deepest cumulative shortfall per path, max(0, −min. cumulative liquidity). */
  maxShortfall: Summary;
  /** Per simulation year: P(DSCR < 1) among paths with debt service that have not exited yet. */
  pDscrBelow1: number[];
  pPropertyBeatsEtf: number;
  /** One-at-a-time sensitivity of the deterministic terminal-wealth advantage (property − ETF), see `tornadoAnalysis`. */
  tornado: TornadoItem[];
  /**
   * Spearman ρ of the per-path drivers vs. the terminal-wealth advantage (property − ETF). The advantage is used
   * instead of the property's terminal wealth because in the VOFI comparison all running cash flows are mirrored by
   * the ETF investor, so e.g. maintenance or vacancy only show up in the difference.
   */
  spearman: CorrelationRankItem[];
  /** Global path indices whose terminal-wealth advantage (property − ETF) is closest to its P10 / P50 / P90. */
  pathAtP10: number;
  pathAtP50: number;
  pathAtP90: number;
}

export interface TornadoOptions {
  /** Absolute shift of all interest rates (default 0.01). */
  interestShift?: number;
  /** Absolute shift of the market-rent growth (default 0.01). */
  rentGrowthShift?: number;
  /** Relative change of the exit price (default 0.10). */
  exitPriceChange?: number;
  /** Relative change of the purchase price (default 0.05). */
  purchasePriceChange?: number;
  /** Relative change of all maintenance costs (default 0.25). */
  maintenanceChange?: number;
}

function advantageOf(input: ScenarioInput): number {
  const s = simulateDeterministicDetailed(input).summary;
  return s.terminalWealthProperty - s.terminalWealthEtf;
}

function variant(input: ScenarioInput, mutate: (s: ScenarioInput) => void): number {
  const s = structuredClone(input);
  mutate(s);
  return advantageOf(s);
}

/**
 * One-at-a-time sensitivity of the deterministic base case: terminal-wealth advantage of the property over the ETF
 * (VOFI, property − ETF, EUR at the exit year):
 * - Zins: every tranche rate, the fixed follow-up rate and the model rate (initial and long-run mean) ± shift;
 * - Mietwachstum: real spread of the market rent ± shift (all years);
 * - Exit-Multiple: 'multiple' valuation × (1 ± c); 'growth' valuation: appreciation adjusted so that the price at the
 *   end of the holding period changes by ± c;
 * - Kaufpreis: purchase price × (1 ± c) (loan unchanged, so equity absorbs the difference; with 'growth' valuation
 *   the sale price scales as well);
 * - Instandhaltung: component renewal costs, own maintenance budget and WEG reserve contribution × (1 ± c).
 */
export function tornadoAnalysis(input: ScenarioInput, o: TornadoOptions = {}): TornadoItem[] {
  const di = o.interestShift ?? 0.01;
  const dg = o.rentGrowthShift ?? 0.01;
  const dx = o.exitPriceChange ?? 0.1;
  const dp = o.purchasePriceChange ?? 0.05;
  const dm = o.maintenanceChange ?? 0.25;
  const base = advantageOf(input);
  const both = (label: string, f: (s: ScenarioInput, sign: -1 | 1) => void) => ({
    label,
    low: variant(input, (s) => f(s, -1)),
    high: variant(input, (s) => f(s, 1)),
  });
  const hold =
    input.exit.holdingPeriod === 'optimal'
      ? input.simulation.horizonYears
      : input.exit.holdingPeriod;
  return tornado(base, [
    both(`Zins ±${di * 100} pp`, (s, k) => {
      for (const tr of s.financing.tranches)
        tr.interestRate = Math.max(0, tr.interestRate + k * di);
      if (s.financing.followUp.mode === 'fixed')
        s.financing.followUp.interestRate = Math.max(0, s.financing.followUp.interestRate + k * di);
      const ir = s.simulation.processes.interestRate;
      ir.initial += k * di;
      ir.longRunMean += k * di;
    }),
    both(`Mietwachstum ±${dg * 100} pp`, (s, k) => {
      s.simulation.processes.marketRent.realSpread += k * dg;
    }),
    both(`Exit-Multiple ±${Math.round(dx * 100)} %`, (s, k) => {
      const v = s.exit.valuation;
      if (v.mode === 'multiple') v.multiple *= 1 + k * dx;
      else v.annualAppreciation = (1 + v.annualAppreciation) * (1 + k * dx) ** (1 / hold) - 1;
    }),
    both(`Kaufpreis ±${Math.round(dp * 100)} %`, (s, k) => {
      s.purchase.price *= 1 + k * dp;
    }),
    both(`Instandhaltung ±${Math.round(dm * 100)} %`, (s, k) => {
      const f = 1 + k * dm;
      for (const c of s.property.components) c.renewalCostPerSqm *= f;
      s.operatingCosts.ownMaintenancePerSqmYear *= f;
      s.operatingCosts.maintenanceReserveContribution *= f;
    }),
  ]);
}

/**
 * Distribution summary of a Monte Carlo run. The headline metric is the distribution of terminal wealth (VOFI);
 * IRRs are supplementary: the mean of simulated IRRs is not the IRR of the mean cash flows (Jensen's inequality).
 */
export function summarizeMonteCarlo(
  r: MonteCarloResult,
  input: ScenarioInput,
  opts: { buffer?: number; tornado?: TornadoItem[] } = {},
): MonteCarloSummary {
  const { paths, years } = r;
  const buffer = Math.max(0, opts.buffer ?? 0);
  const advantage = new Float64Array(paths);
  const shortfall = new Float64Array(paths);
  let lo = Infinity;
  let hi = -Infinity;
  for (let p = 0; p < paths; p++) {
    const a = r.terminalWealthProperty[p]!;
    const b = r.terminalWealthEtf[p]!;
    advantage[p] = a - b;
    shortfall[p] = Math.max(0, -r.minCumulativeLiquidity[p]!);
    if (Number.isFinite(a)) {
      lo = Math.min(lo, a);
      hi = Math.max(hi, a);
    }
    if (Number.isFinite(b)) {
      lo = Math.min(lo, b);
      hi = Math.max(hi, b);
    }
  }
  const common = Number.isFinite(lo) ? { min: lo, max: hi, bins: 40 } : {};
  const at = (q: number) => {
    const i = pathAtQuantile(advantage, q);
    return i < 0 ? -1 : r.pathOffset + i;
  };
  return {
    paths,
    years,
    startYear: r.startYear,
    fan: {
      netWorth: fanChart(r.netWorth, paths, years),
      outstandingDebt: fanChart(r.outstandingDebt, paths, years),
      cumulativeLiquidity: fanChart(r.cumulativeLiquidity, paths, years),
    },
    terminal: {
      property: summary(r.terminalWealthProperty),
      etf: summary(r.terminalWealthEtf),
      advantage: summary(advantage),
    },
    irr: summary(r.irrAfterTax),
    histograms: {
      terminalProperty: histogram(r.terminalWealthProperty, common),
      terminalEtf: histogram(r.terminalWealthEtf, common),
      irr: histogram(r.irrAfterTax),
    },
    pTopUp: probability(r.minCumulativeLiquidity, (v) => v < 0),
    pTopUpBuffer: probability(r.minCumulativeLiquidity, (v) => v < -buffer),
    buffer,
    maxShortfall: summary(shortfall),
    pDscrBelow1: probPerYear(r.dscr, paths, years, (v) => v < 1),
    pPropertyBeatsEtf: probability(advantage, (v) => v > 0),
    tornado: opts.tornado ?? tornadoAnalysis(input),
    spearman: correlationRanking(r.inputs, advantage),
    pathAtP10: at(0.1),
    pathAtP50: at(0.5),
    pathAtP90: at(0.9),
  };
}
