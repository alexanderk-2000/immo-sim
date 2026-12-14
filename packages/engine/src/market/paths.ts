import { MARKET_FACTORS } from '../config/defaults/market';
import { cholesky, isPositiveDefinite, nearestCorrelation } from '../math/cholesky';
import { RNG_STREAMS, streamRng } from '../random/rng';
import type { ScenarioInput } from '../schema/input';

type SimulationInput = ScenarioInput['simulation'];

/** Path-major layout: value of simulation year t+1 on path p is at index p * years + t. */
export interface MarketPaths {
  paths: number;
  years: number;
  /** Market interest rate (decimal). */
  interestRate: Float64Array;
  /** CPI inflation of the year (decimal). */
  inflation: Float64Array;
  /** Nominal growth of the market rent during the year (decimal). */
  marketRentGrowth: Float64Array;
  /** Price-to-annual-rent multiple at year end. */
  priceMultiple: Float64Array;
  /** Π(1 + inflation) up to and including the year; 1.0 before year 1. */
  cpiIndex: Float64Array;
  /** Π(1 + marketRentGrowth) up to and including the year; 1.0 before year 1. */
  rentIndex: Float64Array;
  /** 0 = normal, 1 = crisis. */
  regime: Uint8Array;
}

export interface MarketPathOptions {
  /** Defaults to sim.paths. */
  paths?: number;
  /** Defaults to sim.horizonYears. */
  years?: number;
  /** Multiple before year 1; defaults to priceMultiple.longRunMean. */
  initialPriceMultiple?: number;
}

/** Cholesky factor of the shock correlation; non-PD inputs are repaired to the nearest correlation matrix. */
export function shockCholesky(correlation: number[][]): Float64Array {
  const n = MARKET_FACTORS.length;
  if (correlation.length !== n || correlation.some((r) => r.length !== n)) {
    throw new Error(`correlation must be ${n}×${n}`);
  }
  const c = isPositiveDefinite(correlation) ? correlation : nearestCorrelation(correlation);
  const l = cholesky(c);
  const flat = new Float64Array(n * n);
  for (let i = 0; i < n; i++) for (let j = 0; j <= i; j++) flat[i * n + j] = l[i]![j]!;
  return flat;
}

/**
 * Annual transition of the interest rate: r_t = θ + φ(r_{t−1} − θ) + s·ε.
 * 'vasicek': κ and σ are continuous-time parameters, exact discretisation over Δt = 1 year
 *   (φ = e^{−κ}, s = σ·√((1 − e^{−2κ}) / 2κ)).
 * 'ar1': κ and σ are annual parameters (φ = 1 − κ, s = σ), i.e. the Euler-discretised Vasicek.
 */
export function interestRateTransition(p: SimulationInput['processes']['interestRate']): {
  phi: number;
  sd: number;
} {
  if (p.model === 'ar1') return { phi: 1 - p.meanReversion, sd: p.volatility };
  const k = p.meanReversion;
  const phi = Math.exp(-k);
  const sd = k > 1e-12 ? p.volatility * Math.sqrt((1 - Math.exp(-2 * k)) / (2 * k)) : p.volatility;
  return { phi, sd };
}

function allocate(paths: number, years: number): MarketPaths {
  const n = paths * years;
  return {
    paths,
    years,
    interestRate: new Float64Array(n),
    inflation: new Float64Array(n),
    marketRentGrowth: new Float64Array(n),
    priceMultiple: new Float64Array(n),
    cpiIndex: new Float64Array(n),
    rentIndex: new Float64Array(n),
    regime: new Uint8Array(n),
  };
}

function run(
  sim: SimulationInput,
  out: MarketPaths,
  opts: MarketPathOptions,
  stochastic: boolean,
): MarketPaths {
  const { paths, years } = out;
  const pr = sim.processes;
  const ir = pr.interestRate;
  const { phi: phiR, sd: sdR } = interestRateTransition(ir);
  const thetaR = ir.longRunMean;
  const floorR = ir.floor ?? 0;
  const mu = pr.inflation.longRunMean;
  const phiPi = pr.inflation.persistence;
  const sdPi = pr.inflation.volatility;
  const spread = pr.marketRent.realSpread;
  const rhoU = pr.marketRent.persistence;
  const sdU = pr.marketRent.volatility;
  const pm = pr.priceMultiple;
  const lnM = Math.log(pm.longRunMean);
  const kM = pm.meanReversion;
  const sdM = pm.volatility;
  // rateSensitivity = change in multiple points per 1.0 rate change, measured at the long-run multiple;
  // applied in log space so the multiple stays positive and the effect is proportional elsewhere.
  const betaM = pm.rateSensitivity / pm.longRunMean;
  const lnM0 = Math.log(opts.initialPriceMultiple ?? pm.longRunMean);
  if (!Number.isFinite(lnM0)) throw new RangeError('initialPriceMultiple must be > 0');

  const rs = pr.regimeSwitching;
  const regimeOn = stochastic && rs !== undefined && rs.enabled;
  const pNC = rs?.pNormalToCrisis ?? 0;
  const pCN = rs?.pCrisisToNormal ?? 0;
  const crisisVol = rs?.crisisVolatilityMultiplier ?? 1;
  const lnCrisisShock = Math.log(Math.max(1e-9, 1 + (rs?.crisisMultipleShock ?? 0)));

  const L = stochastic ? shockCholesky(sim.correlation) : new Float64Array(16);
  const l00 = L[0]!,
    l10 = L[4]!,
    l11 = L[5]!,
    l20 = L[8]!,
    l21 = L[9]!,
    l22 = L[10]!;
  const l30 = L[12]!,
    l31 = L[13]!,
    l32 = L[14]!,
    l33 = L[15]!;

  const { interestRate, inflation, marketRentGrowth, priceMultiple, cpiIndex, rentIndex, regime } =
    out;
  for (let p = 0; p < paths; p++) {
    const rng = stochastic ? streamRng(sim.seed, p, RNG_STREAMS.market) : null;
    const regimeRng = regimeOn ? streamRng(sim.seed, p, RNG_STREAMS.regime) : null;
    let r = Math.max(floorR, ir.initial);
    let pi = pr.inflation.initial;
    let u = 0;
    let lnm = lnM0;
    let cpi = 1;
    let rentIdx = 1;
    let crisis = 0;
    const base = p * years;
    for (let t = 0; t < years; t++) {
      let z0 = 0,
        z1 = 0,
        z2 = 0,
        z3 = 0;
      if (rng !== null) {
        const e0 = rng.normal(),
          e1 = rng.normal(),
          e2 = rng.normal(),
          e3 = rng.normal();
        z0 = l00 * e0;
        z1 = l10 * e0 + l11 * e1;
        z2 = l20 * e0 + l21 * e1 + l22 * e2;
        z3 = l30 * e0 + l31 * e1 + l32 * e2 + l33 * e3;
      }
      let volMult = 1;
      let lnJump = 0;
      if (regimeRng !== null) {
        const draw = regimeRng.next();
        // Two-state Markov chain; the multiple re-rates once when a crisis begins.
        if (crisis === 0) {
          if (draw < pNC) {
            crisis = 1;
            lnJump = lnCrisisShock;
          }
        } else if (draw < pCN) {
          crisis = 0;
        }
        if (crisis === 1) volMult = crisisVol;
      }

      const rPrev = r;
      r = thetaR + phiR * (r - thetaR) + sdR * volMult * z0;
      if (r < floorR) r = floorR;
      pi = mu + phiPi * (pi - mu) + sdPi * volMult * z1;
      u = rhoU * u + sdU * volMult * z2;
      const g = pi + spread + u;
      lnm = lnm + kM * (lnM - lnm) + betaM * (r - rPrev) + sdM * volMult * z3 + lnJump;
      cpi *= 1 + pi;
      rentIdx *= 1 + g;

      const i = base + t;
      interestRate[i] = r;
      inflation[i] = pi;
      marketRentGrowth[i] = g;
      priceMultiple[i] = Math.exp(lnm);
      cpiIndex[i] = cpi;
      rentIndex[i] = rentIdx;
      regime[i] = crisis;
    }
  }
  return out;
}

function dims(
  sim: SimulationInput,
  opts: MarketPathOptions,
  paths: number,
): { paths: number; years: number } {
  const years = opts.years ?? sim.horizonYears;
  if (!Number.isInteger(paths) || paths < 1)
    throw new RangeError('paths must be a positive integer');
  if (!Number.isInteger(years) || years < 1)
    throw new RangeError('years must be a positive integer');
  return { paths, years };
}

/**
 * Correlated annual market paths. Path p uses only the substreams (seed, p, market) and
 * (seed, p, regime), so it is identical regardless of the total number of paths (Common Random Numbers).
 */
export function simulateMarketPaths(
  sim: SimulationInput,
  opts: MarketPathOptions = {},
): MarketPaths {
  const d = dims(sim, opts, opts.paths ?? sim.paths);
  return run(sim, allocate(d.paths, d.years), opts, true);
}

/** Deterministic base case: one path with all shocks set to zero and no crisis regime. */
export function expectedMarketPath(
  sim: SimulationInput,
  opts: Omit<MarketPathOptions, 'paths'> = {},
): MarketPaths {
  const d = dims(sim, opts, 1);
  return run(sim, allocate(d.paths, d.years), opts, false);
}
