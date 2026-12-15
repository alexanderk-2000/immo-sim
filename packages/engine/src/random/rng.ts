/**
 * Seeded pseudo-random numbers: sfc32 (Small Fast Counting, 128-bit state, passes PractRand/BigCrush)
 * implemented in 32-bit integer arithmetic so results are identical in every JS engine.
 */
export interface Rng {
  /** Uniform in [0, 1). */
  next(): number;
  /** Standard normal N(0, 1). */
  normal(): number;
}

/**
 * Stream allocation for Common Random Numbers. Every consumer of randomness draws from its own
 * (seed, path, stream) substream so that adding or reordering consumers never shifts other draws.
 * Idiosyncratic events (Phase 2) and later modules should use ids ≥ 2.
 */
export const RNG_STREAMS = { market: 0, regime: 1 } as const;

const TWO_POW_32 = 4294967296;
const INV_TWO_POW_32 = 1 / TWO_POW_32;
const WARMUP_ROUNDS = 16;

/** murmur3 fmix32 finaliser: a bijection on uint32 with full avalanche. */
function mix32(x: number): number {
  x ^= x >>> 16;
  x = Math.imul(x, 0x85ebca6b);
  x ^= x >>> 13;
  x = Math.imul(x, 0xc2b2ae35);
  x ^= x >>> 16;
  return x >>> 0;
}

class Sfc32 implements Rng {
  private a: number;
  private b: number;
  private c: number;
  private d: number;
  private spare = 0;
  private hasSpare = false;

  constructor(a: number, b: number, c: number, d: number) {
    this.a = a | 0;
    this.b = b | 0;
    this.c = c | 0;
    this.d = d | 0;
    for (let i = 0; i < WARMUP_ROUNDS; i++) this.nextUint32();
  }

  nextUint32(): number {
    const a = this.a;
    const b = this.b;
    const c = this.c;
    const d = this.d;
    const t = (((a + b) | 0) + d) | 0;
    this.d = (d + 1) | 0;
    this.a = b ^ (b >>> 9);
    this.b = (c + (c << 3)) | 0;
    this.c = (((c << 21) | (c >>> 11)) + t) | 0;
    return t >>> 0;
  }

  next(): number {
    return this.nextUint32() * INV_TWO_POW_32;
  }

  /** Marsaglia polar method; the second variate of each pair is cached. */
  normal(): number {
    if (this.hasSpare) {
      this.hasSpare = false;
      return this.spare;
    }
    let u: number;
    let v: number;
    let s: number;
    do {
      u = 2 * this.next() - 1;
      v = 2 * this.next() - 1;
      s = u * u + v * v;
    } while (s >= 1 || s === 0);
    const f = Math.sqrt((-2 * Math.log(s)) / s);
    this.spare = v * f;
    this.hasSpare = true;
    return u * f;
  }
}

function checkUint32(name: string, x: number): void {
  if (!Number.isInteger(x) || x < 0 || x >= TWO_POW_32 - 1) {
    throw new RangeError(`${name} must be an integer in [0, 2^32 − 2], got ${x}`);
  }
}

function seedWords(seed: number): [number, number] {
  if (!Number.isSafeInteger(seed) || seed < 0) {
    throw new RangeError(`seed must be a non-negative safe integer, got ${seed}`);
  }
  return [seed >>> 0, Math.floor(seed / TWO_POW_32) >>> 0];
}

/*
 * Each state word is a bijective hash of exactly one input, so distinct (seed, path, stream) tuples
 * always start from distinct states; the warm-up rounds then decorrelate neighbouring tuples.
 */
function seeded(seed: number, pathWord: number, streamWord: number): Sfc32 {
  const [lo, hi] = seedWords(seed);
  return new Sfc32(
    mix32(lo ^ 0x9e3779b9),
    mix32(hi ^ 0x7f4a7c15),
    mix32(pathWord ^ 0x632be5ab),
    mix32(streamWord ^ 0x2545f491),
  );
}

export function createRng(seed: number): Rng {
  return seeded(seed, 0, 0);
}

/** Common Random Numbers: independent, reproducible substream per (seed, path, stream). */
export function streamRng(seed: number, path: number, stream: number): Rng {
  checkUint32('path', path);
  checkUint32('stream', stream);
  // stream + 1 keeps the createRng domain (stream word 0) disjoint from every substream.
  return seeded(seed, path, stream + 1);
}

export function fillNormals(rng: Rng, out: Float64Array): Float64Array {
  for (let i = 0; i < out.length; i++) out[i] = rng.normal();
  return out;
}

export function bernoulli(rng: Rng, p: number): boolean {
  return rng.next() < p;
}

/** exp(N(mu, sigma²)); mean = exp(mu + sigma²/2). */
export function lognormal(rng: Rng, mu: number, sigma: number): number {
  return Math.exp(mu + sigma * rng.normal());
}

/** Inverse-CDF sampling; 1 − u ∈ (0, 1] keeps the logarithm finite. */
export function weibull(rng: Rng, shape: number, scale: number): number {
  if (!(shape > 0) || !(scale > 0)) throw new RangeError('weibull: shape and scale must be > 0');
  return scale * Math.pow(-Math.log(1 - rng.next()), 1 / shape);
}
