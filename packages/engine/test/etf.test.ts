import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { capitalIncomeTaxRate, simulateEtf, type EtfParams } from '../src/benchmark/etf';

const base = (over: Partial<EtfParams> = {}): EtfParams => ({
  startYear: 2026,
  initialInvestment: 10_000,
  flows: [0],
  returns: [0.07],
  ter: 0,
  partialExemption: 0,
  saverAllowance: 0,
  baseRate: () => 0.032,
  churchRate: null,
  ...over,
});

describe('capitalIncomeTaxRate', () => {
  it('is 26.375 % without church tax', () => {
    expect(capitalIncomeTaxRate(null)).toBeCloseTo(0.26375, 12);
  });
  it('uses 25 % / (1 + 0.25 k) with Soli and church tax', () => {
    expect(capitalIncomeTaxRate(0.09)).toBeCloseTo((0.25 / 1.0225) * 1.145, 12);
    expect(capitalIncomeTaxRate(0.09)).toBeCloseTo(0.27995, 4);
    expect(capitalIncomeTaxRate(0.08)).toBeCloseTo(0.27819, 4);
  });
});

describe('simulateEtf Vorabpauschale', () => {
  it('golden: 10,000 at 7 %, base rate 3.2 % -> VP 224, tax 41.36', () => {
    const r = simulateEtf(base({ partialExemption: 0.3 }));
    const y = r.years[0]!;
    expect(y.valueBeforeTax).toBeCloseTo(10_700, 9);
    expect(y.vorabpauschale).toBeCloseTo(224, 9);
    expect(y.taxPaid).toBeCloseTo(224 * 0.7 * 0.26375, 9);
    expect(y.taxPaid).toBeCloseTo(41.356, 3);
    expect(y.closingValue).toBeCloseTo(10_700 - 41.356, 3);
  });
  it('applies partial exemption and saver allowance', () => {
    expect(simulateEtf(base()).years[0]!.taxPaid).toBeCloseTo(224 * 0.26375, 9);
    expect(simulateEtf(base({ saverAllowance: 1_000 })).years[0]!.taxPaid).toBe(0);
    expect(simulateEtf(base({ saverAllowance: 100 })).years[0]!.taxPaid).toBeCloseTo(
      124 * 0.26375,
      9,
    );
  });
  it('caps VP at the actual gain', () => {
    expect(simulateEtf(base({ returns: [0.01] })).years[0]!.vorabpauschale).toBeCloseTo(100, 9);
  });
  it('is zero in a loss year', () => {
    const y = simulateEtf(base({ returns: [-0.05] })).years[0]!;
    expect(y.vorabpauschale).toBe(0);
    expect(y.taxPaid).toBe(0);
  });
  it('TER reduces growth multiplicatively', () => {
    expect(
      simulateEtf(base({ ter: 0.002, baseRate: () => 0 })).years[0]!.valueBeforeTax,
    ).toBeCloseTo(10_700 * 0.998, 9);
  });
  it('a deposit has no VP in its first year; allowance resets yearly', () => {
    const r = simulateEtf(
      base({
        initialInvestment: 0,
        flows: [10_000, 0],
        returns: [0.5, 0.07],
        saverAllowance: 100,
        partialExemption: 0.3,
      }),
    );
    expect(r.years[0]!.vorabpauschale).toBe(0);
    expect(r.years[0]!.contribution).toBe(10_000);
    expect(r.years[1]!.vorabpauschale).toBeCloseTo(224, 9);
    expect(r.years[1]!.taxPaid).toBeCloseTo((156.8 - 100) * 0.26375, 9);
  });
});

describe('simulateEtf withdrawals and liquidation', () => {
  it('taxes realised gain of a withdrawal using average cost', () => {
    const r = simulateEtf(base({ returns: [0.1], flows: [-5_500], baseRate: () => 0 }));
    const y = r.years[0]!;
    expect(y.withdrawal).toBe(5_500);
    expect(y.taxPaid).toBeCloseTo(500 * 0.26375, 9);
    expect(y.closingValue).toBeCloseTo(5_500 - 500 * 0.26375, 9);
  });
  it('deducts already taxed VP from the gain', () => {
    const r = simulateEtf(base({ returns: [0.07], flows: [-10_700 / 2] }));
    const y = r.years[0]!;
    const vpTax = 224 * 0.26375;
    const afterVp = 10_700 - vpTax;
    const sold = 5_350 / afterVp;
    const basis = 10_000 * (1 - vpTax / 10_700);
    const taxedVp = 224 * (1 - vpTax / 10_700);
    const gain = 5_350 - sold * (basis + taxedVp);
    expect(y.taxPaid).toBeCloseTo(vpTax + gain * 0.26375, 6);
  });
  it('caps withdrawals at the value', () => {
    const y = simulateEtf(base({ flows: [-99_999], baseRate: () => 0 })).years[0]!;
    expect(y.withdrawal).toBeCloseTo(10_700, 9);
    expect(y.closingValue).toBeCloseTo(0, 6);
  });
  it('liquidation value uses remaining allowance and exemption', () => {
    const r = simulateEtf(base({ baseRate: () => 0, partialExemption: 0.3, saverAllowance: 200 }));
    const gain = 700 * 0.7;
    expect(r.liquidationValueAfterTax[0]!).toBeCloseTo(10_700 - (gain - 200) * 0.26375, 9);
  });
  it('liquidation value has no tax in a loss', () => {
    expect(simulateEtf(base({ returns: [-0.2] })).liquidationValueAfterTax[0]).toBeCloseTo(
      8_000,
      9,
    );
  });
  it('missing flows default to zero and empty horizon works', () => {
    const r = simulateEtf(base({ flows: [], returns: [0.05, 0.05] }));
    expect(r.years).toHaveLength(2);
    expect(simulateEtf(base({ returns: [] })).years).toEqual([]);
  });
});

describe('simulateEtf properties', () => {
  it('value and taxes are never negative', () => {
    fc.assert(
      fc.property(
        fc.array(
          fc.record({
            ret: fc.double({ min: -0.6, max: 0.6, noNaN: true }),
            flow: fc.integer({ min: -20_000, max: 20_000 }),
          }),
          { minLength: 1, maxLength: 30 },
        ),
        fc.integer({ min: 0, max: 50_000 }),
        fc.constantFrom<number | null>(null, 0.08, 0.09),
        (steps, initial, church) => {
          const r = simulateEtf(
            base({
              initialInvestment: initial,
              returns: steps.map((s) => s.ret),
              flows: steps.map((s) => s.flow),
              ter: 0.002,
              partialExemption: 0.3,
              saverAllowance: 1_000,
              churchRate: church,
            }),
          );
          for (const y of r.years) {
            expect(y.closingValue).toBeGreaterThanOrEqual(-1e-9);
            expect(y.taxPaid).toBeGreaterThanOrEqual(0);
            expect(y.vorabpauschale).toBeGreaterThanOrEqual(0);
          }
          for (const l of r.liquidationValueAfterTax) expect(l).toBeGreaterThanOrEqual(-1e-9);
        },
      ),
    );
  });
});
