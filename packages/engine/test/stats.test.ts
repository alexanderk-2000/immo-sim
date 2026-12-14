import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  correlationRanking,
  fanChart,
  histogram,
  pathAtQuantile,
  pathwiseMin,
  probBelow,
  probPerYear,
  probability,
  quantile,
  quantiles,
  spearman,
  summary,
  tornado,
} from '../src/stats';

const f = (...a: number[]) => Float64Array.from(a);

describe('quantile', () => {
  it('R type 7 examples', () => {
    const x = f(1, 2, 3, 4, 5, 6, 7, 8, 9, 10);
    expect(quantile(x, 0.5)).toBeCloseTo(5.5, 12);
    expect(quantile(x, 0.25)).toBeCloseTo(3.25, 12);
    expect(quantile(x, 0.9)).toBeCloseTo(9.1, 12);
    expect(quantile(x, 0)).toBe(1);
    expect(quantile(x, 1)).toBe(10);
    expect(quantile(x, -1)).toBe(1);
    expect(quantile(x, 2)).toBe(10);
    expect(quantile(f(7), 0.3)).toBe(7);
    expect(quantile(f(), 0.5)).toBeNaN();
  });
  it('quantiles sorts a copy, drops NaN', () => {
    const x = f(5, 1, Number.NaN, 3);
    expect(quantiles(x, [0, 0.5, 1])).toEqual([1, 3, 5]);
    expect(x[0]).toBe(5);
  });
});

describe('fanChart', () => {
  it('synthetic data: path p has value p + t', () => {
    const paths = 11;
    const years = 3;
    const d = new Float64Array(paths * years);
    for (let p = 0; p < paths; p++) for (let t = 0; t < years; t++) d[p * years + t] = p + t;
    const fc_ = fanChart(d, paths, years);
    expect(fc_.quantiles).toEqual([0.05, 0.25, 0.5, 0.75, 0.95]);
    expect(fc_.series[2]).toEqual([5, 6, 7]);
    expect(fc_.series[0]![0]).toBeCloseTo(0.5, 12);
    expect(fc_.mean).toEqual([5, 6, 7]);
  });
  it('handles NaN and all-NaN years', () => {
    const d = f(1, Number.NaN, 3, Number.NaN); // 2 paths, 2 years
    const r = fanChart(d, 2, 2, [0.5]);
    expect(r.series[0]![0]).toBe(2);
    expect(r.series[0]![1]).toBeNaN();
    expect(r.mean[1]).toBeNaN();
  });
});

describe('histogram', () => {
  it('counts sum to n − nanCount', () => {
    const v = new Float64Array(1000);
    for (let i = 0; i < v.length; i++) v[i] = Math.sin(i) * 100;
    v[3] = Number.NaN;
    v[9] = Number.NaN;
    const h = histogram(v);
    expect(h.nanCount).toBe(2);
    expect(h.counts.reduce((a, b) => a + b, 0)).toBe(998);
    expect(h.edges.length).toBe(h.counts.length + 1);
    expect(h.counts.length).toBeGreaterThanOrEqual(10);
    expect(h.counts.length).toBeLessThanOrEqual(60);
  });
  it('explicit bins/min/max, out of range excluded, max in last bin', () => {
    const h = histogram(f(0, 1, 2, 3, 4, 10, -5), { bins: 4, min: 0, max: 4 });
    expect(h.counts).toEqual([1, 1, 1, 2]);
    expect(h.outOfRange).toBe(2);
    expect(h.edges).toEqual([0, 1, 2, 3, 4]);
  });
  it('degenerate inputs', () => {
    expect(histogram(f(2, 2, 2)).counts.reduce((a, b) => a + b, 0)).toBe(3);
    expect(histogram(f()).counts.length).toBe(10);
    expect(histogram(f(1, 2), { bins: 0 }).counts.length).toBe(1);
  });
  it('clamps FD bins to 60 for heavy tails', () => {
    const v = new Float64Array(1000);
    for (let i = 0; i < 999; i++) v[i] = i / 999;
    v[999] = 1e6;
    expect(histogram(v).counts.length).toBe(60);
  });
});

describe('probability', () => {
  it('basic and NaN', () => {
    expect(probBelow(f(1, 2, 3, 4), 3)).toBe(0.5);
    expect(probability(f(1, Number.NaN, 3), (v) => v > 2)).toBe(0.5);
    expect(probBelow(f(), 1)).toBeNaN();
  });
  it('per year', () => {
    const d = f(0.5, 2, 1.5, 0.9, 2, Number.NaN); // 3 paths x 2 years
    const r = probPerYear(d, 3, 2, (v) => v < 1);
    expect(r[0]).toBeCloseTo(1 / 3, 12);
    expect(r[1]).toBe(0.5);
    expect(probPerYear(f(Number.NaN), 1, 1, () => true)[0]).toBeNaN();
  });
});

describe('pathwiseMin', () => {
  it('min per path', () => {
    const r = pathwiseMin(f(3, -1, 2, 5, 4, Number.NaN), 2, 3);
    expect(Array.from(r)).toEqual([-1, 4]);
    expect(pathwiseMin(f(Number.NaN), 1, 1)[0]).toBeNaN();
  });
});

describe('summary', () => {
  it('known values', () => {
    const s = summary(f(1, 2, 3, 4, 5, Number.NaN));
    expect(s.n).toBe(5);
    expect(s.nanCount).toBe(1);
    expect(s.mean).toBe(3);
    expect(s.sd).toBeCloseTo(Math.sqrt(2.5), 12);
    expect(s.p50).toBe(3);
    expect(s.min).toBe(1);
    expect(s.max).toBe(5);
    expect(s.p10).toBeCloseTo(1.4, 12);
  });
  it('tiny samples', () => {
    expect(summary(f(4)).sd).toBe(0);
    expect(summary(f()).sd).toBeNaN();
    expect(summary(f()).mean).toBeNaN();
  });
});

describe('pathAtQuantile', () => {
  it('nearest path', () => {
    const t = f(10, 50, 30, 20, 40);
    expect(pathAtQuantile(t, 0.5)).toBe(2);
    expect(pathAtQuantile(t, 0)).toBe(0);
    expect(pathAtQuantile(t, 1)).toBe(1);
    expect(pathAtQuantile(f(Number.NaN, 1), 0.5)).toBe(1);
    expect(pathAtQuantile(f(), 0.5)).toBe(-1);
  });
});

describe('spearman / correlationRanking', () => {
  const n = 200;
  const x = new Float64Array(n);
  for (let i = 0; i < n; i++) x[i] = ((i * 37) % 101) + i / 1000;
  it('monotone transforms give ±1', () => {
    expect(
      spearman(
        x,
        x.map((v) => Math.exp(v / 20)),
      ),
    ).toBeCloseTo(1, 12);
    expect(
      spearman(
        x,
        x.map((v) => -(v ** 3)),
      ),
    ).toBeCloseTo(-1, 12);
  });
  it('ties, constants, NaN, short', () => {
    expect(spearman(f(1, 1, 2, 2), f(1, 1, 2, 2))).toBeCloseTo(1, 12);
    expect(spearman(f(1, 1, 1), f(1, 2, 3))).toBe(0);
    expect(spearman(f(1, Number.NaN, 3, 4), f(1, 5, 3, 4))).toBeCloseTo(1, 12);
    expect(spearman(f(1), f(1))).toBe(0);
  });
  it('ranking sorted by |rho|, shares sum to 1', () => {
    const noise = x.map((_, i) => ((i * 7919) % 211) / 211);
    const out = x.map((v, i) => v + 0.5 * noise[i]! * 100);
    const r = correlationRanking({ noise, x, neg: x.map((v) => -v) }, out);
    expect(Math.abs(r[0]!.rho)).toBeGreaterThanOrEqual(Math.abs(r[1]!.rho));
    expect(Math.abs(r[1]!.rho)).toBeGreaterThanOrEqual(Math.abs(r[2]!.rho));
    expect(r[2]!.name).toBe('noise');
    expect(r.reduce((a, b) => a + b.rSquaredShare, 0)).toBeCloseTo(1, 12);
    const z = correlationRanking({ c: f(1, 1, 1) }, f(1, 2, 3));
    expect(z[0]!.rSquaredShare).toBe(0);
  });
});

describe('tornado', () => {
  it('sorted by swing with deltas', () => {
    const r = tornado(100, [
      { label: 'a', low: 95, high: 105 },
      { label: 'b', low: 70, high: 120 },
      { label: 'c', low: 90, high: 110 },
    ]);
    expect(r.map((i) => i.label)).toEqual(['b', 'c', 'a']);
    expect(r[0]).toMatchObject({ deltaLow: -30, deltaHigh: 20, swing: 50 });
  });
});

describe('properties', () => {
  const arr = fc
    .array(fc.double({ min: -1e9, max: 1e9, noNaN: true }), { minLength: 1, maxLength: 200 })
    .map((a) => Float64Array.from(a));
  it('quantiles monotone in q, within [min, max]', () => {
    fc.assert(
      fc.property(
        arr,
        fc.array(fc.double({ min: 0, max: 1, noNaN: true }), { maxLength: 10 }),
        (v, qs) => {
          const sorted = [...qs].sort((a, b) => a - b);
          const r = quantiles(v, sorted);
          const s = summary(v);
          for (let i = 0; i < r.length; i++) {
            expect(r[i]!).toBeGreaterThanOrEqual(s.min);
            expect(r[i]!).toBeLessThanOrEqual(s.max);
            if (i > 0) expect(r[i]!).toBeGreaterThanOrEqual(r[i - 1]!);
          }
        },
      ),
    );
  });
  it('histogram counts sum to n', () => {
    fc.assert(
      fc.property(arr, (v) => {
        expect(histogram(v).counts.reduce((a, b) => a + b, 0)).toBe(v.length);
      }),
    );
  });
});
