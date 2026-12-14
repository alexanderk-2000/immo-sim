import { describe, expect, it } from 'vitest';
import {
  berlinEtw2Zi,
  parseScenario,
  scenarioInputSchema,
  simulateDeterministic,
  yearStateSchema,
  yearStatesSchema,
  type ScenarioInputRaw,
} from '../src';

const clone = (): ScenarioInputRaw => structuredClone(berlinEtw2Zi);

function issues(raw: unknown): string[] {
  const r = scenarioInputSchema.safeParse(raw);
  return r.success ? [] : r.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`);
}

describe('ScenarioInput schema', () => {
  it('validates the Berlin ETW fixture', () => {
    expect(issues(berlinEtw2Zi)).toEqual([]);
  });

  it('applies defaults', () => {
    const raw = clone();
    delete (raw.financing.tranches[0] as { specialRepaymentRightRate?: number })
      .specialRepaymentRightRate;
    delete raw.simulation.idiosyncratic;
    const parsed = parseScenario(raw);
    expect(parsed.financing.tranches[0]!.specialRepaymentRightRate).toBe(0);
    expect(parsed.simulation.idiosyncratic.specialLevyProbability).toBe(0.02);
  });

  it('rejects an ETW with two units', () => {
    const raw = clone();
    raw.property.units.push({ ...raw.property.units[0]!, id: 'we-2' });
    raw.property.livingArea = 124;
    expect(issues(raw).join()).toMatch(/genau eine Einheit/);
  });

  it('accepts an MFH with several units', () => {
    const raw = clone();
    raw.property.kind = 'MFH';
    raw.property.units.push({ ...raw.property.units[0]!, id: 'we-2' });
    raw.property.livingArea = 124;
    expect(issues(raw)).toEqual([]);
  });

  it('rejects duplicate unit ids and area mismatch', () => {
    const raw = clone();
    raw.property.kind = 'MFH';
    raw.property.units.push({ ...raw.property.units[0]! });
    const msgs = issues(raw).join();
    expect(msgs).toMatch(/nicht eindeutig/);
    expect(msgs).toMatch(/Wohnfläche/);
  });

  it('rejects completion before construction', () => {
    const raw = clone();
    raw.property.completionYear = 1900;
    expect(issues(raw).join()).toMatch(/Fertigstellung/);
  });

  it('rejects invalid capping limit', () => {
    const raw = clone();
    (raw.property.units[0]!.lease as { cappingLimit: number }).cappingLimit = 0.1;
    expect(issues(raw).length).toBeGreaterThan(0);
  });

  it('rejects non-symmetric or wrong-sized correlation matrices', () => {
    const raw = clone();
    raw.simulation.correlation[0]![1] = 0.3;
    expect(issues(raw).join()).toMatch(/symmetrisch/);
    raw.simulation.correlation = [[1]];
    expect(issues(raw).join()).toMatch(/4×4/);
    raw.simulation.correlation = [
      [0.9, 0, 0, 0],
      [0, 1, 0, 0],
      [0, 0, 1, 0],
      [0, 0, 0, 1],
    ];
    expect(issues(raw).join()).toMatch(/Diagonale/);
  });

  it('rejects handover before contract, holding period beyond horizon, inventory above price', () => {
    const raw = clone();
    raw.purchase.handoverDate = '2026-01-01';
    raw.exit.holdingPeriod = 35;
    raw.purchase.inventoryValue = 300_000;
    const msgs = issues(raw).join();
    expect(msgs).toMatch(/Übergabe/);
    expect(msgs).toMatch(/Haltedauer/);
    expect(msgs).toMatch(/Inventar/);
  });

  it('accepts holdingPeriod "optimal" and all tranche types', () => {
    const raw = clone();
    raw.exit.holdingPeriod = 'optimal';
    raw.financing.tranches.push(
      {
        type: 'bullet',
        id: 'b',
        principal: 10_000,
        interestRate: 0.04,
        fixedRatePeriodYears: 10,
        termYears: 10,
      },
      {
        type: 'kfw',
        id: 'k',
        principal: 50_000,
        interestRate: 0.02,
        fixedRatePeriodYears: 10,
        termYears: 30,
        repaymentFreeYears: 2,
        repaymentGrantRate: 0.05,
      },
    );
    raw.financing.followUp = { mode: 'model', bankMargin: 0.008 };
    expect(issues(raw)).toEqual([]);
  });

  it('accepts graduated leases and land share mode', () => {
    const raw = clone();
    raw.property.units[0]!.lease.contract = {
      type: 'graduated',
      steps: [{ from: '2028-01-01', monthlyColdRent: 650 }],
    };
    raw.property.land = { mode: 'share', landValueShare: 0.3 };
    expect(issues(raw)).toEqual([]);
  });

  it('rejects malformed dates', () => {
    const raw = clone();
    raw.purchase.contractDate = '01.12.2026';
    expect(issues(raw).length).toBeGreaterThan(0);
  });
});

describe('YearState schema', () => {
  const sample = {
    year: 1,
    calendarYear: 2027,
    grossPotentialRent: 7_440,
    vacancyLoss: 0,
    rentLoss: -149,
    effectiveRent: 7_291,
    operatingCosts: -1_750,
    netOperatingIncome: 5_541,
    interest: -8_300,
    scheduledRepayment: -4_600,
    specialRepayment: 0,
    commitmentFees: 0,
    repaymentGrant: 0,
    capexImmediatelyDeductible: -6_000,
    capexCapitalized: 0,
    capexDistributed: 0,
    capexDistributedDeduction: 0,
    depreciation: -3_500,
    rentalIncomeTaxable: -12_259,
    taxEffect: 4_300,
    saleTax: 0,
    cashFlowBeforeTax: -13_359,
    cashFlowAfterTax: -9_059,
    cumulativeLiquidity: -9_059,
    outstandingDebt: 225_400,
    marketValue: 249_900,
    netWorth: 24_500,
    dscr: 0.43,
    ltv: 0.9,
  };

  it('accepts a complete year', () => {
    expect(yearStateSchema.safeParse(sample).success).toBe(true);
    expect(
      yearStatesSchema.safeParse([sample, { ...sample, year: 2, dscr: null, ltv: null }]).success,
    ).toBe(true);
  });

  it('rejects negative debt', () => {
    expect(yearStateSchema.safeParse({ ...sample, outstandingDebt: -1 }).success).toBe(false);
  });
});

describe('simulateDeterministic (schema smoke test)', () => {
  it('exists, validates input and returns YearState[]', () => {
    const out = simulateDeterministic(parseScenario(berlinEtw2Zi));
    expect(Array.isArray(out)).toBe(true);
    expect(yearStatesSchema.safeParse(out).success).toBe(true);
  });

  it('throws on invalid input', () => {
    expect(() => simulateDeterministic({ foo: 1 })).toThrow();
  });
});
