import { describe, expect, it } from 'vitest';
import { MARKET_PROCESS_DEFAULTS } from '../src/config/defaults/market';
import {
  expectedMarketPath,
  interestRateTransition,
  shockCholesky,
  simulateMarketPaths,
} from '../src/market/paths';
import type { ScenarioInput } from '../src/schema/input';

type Sim = ScenarioInput['simulation'];
const D = MARKET_PROCESS_DEFAULTS.value;

function makeSim(over: { paths?: number; horizonYears?: number; seed?: number } = {}): Sim {
  return {
    horizonYears: over.horizonYears ?? 30,
    startYear: 2027,
    paths: over.paths ?? 1000,
    seed: over.seed ?? 12345,
    correlation: D.correlation.map((r) => [...r]),
    processes: {
      interestRate: { ...D.interestRate },
      inflation: { ...D.inflation },
      marketRent: { ...D.marketRent },
      priceMultiple: { ...D.priceMultiple },
    },
    idiosyncratic: {
      componentCostLogSd: 0.2,
      componentFailureWeibullShape: 3,
      specialLevyProbability: 0.02,
      specialLevyPerSqm: 50,
    },
  };
}

function stats(x: ArrayLike<number>): { mean: number; variance: number } {
  let s = 0;
  for (let i = 0; i < x.length; i++) s += x[i]!;
  const mean = s / x.length;
  let v = 0;
  for (let i = 0; i < x.length; i++) v += (x[i]! - mean) ** 2;
  return { mean, variance: v / (x.length - 1) };
}

function column(a: Float64Array, paths: number, years: number, t: number): Float64Array {
  const out = new Float64Array(paths);
  for (let p = 0; p < paths; p++) out[p] = a[p * years + t]!;
  return out;
}

/** Inverts the process recursions to recover the standardised correlated shocks z_k. */
function recoverShocks(sim: Sim, initialMultiple = sim.processes.priceMultiple.longRunMean) {
  const m = simulateMarketPaths(sim);
  const pr = sim.processes;
  const { phi, sd } = interestRateTransition(pr.interestRate);
  const pm = pr.priceMultiple;
  const beta = pm.rateSensitivity / pm.longRunMean;
  const n = m.paths * m.years;
  const z = [
    new Float64Array(n),
    new Float64Array(n),
    new Float64Array(n),
    new Float64Array(n),
  ] as const;
  for (let p = 0; p < m.paths; p++) {
    let r = pr.interestRate.initial;
    let pi = pr.inflation.initial;
    let u = 0;
    let lnm = Math.log(initialMultiple);
    for (let t = 0; t < m.years; t++) {
      const i = p * m.years + t;
      const rT = m.interestRate[i]!;
      const piT = m.inflation[i]!;
      const uT = m.marketRentGrowth[i]! - piT - pr.marketRent.realSpread;
      const lnmT = Math.log(m.priceMultiple[i]!);
      const th = pr.interestRate.longRunMean;
      z[0][i] = (rT - th - phi * (r - th)) / sd;
      z[1][i] =
        (piT -
          pr.inflation.longRunMean -
          pr.inflation.persistence * (pi - pr.inflation.longRunMean)) /
        pr.inflation.volatility;
      z[2][i] = (uT - pr.marketRent.persistence * u) / pr.marketRent.volatility;
      z[3][i] =
        (lnmT - lnm - pm.meanReversion * (Math.log(pm.longRunMean) - lnm) - beta * (rT - r)) /
        pm.volatility;
      r = rT;
      pi = piT;
      u = uT;
      lnm = lnmT;
    }
  }
  return { m, z };
}

function corr(a: Float64Array, b: Float64Array): number {
  const sa = stats(a);
  const sb = stats(b);
  let c = 0;
  for (let i = 0; i < a.length; i++) c += (a[i]! - sa.mean) * (b[i]! - sb.mean);
  return c / (a.length - 1) / Math.sqrt(sa.variance * sb.variance);
}

describe('simulateMarketPaths', () => {
  it('allocates path-major arrays and is deterministic for a seed', () => {
    const sim = makeSim({ paths: 50, horizonYears: 10 });
    const a = simulateMarketPaths(sim);
    const b = simulateMarketPaths(sim);
    expect(a.paths).toBe(50);
    expect(a.years).toBe(10);
    expect(a.interestRate.length).toBe(500);
    expect(a.regime).toBeInstanceOf(Uint8Array);
    expect(Array.from(a.priceMultiple)).toEqual(Array.from(b.priceMultiple));
    const c = simulateMarketPaths({ ...sim, seed: 1 });
    expect(c.priceMultiple[0]).not.toBe(a.priceMultiple[0]);
    expect(simulateMarketPaths(sim, { paths: 3, years: 4 }).interestRate.length).toBe(12);
  });

  it('builds CPI and rent indices as cumulative products', () => {
    const m = simulateMarketPaths(makeSim({ paths: 5, horizonYears: 8 }));
    for (let p = 0; p < 5; p++) {
      let cpi = 1;
      let rent = 1;
      for (let t = 0; t < 8; t++) {
        const i = p * 8 + t;
        cpi *= 1 + m.inflation[i]!;
        rent *= 1 + m.marketRentGrowth[i]!;
        expect(m.cpiIndex[i]).toBeCloseTo(cpi, 14);
        expect(m.rentIndex[i]).toBeCloseTo(rent, 14);
      }
    }
  });

  it('reproduces the input shock correlation', () => {
    const sim = makeSim({ paths: 25_000, horizonYears: 4 });
    sim.processes.interestRate.floor = -10;
    const { z } = recoverShocks(sim);
    for (let i = 0; i < 4; i++) {
      expect(Math.abs(stats(z[i]!).mean)).toBeLessThan(0.01);
      expect(Math.abs(stats(z[i]!).variance - 1)).toBeLessThan(0.02);
      for (let j = 0; j < i; j++) {
        expect(Math.abs(corr(z[i]!, z[j]!) - sim.correlation[i]![j]!)).toBeLessThan(0.015);
      }
    }
  });

  it('repairs a non-PD correlation matrix instead of failing', () => {
    const sim = makeSim({ paths: 10, horizonYears: 3 });
    sim.correlation = [
      [1, 0.9, 0.9, -0.9],
      [0.9, 1, 0.9, 0.9],
      [0.9, 0.9, 1, -0.9],
      [-0.9, 0.9, -0.9, 1],
    ];
    const m = simulateMarketPaths(sim);
    expect(m.priceMultiple.every(Number.isFinite)).toBe(true);
    expect(() => shockCholesky([[1]])).toThrow(/4×4/);
  });

  it('has the theoretical stationary mean and variance of the AR(1) inflation and Vasicek rate', () => {
    const sim = makeSim({ paths: 20_000, horizonYears: 40 });
    const ir = sim.processes.interestRate;
    ir.floor = -10;
    ir.initial = ir.longRunMean;
    const inf = sim.processes.inflation;
    inf.initial = inf.longRunMean;
    const m = simulateMarketPaths(sim);
    const piT = stats(column(m.inflation, m.paths, m.years, 39));
    expect(piT.mean).toBeCloseTo(inf.longRunMean, 3);
    const vPi = inf.volatility ** 2 / (1 - inf.persistence ** 2);
    expect(Math.abs(piT.variance / vPi - 1)).toBeLessThan(0.05);
    const rT = stats(column(m.interestRate, m.paths, m.years, 39));
    expect(rT.mean).toBeCloseTo(ir.longRunMean, 3);
    // Ornstein–Uhlenbeck stationary variance σ² / 2κ
    const vR = ir.volatility ** 2 / (2 * ir.meanReversion);
    expect(Math.abs(rT.variance / vR - 1)).toBeLessThan(0.05);
  });

  it('respects the interest-rate floor', () => {
    const sim = makeSim({ paths: 2000, horizonYears: 30 });
    Object.assign(sim.processes.interestRate, { floor: 0.01, initial: 0.012, volatility: 0.02 });
    const m = simulateMarketPaths(sim);
    let atFloor = 0;
    for (const r of m.interestRate) {
      expect(r).toBeGreaterThanOrEqual(0.01);
      if (r === 0.01) atFloor++;
    }
    expect(atFloor).toBeGreaterThan(0);
  });

  it('uses Common Random Numbers: a path does not depend on the number of paths', () => {
    const sim = makeSim({ horizonYears: 30 });
    const small = simulateMarketPaths(sim, { paths: 100 });
    const t0 = performance.now();
    const big = simulateMarketPaths(sim, { paths: 10_000 });
    const ms = performance.now() - t0;
    console.log(`market paths 10,000 × 30: ${ms.toFixed(1)} ms`);
    expect(ms).toBeLessThan(1000);
    const n = 100 * 30;
    for (const key of [
      'interestRate',
      'inflation',
      'marketRentGrowth',
      'priceMultiple',
      'rentIndex',
    ] as const) {
      expect(Array.from(big[key].subarray(0, n))).toEqual(Array.from(small[key]));
    }
  });

  it('rejects invalid dimensions and initial multiple', () => {
    const sim = makeSim();
    expect(() => simulateMarketPaths(sim, { paths: 0 })).toThrow(RangeError);
    expect(() => simulateMarketPaths(sim, { years: 1.5 })).toThrow(RangeError);
    expect(() => simulateMarketPaths(sim, { initialPriceMultiple: 0 })).toThrow(RangeError);
  });
});

describe('price multiple', () => {
  it('reacts to rate changes by rateSensitivity points per 1.0 at the long-run multiple', () => {
    const sim = makeSim({ horizonYears: 1 });
    Object.assign(sim.processes.interestRate, {
      model: 'ar1',
      initial: 0.035,
      longRunMean: 0.045,
      meanReversion: 1,
    });
    sim.processes.priceMultiple.rateSensitivity = -250;
    const m = expectedMarketPath(sim);
    // +1 pp → ln m changes by −250/25 · 0.01 = −0.1
    expect(m.priceMultiple[0]).toBeCloseTo(25 * Math.exp(-0.1), 12);
  });
});

describe('regime switching', () => {
  function regimeSim(): Sim {
    const sim = makeSim({ paths: 4000, horizonYears: 30 });
    sim.processes.regimeSwitching = {
      enabled: true,
      pNormalToCrisis: 0.3,
      pCrisisToNormal: 0.5,
      crisisVolatilityMultiplier: 2,
      crisisMultipleShock: -0.2,
    };
    return sim;
  }

  it('follows the Markov chain stationary distribution and scales volatility in crises', () => {
    const sim = regimeSim();
    sim.processes.interestRate.floor = -10;
    const m = simulateMarketPaths(sim);
    let crisis = 0;
    for (const r of m.regime) crisis += r;
    expect(Math.abs(crisis / m.regime.length - 0.3 / 0.8)).toBeLessThan(0.02);

    // inflation innovations conditional on regime
    const inf = sim.processes.inflation;
    const normal: number[] = [];
    const stress: number[] = [];
    for (let p = 0; p < m.paths; p++) {
      let prev = inf.initial;
      for (let t = 0; t < m.years; t++) {
        const i = p * m.years + t;
        const e = m.inflation[i]! - inf.longRunMean - inf.persistence * (prev - inf.longRunMean);
        (m.regime[i] === 1 ? stress : normal).push(e);
        prev = m.inflation[i]!;
      }
    }
    const ratio = Math.sqrt(stats(stress).variance / stats(normal).variance);
    expect(ratio).toBeCloseTo(2, 1);
  });

  it('applies the crisis multiple shock once on entering a crisis', () => {
    const sim = regimeSim();
    Object.assign(sim.processes.priceMultiple, {
      volatility: 0,
      meanReversion: 0,
      rateSensitivity: 0,
    });
    const m = simulateMarketPaths(sim, { paths: 200 });
    let entries = 0;
    for (let p = 0; p < m.paths; p++) {
      let prevRegime = 0;
      let prevM = 25;
      for (let t = 0; t < m.years; t++) {
        const i = p * m.years + t;
        const expected = m.regime[i] === 1 && prevRegime === 0 ? prevM * 0.8 : prevM;
        if (m.regime[i] === 1 && prevRegime === 0) entries++;
        expect(m.priceMultiple[i]).toBeCloseTo(expected, 10);
        prevRegime = m.regime[i]!;
        prevM = m.priceMultiple[i]!;
      }
    }
    expect(entries).toBeGreaterThan(100);
  });

  it('keeps market draws identical whether regime switching is on or off (separate stream)', () => {
    const on = regimeSim();
    on.processes.regimeSwitching!.pNormalToCrisis = 0;
    const off = makeSim({ paths: 20, horizonYears: 10 });
    const a = simulateMarketPaths(on, { paths: 20, years: 10 });
    const b = simulateMarketPaths(off);
    expect(Array.from(a.priceMultiple)).toEqual(Array.from(b.priceMultiple));
  });
});

describe('expectedMarketPath', () => {
  function analytic(sim: Sim, years: number, m0: number) {
    const pr = sim.processes;
    const { phi } = interestRateTransition(pr.interestRate);
    const th = pr.interestRate.longRunMean;
    const pm = pr.priceMultiple;
    const rows: { r: number; pi: number; g: number; m: number; cpi: number; rent: number }[] = [];
    let lnm = Math.log(m0);
    let rPrev = pr.interestRate.initial;
    let cpi = 1;
    let rent = 1;
    for (let t = 0; t < years; t++) {
      const r = Math.max(
        pr.interestRate.floor,
        th + phi ** (t + 1) * (pr.interestRate.initial - th),
      );
      const mu = pr.inflation.longRunMean;
      const pi = mu + pr.inflation.persistence ** (t + 1) * (pr.inflation.initial - mu);
      const g = pi + pr.marketRent.realSpread;
      lnm +=
        pm.meanReversion * (Math.log(pm.longRunMean) - lnm) +
        (pm.rateSensitivity / pm.longRunMean) * (r - rPrev);
      rPrev = r;
      cpi *= 1 + pi;
      rent *= 1 + g;
      rows.push({ r, pi, g, m: Math.exp(lnm), cpi, rent });
    }
    return rows;
  }

  it.each(['vasicek', 'ar1'] as const)(
    'matches the analytic mean-reversion recursion (%s)',
    (model) => {
      const sim = makeSim({ horizonYears: 25 });
      sim.processes.interestRate.model = model;
      sim.processes.interestRate.initial = 0.05;
      sim.processes.regimeSwitching = {
        enabled: true,
        pNormalToCrisis: 1,
        pCrisisToNormal: 0,
        crisisVolatilityMultiplier: 3,
        crisisMultipleShock: -0.3,
      };
      const m = expectedMarketPath(sim, { initialPriceMultiple: 22 });
      expect(m.paths).toBe(1);
      const rows = analytic(sim, 25, 22);
      rows.forEach((row, t) => {
        expect(m.interestRate[t]).toBeCloseTo(row.r, 14);
        expect(m.inflation[t]).toBeCloseTo(row.pi, 14);
        expect(m.marketRentGrowth[t]).toBeCloseTo(row.g, 14);
        expect(m.priceMultiple[t]).toBeCloseTo(row.m, 10);
        expect(m.cpiIndex[t]).toBeCloseTo(row.cpi, 12);
        expect(m.rentIndex[t]).toBeCloseTo(row.rent, 12);
        expect(m.regime[t]).toBe(0);
      });
    },
  );

  it('uses φ = e^{−κ} for Vasicek, 1 − κ for AR(1), and handles κ = 0', () => {
    const ir = { ...D.interestRate };
    expect(interestRateTransition({ ...ir, model: 'vasicek' }).phi).toBeCloseTo(
      Math.exp(-0.15),
      15,
    );
    expect(interestRateTransition({ ...ir, model: 'ar1' })).toEqual({ phi: 0.85, sd: 0.008 });
    expect(interestRateTransition({ ...ir, model: 'vasicek', meanReversion: 0 })).toEqual({
      phi: 1,
      sd: 0.008,
    });
  });
});
