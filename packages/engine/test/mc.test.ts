import { describe, expect, it } from 'vitest';
import { berlinEtw2Zi } from '../src/fixtures/berlin-etw-2zi';
import { marketYearsFromPaths } from '../src/engine/path';
import { expectedMarketPath } from '../src/market/paths';
import {
  drawPathEvents,
  lognormalReturnParams,
  MC_DRIVERS,
  mergeMonteCarlo,
  runMonteCarlo,
  summarizeMonteCarlo,
  tornadoAnalysis,
  type MonteCarloResult,
} from '../src/mc';
import { parseScenario, type ScenarioInput, type ScenarioInputRaw } from '../src/schema/input';
import { simulateDeterministicDetailed } from '../src/simulate';

function scenario(mutate: (s: ScenarioInputRaw) => void = () => {}): ScenarioInput {
  const s = structuredClone(berlinEtw2Zi);
  mutate(s);
  return parseScenario(s);
}
const base = scenario();

function mfh(r: ScenarioInputRaw): void {
  r.property.kind = 'MFH';
  r.property.livingArea = 130;
  const u = r.property.units[0]!;
  r.property.units = [
    { ...structuredClone(u), id: 'a', label: 'EG', livingArea: 60 },
    { ...structuredClone(u), id: 'b', label: 'OG', livingArea: 70 },
  ];
}

const SERIES = [
  'netWorth',
  'outstandingDebt',
  'cumulativeLiquidity',
  'cashFlowAfterTax',
  'dscr',
  'marketValue',
] as const;
const PER_PATH = [
  'terminalWealthProperty',
  'terminalWealthEtf',
  'irrAfterTax',
  'minCumulativeLiquidity',
] as const;

/** Path `p` (local index) of a result as plain arrays (NaN-safe comparison via toEqual). */
function pathOf(r: MonteCarloResult, p: number) {
  const o: Record<string, number[]> = {};
  for (const k of SERIES) o[k] = Array.from(r[k].subarray(p * r.years, (p + 1) * r.years));
  for (const k of PER_PATH) o[k] = [r[k][p]!];
  o.exitYear = [r.exitYear[p]!];
  for (const k of MC_DRIVERS) o[k] = [r.inputs[k][p]!];
  return o;
}

describe('drawPathEvents', () => {
  const market = marketYearsFromPaths(expectedMarketPath(base.simulation), 0, 2027);

  it('is deterministic per (seed, path) and differs between paths', () => {
    expect(drawPathEvents(base, 1, 3, market)).toEqual(drawPathEvents(base, 1, 3, market));
    expect(drawPathEvents(base, 1, 3, market).etfReturns).not.toEqual(
      drawPathEvents(base, 1, 4, market).etfReturns,
    );
  });

  it('matches the specified marginal distributions', () => {
    const n = 3000;
    let turnovers = 0;
    let vac = 0;
    let vacN = 0;
    let loss = 0;
    let levies = 0;
    let ret = 0;
    let ret2 = 0;
    let early = 0;
    let costLog = 0;
    for (let p = 0; p < n; p++) {
      const e = drawPathEvents(base, 7, p, market);
      for (const y of e.leaseEvents['we-1']!) {
        if (y.turnover) turnovers++;
        vac += y.vacancyMonths;
        vacN++;
        loss += y.rentLossRate;
        expect(y.vacancyMonths).toBeLessThanOrEqual(24);
      }
      levies += e.specialLevies.length;
      for (const r of e.etfReturns) {
        ret += r;
        ret2 += r * r;
      }
      if (e.renewalYearOverrides.roof! < 2027 + 15) early++;
      expect(e.renewalYearOverrides.roof).toBeLessThanOrEqual(2027 + 15);
      costLog += Math.log(e.componentCostFactors.roof!);
    }
    const years = n * 30;
    expect(turnovers / years).toBeCloseTo(0.08, 2);
    expect(vac / vacN).toBeCloseTo(2, 1);
    expect(loss / vacN).toBeCloseTo(0.02, 3);
    expect(levies / years).toBeCloseTo(0.02, 2);
    const mean = ret / years;
    const sd = Math.sqrt(ret2 / years - mean * mean);
    expect(mean).toBeCloseTo(0.07, 2);
    expect(sd).toBeCloseTo(0.16, 2);
    // Weibull(3, 15): P(T < 15) = 1 − e^{−1} ≈ 63 % → most first renewals come earlier than planned.
    expect(early / n).toBeGreaterThan(0.55);
    expect(early / n).toBeLessThan(0.7);
    expect(costLog / n).toBeCloseTo(0, 1);
  });

  it('levies scale with living area and CPI, only for ETW and owned years', () => {
    const s = scenario((r) => {
      r.simulation.idiosyncratic = {
        componentCostLogSd: 0,
        componentFailureWeibullShape: 3,
        specialLevyProbability: 1,
        specialLevyPerSqm: 10,
      };
      r.purchase.handoverDate = '2028-03-01';
      r.property.components[0]!.remainingLifeYears = 0;
    });
    const e = drawPathEvents(s, 1, 0, market);
    expect(e.specialLevies[0]).toEqual({
      calendarYear: 2028,
      amount: 10 * 62 * market[0]!.cpiIndex,
    });
    expect(e.specialLevies).toHaveLength(29);
    expect(e.componentCostFactors.roof).toBe(1);
    expect(e.renewalYearOverrides.roof).toBe(2027);
    expect(drawPathEvents(scenario(mfh), 1, 0, market).specialLevies).toEqual([]);
  });

  it('lognormal return parameters reproduce mean and volatility', () => {
    const { m, s } = lognormalReturnParams(0.06, 0.2);
    expect(Math.exp(m + (s * s) / 2) - 1).toBeCloseTo(0.06, 12);
    const v = (Math.exp(s * s) - 1) * Math.exp(2 * m + s * s);
    expect(Math.sqrt(v)).toBeCloseTo(0.2, 12);
    expect(lognormalReturnParams(0.05, 0)).toEqual({ m: Math.log(1.05), s: 0 });
  });
});

describe('runMonteCarlo: determinism and Common Random Numbers', () => {
  const full = runMonteCarlo(base, { paths: 12, seed: 5 });

  it('same seed → identical results; another seed differs', () => {
    expect(runMonteCarlo(base, { paths: 12, seed: 5 })).toEqual(full);
    expect(runMonteCarlo(base, { paths: 12, seed: 6 }).terminalWealthEtf).not.toEqual(
      full.terminalWealthEtf,
    );
  });

  it('path p is independent of the total number of paths', () => {
    const small = runMonteCarlo(base, { paths: 5, seed: 5 });
    for (let p = 0; p < 5; p++) expect(pathOf(small, p)).toEqual(pathOf(full, p));
  });

  it('sharded runs merged equal the full run', () => {
    const parts = [
      runMonteCarlo(base, { paths: 12, seed: 5, pathRange: [7, 12] }),
      runMonteCarlo(base, { paths: 12, seed: 5, pathRange: [0, 3] }),
      runMonteCarlo(base, { paths: 12, seed: 5, pathRange: [3, 7] }),
    ];
    expect(parts[0]!.pathOffset).toBe(7);
    const merged = mergeMonteCarlo(parts);
    expect(merged).toEqual(full);
    expect(pathOf(parts[0]!, 1)).toEqual(pathOf(full, 8));
  });

  it('decisions returning undefined change nothing; decisions on one path leave the others untouched', () => {
    expect(runMonteCarlo(base, { paths: 12, seed: 5, decisions: () => undefined })).toEqual(full);
    const withSale = runMonteCarlo(base, {
      paths: 12,
      seed: 5,
      decisions: (p) => (p === 4 ? { sellAtEndOfYear: (cy) => cy === 2031 } : undefined),
    });
    for (let p = 0; p < 12; p++) {
      if (p === 4) continue;
      expect(pathOf(withSale, p)).toEqual(pathOf(full, p));
    }
    expect(withSale.exitYear[4]).toBe(5);
    expect(withSale.netWorth[4 * 30 + 5]).toBeNaN();
    expect(withSale.netWorth[4 * 30 + 4]).not.toBeNaN();
  });

  it('defaults to simulation.paths / seed, keeps YearStates on request and can compute all exit IRRs', () => {
    const s = scenario((r) => {
      r.simulation.paths = 3;
      r.simulation.seed = 5;
    });
    const r = runMonteCarlo(s, { keepYearStates: true, exitMatrixIrr: true });
    expect(r.paths).toBe(3);
    expect(r.yearStates).toHaveLength(3);
    expect(r.yearStates![1]).toHaveLength(15);
    // exitMatrixIrr uses the grid-scan IRR, the default the fast Newton IRR: equal up to solver tolerance.
    const { irrAfterTax: a, ...restA } = pathOf(r, 1);
    const { irrAfterTax: b, ...restB } = pathOf(full, 1);
    expect(restA).toEqual(restB);
    expect(a![0]).toBeCloseTo(b![0]!, 12);
    const merged = mergeMonteCarlo([
      runMonteCarlo(s, { keepYearStates: true, pathRange: [0, 1] }),
      runMonteCarlo(s, { keepYearStates: true, pathRange: [1, 3] }),
    ]);
    expect(merged.yearStates).toEqual(r.yearStates);
  });

  it('reports progress', () => {
    const calls: [number, number][] = [];
    runMonteCarlo(base, {
      paths: 7,
      pathRange: [2, 7],
      progressEvery: 2,
      onProgress: (d, t) => calls.push([d, t]),
    });
    expect(calls).toEqual([
      [2, 5],
      [4, 5],
      [5, 5],
    ]);
  });

  it('validates options and shards', () => {
    expect(() => runMonteCarlo(base, { paths: 0 })).toThrow(RangeError);
    expect(() => runMonteCarlo(base, { paths: 5, pathRange: [3, 3] })).toThrow(RangeError);
    expect(() => runMonteCarlo(base, { paths: 5, pathRange: [0, 6] })).toThrow(RangeError);
    expect(() => mergeMonteCarlo([])).toThrow(RangeError);
    const a = runMonteCarlo(base, { paths: 6, pathRange: [0, 2] });
    const c = runMonteCarlo(base, { paths: 6, pathRange: [3, 6] });
    expect(() => mergeMonteCarlo([a, c])).toThrow(/contiguous/);
    const other = runMonteCarlo(
      scenario((r) => (r.simulation.horizonYears = 20)),
      { paths: 6, pathRange: [2, 6] },
    );
    expect(() => mergeMonteCarlo([a, other])).toThrow(/dimensions/);
  });

  it('works for MFH, the optimal holding period, model follow-up rates and regime switching', () => {
    const s = scenario((r) => {
      mfh(r);
      r.exit.holdingPeriod = 'optimal';
      r.exit.valuation = { mode: 'multiple', multiple: 25 };
      r.financing.followUp = { mode: 'model', bankMargin: 0.01 };
      r.simulation.processes.regimeSwitching = {
        enabled: true,
        pNormalToCrisis: 0.1,
        pCrisisToNormal: 0.4,
        crisisVolatilityMultiplier: 2,
        crisisMultipleShock: -0.15,
      };
    });
    const r = runMonteCarlo(s, { paths: 20 });
    expect(new Set(r.exitYear).size).toBeGreaterThan(1);
    expect(r.inputs.interestAtRefix.every((x) => x > -1 && x < 1)).toBe(true);
    const sm = summarizeMonteCarlo(r, s);
    expect(sm.terminal.property.sd).toBeGreaterThan(0);
  });
});

describe('summarizeMonteCarlo', () => {
  const r = runMonteCarlo(base, { paths: 400 });
  const sm = summarizeMonteCarlo(r, base, { buffer: 20_000 });

  it('probabilities are in [0, 1] and consistent', () => {
    const ps = [sm.pTopUp, sm.pTopUpBuffer, sm.pPropertyBeatsEtf, ...sm.pDscrBelow1.slice(0, 15)];
    for (const p of ps) {
      expect(p).toBeGreaterThanOrEqual(0);
      expect(p).toBeLessThanOrEqual(1);
    }
    expect(sm.pTopUpBuffer).toBeLessThanOrEqual(sm.pTopUp);
    expect(sm.buffer).toBe(20_000);
    expect(sm.pDscrBelow1).toHaveLength(30);
    expect(sm.pDscrBelow1[20]).toBeNaN(); // all paths sold after year 15
    expect(summarizeMonteCarlo(r, base, { buffer: 1e9, tornado: [] }).pTopUpBuffer).toBe(0);
  });

  it('fan charts, histograms and the advantage summary are consistent with the raw data', () => {
    expect(sm.fan.netWorth.series).toHaveLength(5);
    expect(sm.fan.cumulativeLiquidity.series[2]![0]).toBeLessThanOrEqual(
      sm.fan.cumulativeLiquidity.series[3]![0]!,
    );
    const sum = (a: number[]) => a.reduce((x, y) => x + y, 0);
    expect(sum(sm.histograms.terminalProperty.counts)).toBe(400);
    expect(sum(sm.histograms.terminalEtf.counts)).toBe(400);
    expect(sm.histograms.terminalEtf.edges).toEqual(sm.histograms.terminalProperty.edges);
    expect(sm.terminal.advantage.mean).toBeCloseTo(
      sm.terminal.property.mean - sm.terminal.etf.mean,
      6,
    );
    expect(sm.maxShortfall.min).toBeGreaterThanOrEqual(0);
    expect(sm.irr.n).toBeGreaterThan(0);
  });

  it('copes with paths without finite terminal values', () => {
    const tiny = runMonteCarlo(base, { paths: 2 });
    tiny.terminalWealthProperty.fill(Number.NaN);
    tiny.terminalWealthEtf.fill(Number.NaN);
    const x = summarizeMonteCarlo(tiny, base, { tornado: [] });
    expect(x.pathAtP50).toBe(-1);
    expect(x.terminal.property.nanCount).toBe(2);
    expect(x.pPropertyBeatsEtf).toBeNaN();
  });

  it('ranks drivers and finds quantile paths', () => {
    expect(sm.spearman.map((x) => x.name).sort()).toEqual([...MC_DRIVERS].sort());
    // ETF return and the exit price multiple drive the VOFI difference.
    expect(sm.spearman[0]!.name).toBe('etfReturn');
    expect(sm.spearman[0]!.rho).toBeLessThan(-0.5);
    const multiple = sm.spearman.find((x) => x.name === 'terminalMultiple')!;
    expect(multiple.rho).toBeGreaterThan(0.3);
    const adv = (i: number) => r.terminalWealthProperty[i]! - r.terminalWealthEtf[i]!;
    expect(adv(sm.pathAtP10)).toBeLessThan(adv(sm.pathAtP50));
    expect(adv(sm.pathAtP50)).toBeLessThan(adv(sm.pathAtP90));
    const shard = runMonteCarlo(base, { paths: 400, pathRange: [100, 140] });
    const s2 = summarizeMonteCarlo(shard, base, { tornado: [] });
    expect(s2.pathAtP50).toBeGreaterThanOrEqual(100);
    expect(s2.pathAtP50).toBeLessThan(140);
  });

  it("'growth' valuation carries market risk through the price multiple", () => {
    expect(sm.terminal.property.p90 - sm.terminal.property.p10).toBeGreaterThan(50_000);
    // P50 stays close to the deterministic value (ratio M_t / E[M_t] has median ≈ 1).
    const det = simulateDeterministicDetailed(base).summary.terminalWealthProperty;
    expect(Math.abs(sm.terminal.property.p50 / det - 1)).toBeLessThan(0.05);
  });

  it('P50 is close to the deterministic base case for low-volatility settings', () => {
    const s = scenario((x) => {
      const pr = x.simulation.processes;
      pr.interestRate.volatility = 0;
      pr.inflation.volatility = 0;
      pr.inflation.initial = pr.inflation.longRunMean;
      pr.marketRent.volatility = 0;
      pr.priceMultiple.volatility = 0;
      x.benchmark.volatility = 0.001;
      x.simulation.idiosyncratic = {
        componentCostLogSd: 0.01,
        componentFailureWeibullShape: 50,
        specialLevyProbability: 0,
        specialLevyPerSqm: 0,
      };
      x.property.units[0]!.lease.turnoverProbability = 0;
    });
    const det = simulateDeterministicDetailed(s).summary;
    const mc = summarizeMonteCarlo(runMonteCarlo(s, { paths: 200 }), s, { tornado: [] });
    expect(mc.terminal.property.p50).toBeCloseTo(det.terminalWealthProperty, -2);
    expect(Math.abs(mc.terminal.etf.p50 / det.terminalWealthEtf - 1)).toBeLessThan(0.02);
    expect(Math.abs(mc.irr.p50 - det.irrAfterTax!)).toBeLessThan(0.002);
  });
});

describe('tornadoAnalysis', () => {
  it('varies the five drivers around the deterministic advantage', () => {
    const t = tornadoAnalysis(base);
    const det = simulateDeterministicDetailed(base).summary;
    const adv = det.terminalWealthProperty - det.terminalWealthEtf;
    expect(t).toHaveLength(5);
    for (const x of t) expect(x.low - x.deltaLow).toBeCloseTo(adv, 6);
    const byLabel = Object.fromEntries(t.map((x) => [x.label.split(' ')[0], x]));
    expect(byLabel['Zins']!.high).toBeLessThan(byLabel['Zins']!.low);
    expect(byLabel['Mietwachstum']!.high).toBeGreaterThan(byLabel['Mietwachstum']!.low);
    expect(byLabel['Exit-Multiple']!.high).toBeGreaterThan(byLabel['Exit-Multiple']!.low);
    expect(byLabel['Instandhaltung']!.high).toBeLessThan(byLabel['Instandhaltung']!.low);
    // Swings sorted descending.
    for (let i = 1; i < t.length; i++) expect(t[i]!.swing).toBeLessThanOrEqual(t[i - 1]!.swing);
  });

  it('supports the multiple valuation, model follow-up rates and custom shifts', () => {
    const s = scenario((r) => {
      r.exit.valuation = { mode: 'multiple', multiple: 25 };
      r.financing.followUp = { mode: 'model', bankMargin: 0.01 };
      r.exit.holdingPeriod = 'optimal';
    });
    const t = tornadoAnalysis(s, {
      interestShift: 0.02,
      rentGrowthShift: 0.005,
      exitPriceChange: 0.2,
      purchasePriceChange: 0.1,
      maintenanceChange: 0.5,
    });
    expect(t.map((x) => x.label)).toContain('Zins ±2 pp');
    expect(t.map((x) => x.label)).toContain('Exit-Multiple ±20 %');
    expect(t.every((x) => Number.isFinite(x.swing))).toBe(true);
  });
});

describe('performance', () => {
  it('2,000 paths × 30 years in < 2 s (single thread)', () => {
    runMonteCarlo(base, { paths: 200 }); // warm-up (JIT)
    const t0 = performance.now();
    const r = runMonteCarlo(base, { paths: 2000 });
    const ms = performance.now() - t0;
    expect(r.paths).toBe(2000);
    expect(ms).toBeLessThan(2000);
  });
});
