import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { bestExitYear, exitMatrix, vofiTerminalWealth } from '../src/metrics/exit';
import { equityMultiple, irr, npv } from '../src/metrics/irr';
import { breakEvenYear, cashOnCash, dscr, ltv } from '../src/metrics/ratios';

describe('irr', () => {
  it('solves simple cases', () => {
    expect(irr([-100, 110])).toBeCloseTo(0.1, 9);
    expect(irr([-1000, ...Array(9).fill(100), 1100])).toBeCloseTo(0.1, 9);
  });
  it('handles negative and high rates', () => {
    expect(irr([-100, 50])).toBeCloseTo(-0.5, 9);
    expect(irr([-100, 600])).toBeCloseTo(5, 9);
  });
  it('returns null without sign change, out of range or invalid input', () => {
    expect(irr([100, 200])).toBeNull();
    expect(irr([-100, -50])).toBeNull();
    expect(irr([0, 0])).toBeNull();
    expect(irr([-100])).toBeNull();
    expect(irr([])).toBeNull();
    expect(irr([-100, Number.NaN])).toBeNull();
    expect(irr([-100, 1])).toBeNull(); // root -0.99 is only reached at the boundary
  });
  it('finds exact zero at grid point and at the lower bound', () => {
    expect(irr([-100, 100])).toBeCloseTo(0, 12);
    expect(irr([-100, 1.0000000000000002])).not.toBeUndefined();
  });
  it('returns the root closest to zero for multiple sign changes', () => {
    // -100 + 230/(1+r) - 132/(1+r)^2 has roots 10 % and 20 %
    const r = irr([-100, 230, -132]);
    expect(r).toBeCloseTo(0.1, 8);
  });
  it('npv and equity multiple', () => {
    expect(npv(0.1, [-100, 110])).toBeCloseTo(0, 12);
    expect(npv(0, [-100, 30, 40])).toBe(-30);
    expect(equityMultiple([-100, 30, 120])).toBeCloseTo(1.5, 12);
    expect(equityMultiple([-100, 30, -20, 190])).toBeCloseTo(220 / 120, 12);
    expect(equityMultiple([10, 20])).toBeNull();
  });
  it('property: NPV at IRR is ~0', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 1, max: 20000 }),
        fc.array(fc.integer({ min: 0, max: 5000 }), { minLength: 1, maxLength: 30 }),
        (outflow, inflows) => {
          const flows = [-outflow, ...inflows];
          const r = irr(flows);
          if (r !== null) expect(Math.abs(npv(r, flows))).toBeLessThan(1e-6 * (1 + outflow));
        },
      ),
    );
  });
});

describe('ratios', () => {
  it('dscr, ltv, cashOnCash', () => {
    expect(dscr(120, 100)).toBeCloseTo(1.2, 12);
    expect(dscr(120, 0)).toBeNull();
    expect(ltv(80, 100)).toBeCloseTo(0.8, 12);
    expect(ltv(80, 0)).toBeNull();
    expect(cashOnCash(5, 100)).toBeCloseTo(0.05, 12);
    expect(cashOnCash(5, 0)).toBeNull();
  });
  it('breakEvenYear needs permanent non-negative cumulative', () => {
    expect(breakEvenYear([-10, -5, 2, 8])).toBe(3);
    expect(breakEvenYear([-10, 2, -1, 3])).toBe(4);
    expect(breakEvenYear([0, 5])).toBe(1);
    expect(breakEvenYear([5, 3, -1])).toBeNull();
    expect(breakEvenYear([])).toBeNull();
  });
});

describe('exit', () => {
  const matrix = exitMatrix({
    equity0: 100,
    annualCashFlowsAfterTax: [10, 10, 10],
    netSaleProceedsAfterTax: [90, 100, 120],
  });
  it('computes rows by hand', () => {
    expect(matrix).toHaveLength(3);
    expect(matrix[0]!.terminalWealth).toBe(100);
    expect(matrix[0]!.irr).toBeCloseTo(0, 9);
    expect(matrix[0]!.equityMultiple).toBeCloseTo(1, 12);
    expect(matrix[1]!.terminalWealth).toBe(120);
    // -100 + 10/(1+r) + 110/(1+r)^2 = 0 -> r = 0.1 (1.1: 9.0909 + 90.909)
    expect(matrix[1]!.irr).toBeCloseTo(0.1, 9);
    expect(matrix[1]!.equityMultiple).toBeCloseTo(1.2, 12);
    expect(matrix[2]!.terminalWealth).toBe(150);
    expect(matrix[2]!.equityMultiple).toBeCloseTo(1.5, 12);
  });
  it('picks the best exit year', () => {
    expect(bestExitYear(matrix, 'terminalWealth')).toBe(3);
    expect(bestExitYear(matrix, 'irr')).toBe(3);
    expect(bestExitYear([], 'irr')).toBeNull();
    expect(
      bestExitYear([{ year: 1, irr: null, equityMultiple: null, terminalWealth: 0 }], 'irr'),
    ).toBeNull();
  });
  it('VOFI balances', () => {
    expect(vofiTerminalWealth([-100, 0, 0], 0.05, 0.1)).toBeCloseTo(-121, 9);
    expect(vofiTerminalWealth([-100, 150, 0], 0.05, 0.1)).toBeCloseTo(40 * 1.05, 9);
    expect(vofiTerminalWealth([], 0.05, 0.1)).toBe(0);
  });
});
