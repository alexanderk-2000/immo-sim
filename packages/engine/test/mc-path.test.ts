import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  fastIrr,
  marketYearsFromPaths,
  precomputePathStatic,
  simulatePath,
  type Decisions,
  type MarketYear,
  type PathContext,
} from '../src/engine/path';
import { berlinEtw2Zi } from '../src/fixtures/berlin-etw-2zi';
import { expectedMarketPath, simulateMarketPaths } from '../src/market/paths';
import { drawPathEvents } from '../src/mc';
import { irr } from '../src/metrics/irr';
import { parseScenario, type ScenarioInput, type ScenarioInputRaw } from '../src/schema/input';

function scenario(mutate: (s: ScenarioInputRaw) => void = () => {}): ScenarioInput {
  const s = structuredClone(berlinEtw2Zi);
  mutate(s);
  return parseScenario(s);
}
const base = scenario();
const expected = (s: ScenarioInput = base): MarketYear[] =>
  marketYearsFromPaths(expectedMarketPath(s.simulation), 0, s.simulation.startYear);

describe('PathStatic', () => {
  it('gives identical results with and without precomputation; a foreign PathStatic is ignored', () => {
    const s = scenario((r) => (r.financing.followUp = { mode: 'model', bankMargin: 0.01 }));
    const m = expected(s);
    const pre = precomputePathStatic(s);
    expect(pre.loanFixed).toBeNull();
    expect(simulatePath(s, m, {}, pre)).toEqual(simulatePath(s, m));
    expect(simulatePath(s, m, {}, precomputePathStatic(base))).toEqual(simulatePath(s, m));
    expect(simulatePath(base, expected(), {}, precomputePathStatic(base))).toEqual(
      simulatePath(base, expected()),
    );
  });

  it('uses the loan cache only without loan decisions', () => {
    const m = expected();
    const sr = simulatePath(base, m, { decisions: { specialRepayment: () => 5_000 } });
    expect(sr.years[0]!.specialRepayment).toBe(-5_000);
    const fr = simulatePath(base, m, { decisions: { followUpRate: () => 0.08 } });
    expect(fr.years[11]!.interest).toBeLessThan(simulatePath(base, m).years[11]!.interest);
  });
});

describe("'growth' valuation with market risk", () => {
  it('scales the trend value by M_t / E[M_t]; equals the trend on the expected path', () => {
    const m = expected();
    const det = simulatePath(base, m);
    // Expected path: ratio exactly 1 → pure trend (price − inventory) × 1.02^t.
    expect(det.years[3]!.marketValue).toBeCloseTo(242_000 * 1.02 ** 4, 6);
    const shocked = m.map((y, t) => (t === 3 ? { ...y, priceMultiple: y.priceMultiple * 0.8 } : y));
    const r = simulatePath(base, shocked);
    expect(r.years[3]!.marketValue).toBeCloseTo(0.8 * det.years[3]!.marketValue, 6);
    expect(r.years[4]!.marketValue).toBe(det.years[4]!.marketValue);
    // With a custom initial multiple the reference path starts there as well.
    const m0 = marketYearsFromPaths(
      expectedMarketPath(base.simulation, { initialPriceMultiple: 22 }),
      0,
      2027,
    );
    const c = simulatePath(base, m0, { initialPriceMultiple: 22 });
    expect(c.years[3]!.marketValue).toBeCloseTo(det.years[3]!.marketValue, 6);
  });
});

describe('fullExitMatrix: false', () => {
  const mp = simulateMarketPaths(base.simulation, { paths: 6 });
  for (const p of [0, 3, 5]) {
    it(`reproduces the full run up to the exit (path ${p}, with events and capitalized capex)`, () => {
      const s = scenario((r) => {
        r.purchase.immediateMeasures = [{ label: 'Bad', amount: 40_000, kind: 'maintenance' }];
      });
      const m = marketYearsFromPaths(mp, p, 2027);
      const ev = drawPathEvents(s, 42, p, m);
      const ctx: PathContext = { ...ev, exitMatrixIrr: false };
      const a = simulatePath(s, m, ctx);
      const b = simulatePath(s, m, { ...ctx, fullExitMatrix: false });
      expect(b.years).toEqual(a.years);
      expect(b.etf).toEqual(a.etf);
      expect(b.summary.exitMatrix).toEqual([a.summary.exitMatrix[14]]);
      expect(b.summary.terminalWealthEtf).toBe(a.summary.terminalWealthEtf);
      expect(b.summary.bestExitYear).toBeNull();
      expect(b.summary.breakEvenYear).toBeNull();
      expect(b.summary.irrAfterTax).toBeCloseTo(a.summary.irrAfterTax!, 12);
      expect(a.years.some((y) => (y.capexCapitalized ?? 0) < 0)).toBe(true);
    });
  }

  it('handles earlier sale decisions and is ignored for the optimal holding period', () => {
    const m = expected();
    const sell: Decisions = { sellAtEndOfYear: (cy) => cy === 2030 };
    const a = simulatePath(base, m, { decisions: sell });
    const b = simulatePath(base, m, { decisions: sell, fullExitMatrix: false });
    expect(b.years).toEqual(a.years);
    expect(b.summary.terminalWealthProperty).toBe(a.summary.terminalWealthProperty);
    const opt = scenario((r) => (r.exit.holdingPeriod = 'optimal'));
    const c = simulatePath(opt, expected(opt), { fullExitMatrix: false });
    expect(c.summary.exitMatrix).toHaveLength(30);
  });
});

describe('Decisions.cashOutRefinance', () => {
  const m = expected();
  const plain = simulatePath(base, m);
  const ask = (cy: number) =>
    cy === 2031
      ? {
          targetLtv: 0.8,
          interestRate: 0.045,
          fixedRatePeriodYears: 10,
          initialRepaymentRate: 0.02,
        }
      : null;

  it('null everywhere changes nothing', () => {
    const r = simulatePath(base, m, { decisions: { cashOutRefinance: () => null } });
    expect(r).toEqual(plain);
    expect(r.cashOuts).toEqual([]);
  });

  it('pays out targetLtv × value − debt on 1 January of the following year', () => {
    const seen: { cy: number; mv: number; debt: number }[] = [];
    const r = simulatePath(base, m, {
      decisions: {
        cashOutRefinance: (cy, st) => {
          seen.push({ cy, mv: st.marketValue, debt: st.outstandingDebt });
          return ask(cy);
        },
      },
    });
    expect(seen).toHaveLength(29);
    const y5 = plain.years[4]!; // 2031
    const principal = 0.8 * y5.marketValue - y5.outstandingDebt;
    expect(principal).toBeGreaterThan(0);
    expect(r.cashOuts).toEqual([{ calendarYear: 2032, principal }]);
    expect(seen[4]).toEqual({ cy: 2031, mv: y5.marketValue, debt: y5.outstandingDebt });
    const a = r.years[5]!;
    const b = plain.years[5]!;
    // Monthly instalment = principal × (4.5 % + 2 %) / 12, twelve instalments in 2032.
    const debtService = principal * 0.065;
    expect(a.cashFlowBeforeTax - b.cashFlowBeforeTax).toBeCloseTo(principal - debtService, 6);
    expect(a.interest + a.scheduledRepayment - b.interest - b.scheduledRepayment).toBeCloseTo(
      -debtService,
      6,
    );
    expect(a.outstandingDebt).toBeGreaterThan(b.outstandingDebt + principal * 0.97);
    // Not deductible by default: taxable income unchanged.
    expect(a.rentalIncomeTaxable).toBeCloseTo(b.rentalIncomeTaxable, 6);
    expect(r.years[4]).toEqual(plain.years[4]);
    // Later questions see the additional debt.
    expect(seen[6]!.debt).toBeCloseTo(r.years[6]!.outstandingDebt, 6);
    // The sale repays the additional tranche.
    expect(r.summary.terminalWealthProperty).toBeLessThan(plain.summary.terminalWealthProperty);
  });

  it('interest is deductible with cashOutInterestDeductible', () => {
    const r = simulatePath(base, m, {
      decisions: { cashOutRefinance: ask, cashOutInterestDeductible: true },
    });
    const extraInterest = r.years[5]!.interest - plain.years[5]!.interest;
    expect(extraInterest).toBeLessThan(0);
    expect(r.years[5]!.rentalIncomeTaxable - plain.years[5]!.rentalIncomeTaxable).toBeCloseTo(
      extraInterest,
      6,
    );
  });

  it('no payout when the debt already exceeds the target, and none before the handover', () => {
    const r = simulatePath(base, m, {
      decisions: {
        // Debt stays above 10 % of the value until the mid-2040s.
        cashOutRefinance: (cy) =>
          cy < 2045
            ? {
                targetLtv: 0.1,
                interestRate: 0.04,
                fixedRatePeriodYears: 10,
                initialRepaymentRate: 0.02,
              }
            : null,
      },
    });
    expect(r).toEqual({ ...plain, cashOuts: [] });
    const late = scenario((x) => (x.purchase.handoverDate = '2029-01-01'));
    const years: number[] = [];
    simulatePath(late, expected(late), {
      decisions: { cashOutRefinance: (cy) => (years.push(cy), null) },
    });
    expect(years[0]).toBe(2029);
  });
});

describe('fastIrr', () => {
  it('equals the grid-scan IRR for conventional flows', () => {
    fc.assert(
      fc.property(
        fc.double({ min: 1_000, max: 1e6, noNaN: true }),
        fc.array(fc.double({ min: -2e4, max: 5e4, noNaN: true }), { minLength: 1, maxLength: 30 }),
        fc.double({ min: 1e3, max: 2e6, noNaN: true }),
        (e0, mid, last) => {
          // Conventional: one outflow, then non-negative flows.
          const flows = [-e0, ...mid.map((x) => Math.abs(x)), last];
          const a = fastIrr(flows);
          const b = irr(flows);
          if (b === null) return a === null || Math.abs(a) > 9.9 || a < -0.98;
          return a !== null && Math.abs(a - b) < 1e-9;
        },
      ),
      { numRuns: 300 },
    );
  });

  it('falls back to the grid scan and handles edge cases', () => {
    const nonConv = [-100, 230, -132];
    expect(fastIrr(nonConv)).toBe(irr(nonConv));
    expect(fastIrr([-100, Number.NaN])).toBeNull();
    expect(fastIrr([-100, 0, 0])).toBeNull();
    expect(fastIrr([-100, 1])).toBe(irr([-100, 1]));
    expect(fastIrr([-100, 2])).toBeCloseTo(-0.98, 12);
    expect(fastIrr([-1, 1e6])).toBe(irr([-1, 1e6]));

    expect(fastIrr([-100, 110])).toBeCloseTo(0.1, 12);
  });
});
