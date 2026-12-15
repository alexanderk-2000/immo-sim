import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import { MARKET_PROCESS_DEFAULTS } from '../src/config/defaults/market';
import {
  cholesky,
  isPositiveDefinite,
  nearestCorrelation,
  symmetricEigen,
} from '../src/math/cholesky';

function mulLLt(l: number[][]): number[][] {
  const n = l.length;
  return Array.from({ length: n }, (_, i) =>
    Array.from({ length: n }, (_, j) => {
      let s = 0;
      for (let k = 0; k < n; k++) s += l[i]![k]! * l[j]![k]!;
      return s;
    }),
  );
}

function expectClose(a: number[][], b: number[][], tol = 1e-12): void {
  a.forEach((row, i) => row.forEach((x, j) => expect(Math.abs(x - b[i]![j]!)).toBeLessThan(tol)));
}

describe('cholesky', () => {
  it('factorises a known 2×2 matrix', () => {
    const l = cholesky([
      [4, 2],
      [2, 5],
    ]);
    expectClose(l, [
      [2, 0],
      [1, 2],
    ]);
  });

  it('factorises a known 3×3 matrix', () => {
    const m = [
      [25, 15, -5],
      [15, 18, 0],
      [-5, 0, 11],
    ];
    const l = cholesky(m);
    expectClose(l, [
      [5, 0, 0],
      [3, 3, 0],
      [-1, 1, 3],
    ]);
    expectClose(mulLLt(l), m);
  });

  it('reconstructs the default market correlation', () => {
    const m = MARKET_PROCESS_DEFAULTS.value.correlation.map((r) => [...r]);
    expectClose(mulLLt(cholesky(m)), m);
  });

  it('throws on non-PD, asymmetric, non-square or non-finite input', () => {
    expect(() =>
      cholesky([
        [1, 2],
        [2, 1],
      ]),
    ).toThrow(/positive definite/);
    expect(() =>
      cholesky([
        [1, 0.5],
        [0.4, 1],
      ]),
    ).toThrow(/symmetric/);
    expect(() => cholesky([[1, 0]])).toThrow(/square/);
    expect(() => cholesky([])).toThrow(/square/);
    expect(() => cholesky([[Number.NaN]])).toThrow(/non-finite/);
    expect(isPositiveDefinite([[1]])).toBe(true);
    expect(isPositiveDefinite([[0]])).toBe(false);
  });
});

describe('symmetricEigen', () => {
  it('reproduces the matrix from its eigen-decomposition', () => {
    const m = [
      [2, -1, 0],
      [-1, 2, -1],
      [0, -1, 2],
    ];
    const { values, vectors } = symmetricEigen(m);
    expect([...values].sort((a, b) => a - b).map((x) => +x.toFixed(10))).toEqual(
      [2 - Math.SQRT2, 2, 2 + Math.SQRT2].map((x) => +x.toFixed(10)),
    );
    const rec = m.map((row, i) =>
      row.map((_, j) =>
        values.reduce((s, lam, k) => s + vectors[i]![k]! * lam * vectors[j]![k]!, 0),
      ),
    );
    expectClose(rec, m, 1e-10);
    expect(
      symmetricEigen([
        [3, 0],
        [0, 1],
      ]).values,
    ).toEqual([3, 1]);
  });
});

describe('nearestCorrelation', () => {
  it('returns PD correlation matrices unchanged', () => {
    const m = MARKET_PROCESS_DEFAULTS.value.correlation.map((r) => [...r]);
    expect(nearestCorrelation(m)).toEqual(m);
  });

  it('repairs an inconsistent (non-PD) correlation matrix', () => {
    const bad = [
      [1, 0.9, 0.7],
      [0.9, 1, -0.4],
      [0.7, -0.4, 1],
    ];
    expect(isPositiveDefinite(bad)).toBe(false);
    const fixed = nearestCorrelation(bad);
    expect(isPositiveDefinite(fixed)).toBe(true);
    fixed.forEach((row, i) => {
      expect(row[i]).toBe(1);
      row.forEach((x, j) => {
        expect(x).toBe(fixed[j]![i]);
        expect(Math.abs(x)).toBeLessThanOrEqual(1);
      });
    });
    // Higham (2002), IMA J. Numer. Anal. 22, example in §4
    const h = nearestCorrelation([
      [1, 1, 0],
      [1, 1, 1],
      [0, 1, 1],
    ]);
    expect(h[0]![1]).toBeCloseTo(0.7607, 3);
    expect(h[1]![2]).toBeCloseTo(0.7607, 3);
    expect(h[0]![2]).toBeCloseTo(0.1573, 3);
  });

  it('symmetrises asymmetric input and handles singular matrices', () => {
    const fixed = nearestCorrelation([
      [1, 1],
      [1, 1],
    ]);
    expect(isPositiveDefinite(fixed)).toBe(true);
    expect(fixed[0]![1]).toBeGreaterThan(0.99);
    const sym = nearestCorrelation([
      [1, 0.2],
      [0.4, 1],
    ]);
    expect(sym[0]![1]).toBeCloseTo(0.3, 12);
  });

  it('always yields a Cholesky-factorisable unit-diagonal matrix (property)', () => {
    fc.assert(
      fc.property(
        fc.array(fc.double({ min: -1, max: 1, noNaN: true }), { minLength: 6, maxLength: 6 }),
        (o) => {
          const m = [
            [1, o[0]!, o[1]!, o[2]!],
            [o[0]!, 1, o[3]!, o[4]!],
            [o[1]!, o[3]!, 1, o[5]!],
            [o[2]!, o[4]!, o[5]!, 1],
          ];
          const c = nearestCorrelation(m);
          expect(() => cholesky(c)).not.toThrow();
          c.forEach((row, i) => expect(row[i]).toBe(1));
        },
      ),
      { numRuns: 200 },
    );
  });
});
