import { describe, expect, it } from 'vitest';
import {
  RNG_STREAMS,
  bernoulli,
  createRng,
  fillNormals,
  lognormal,
  streamRng,
  weibull,
} from '../src/random/rng';

const N = 100_000;

function draws(rng: { next(): number }, n: number): Float64Array {
  const out = new Float64Array(n);
  for (let i = 0; i < n; i++) out[i] = rng.next();
  return out;
}

function meanVar(x: ArrayLike<number>): { mean: number; variance: number } {
  let s = 0;
  for (let i = 0; i < x.length; i++) s += x[i]!;
  const mean = s / x.length;
  let v = 0;
  for (let i = 0; i < x.length; i++) v += (x[i]! - mean) ** 2;
  return { mean, variance: v / (x.length - 1) };
}

function corr(a: ArrayLike<number>, b: ArrayLike<number>): number {
  const ma = meanVar(a);
  const mb = meanVar(b);
  let c = 0;
  for (let i = 0; i < a.length; i++) c += (a[i]! - ma.mean) * (b[i]! - mb.mean);
  return c / (a.length - 1) / Math.sqrt(ma.variance * mb.variance);
}

describe('rng', () => {
  it('is reproducible for the same seed and differs between seeds', () => {
    expect(Array.from(draws(createRng(42), 50))).toEqual(Array.from(draws(createRng(42), 50)));
    expect(draws(createRng(42), 5)[0]).not.toBe(draws(createRng(43), 5)[0]);
    expect(Array.from(draws(streamRng(7, 3, 0), 20))).toEqual(
      Array.from(draws(streamRng(7, 3, 0), 20)),
    );
  });

  it('handles seeds above 2^32 and distinguishes the high word', () => {
    const a = draws(createRng(2 ** 40 + 5), 3);
    const b = draws(createRng(5), 3);
    expect(a[0]).not.toBe(b[0]);
  });

  it('rejects invalid seeds, paths and streams', () => {
    expect(() => createRng(-1)).toThrow(RangeError);
    expect(() => createRng(1.5)).toThrow(RangeError);
    expect(() => streamRng(1, -1, 0)).toThrow(RangeError);
    expect(() => streamRng(1, 0, 2 ** 32)).toThrow(RangeError);
  });

  it('produces uniforms in [0,1) with mean 1/2 and variance 1/12', () => {
    const x = draws(createRng(1), N);
    expect(Math.min(...x)).toBeGreaterThanOrEqual(0);
    expect(Math.max(...x)).toBeLessThan(1);
    const { mean, variance } = meanVar(x);
    expect(Math.abs(mean - 0.5)).toBeLessThan(0.005);
    expect(Math.abs(variance - 1 / 12)).toBeLessThan(0.002);
  });

  it('produces standard normals', () => {
    const x = fillNormals(createRng(2), new Float64Array(N));
    const { mean, variance } = meanVar(x);
    expect(Math.abs(mean)).toBeLessThan(0.015);
    expect(Math.abs(variance - 1)).toBeLessThan(0.02);
    let tail = 0;
    for (const v of x) if (Math.abs(v) > 1.96) tail++;
    expect(Math.abs(tail / N - 0.05)).toBeLessThan(0.004);
  });

  it('gives uncorrelated substreams for neighbouring paths, streams and createRng', () => {
    const n = 20_000;
    const pairs: [ReturnType<typeof streamRng>, ReturnType<typeof streamRng>][] = [
      [streamRng(1, 0, RNG_STREAMS.market), streamRng(1, 1, RNG_STREAMS.market)],
      [streamRng(1, 0, RNG_STREAMS.market), streamRng(1, 0, RNG_STREAMS.regime)],
      [streamRng(1, 0, 0), streamRng(2, 0, 0)],
      [createRng(1), streamRng(1, 0, 0)],
    ];
    for (const [a, b] of pairs) {
      expect(Math.abs(corr(draws(a, n), draws(b, n)))).toBeLessThan(0.03);
    }
    // lagged correlation within a stream
    const x = draws(streamRng(9, 0, 0), n + 1);
    expect(Math.abs(corr(x.subarray(0, n), x.subarray(1)))).toBeLessThan(0.03);
  });

  it('samples bernoulli, lognormal and weibull with the right moments', () => {
    const rng = createRng(3);
    let hits = 0;
    for (let i = 0; i < N; i++) if (bernoulli(rng, 0.2)) hits++;
    expect(Math.abs(hits / N - 0.2)).toBeLessThan(0.005);

    const ln = new Float64Array(N);
    for (let i = 0; i < N; i++) ln[i] = lognormal(rng, 0.1, 0.2);
    expect(Math.abs(meanVar(ln).mean - Math.exp(0.1 + 0.02))).toBeLessThan(0.005);

    const wb = new Float64Array(N);
    for (let i = 0; i < N; i++) wb[i] = weibull(rng, 2, 10);
    // mean = scale · Γ(1 + 1/shape) = 10 · √π / 2
    expect(Math.abs(meanVar(wb).mean - 5 * Math.sqrt(Math.PI))).toBeLessThan(0.05);
    expect(() => weibull(rng, 0, 1)).toThrow(RangeError);
    expect(() => weibull(rng, 1, -1)).toThrow(RangeError);
  });
});
