import { describe, expect, it } from 'vitest';
import {
  baseIncomePath,
  churchRateOf,
  costIndexPath,
  marketYearsFromPaths,
  rentIndexPaths,
  simulatePath,
  type MarketYear,
  type PathContext,
} from '../src/engine/path';
import { berlinEtw2Zi } from '../src/fixtures/berlin-etw-2zi';
import { expectedMarketPath, simulateMarketPaths } from '../src/market/paths';
import { parseScenario, type ScenarioInput, type ScenarioInputRaw } from '../src/schema/input';
import { yearStatesSchema } from '../src/schema/output';

function scenario(mutate: (s: ScenarioInputRaw) => void = () => {}): ScenarioInput {
  const s = structuredClone(berlinEtw2Zi);
  mutate(s);
  return parseScenario(s);
}

const base = scenario();
const expected = (s: ScenarioInput = base): MarketYear[] =>
  marketYearsFromPaths(expectedMarketPath(s.simulation), 0, s.simulation.startYear);
const flat = (years: number, o: Partial<MarketYear> = {}): MarketYear[] =>
  Array.from({ length: years }, (_, t) => ({
    calendarYear: 2027 + t,
    interestRate: 0.03,
    inflation: 0.02,
    marketRentGrowth: 0.02,
    priceMultiple: 25,
    cpiIndex: 1.02 ** (t + 1),
    rentIndex: 1.02 ** (t + 1),
    ...o,
  }));
const run = (ctx: PathContext = {}, s: ScenarioInput = base, m: MarketYear[] = expected(s)) =>
  simulatePath(s, m, ctx);

describe('helpers', () => {
  it('marketYearsFromPaths extracts one path and checks the range', () => {
    const mp = simulateMarketPaths(base.simulation, { paths: 3 });
    const m = marketYearsFromPaths(mp, 2, 2027);
    expect(m).toHaveLength(30);
    expect(m[4]!.interestRate).toBe(mp.interestRate[2 * 30 + 4]);
    expect(m[4]!.calendarYear).toBe(2031);
    expect(() => marketYearsFromPaths(mp, 3, 2027)).toThrow(RangeError);
    expect(() => marketYearsFromPaths(mp, -1, 2027)).toThrow(RangeError);
  });

  it('comparative rent lags the market by a rolling 6-year mean of growth (§ 558 Abs. 2 BGB)', () => {
    const g = [0.1, 0, 0, 0, 0, 0, 0, 0.05];
    let idx = 1;
    const m = g.map((x, t) => {
      idx *= 1 + x;
      return { ...flat(8)[t]!, marketRentGrowth: x, rentIndex: idx };
    });
    const r = rentIndexPaths(m, 8);
    expect(r.market[0]).toBe(1);
    expect(r.market[1]).toBeCloseTo(1.1);
    expect(r.comparative[0]).toBe(1);
    expect(r.comparative[1]).toBeCloseTo(1.1); // mean(g1)
    expect(r.comparative[2]).toBeCloseTo(1.1 * 1.05); // mean(g1, g2)
    // Year 8: window g2..g7 (all 0) → no growth; g1 has dropped out.
    expect(r.comparative[7]).toBeCloseTo(r.comparative[6]!);
  });

  it('cost index: fixed vs. inflation-linked', () => {
    const m = flat(30, { inflation: 0.03 });
    const fixed = costIndexPath(base, m, 'fixed');
    const linked = costIndexPath(base, m, 'inflationLinked');
    expect(fixed[0]).toBe(1);
    expect(fixed[2]).toBeCloseTo(1.025 ** 2);
    // 3 % CPI + (2.5 % − 2 % long-run mean) = 3.5 %
    expect(linked[2]).toBeCloseTo(1.035 ** 2);
  });

  it('base income with growth, jumps and floor at 0', () => {
    const s = scenario((r) => {
      r.investor.otherTaxableIncome = {
        start: 50_000,
        growthRate: 0.1,
        jumps: [{ year: 2029, value: -5 }],
      };
    });
    const b = baseIncomePath(s);
    expect(b[0]).toBe(50_000);
    expect(b[1]).toBeCloseTo(55_000);
    expect(b[2]).toBe(0);
  });

  it('church tax rate', () => {
    expect(churchRateOf(base)).toBeNull();
    expect(churchRateOf(scenario((r) => (r.investor.churchTax = { enabled: true })))).toBe(0.09);
    expect(
      churchRateOf(
        scenario((r) => {
          r.investor.churchTax = { enabled: true };
          r.property.federalState = 'BY';
        }),
      ),
    ).toBe(0.08);
    expect(
      churchRateOf(scenario((r) => (r.investor.churchTax = { enabled: true, rate: 0.085 }))),
    ).toBe(0.085);
  });
});

describe('simulatePath – context', () => {
  const ref = run();

  it('validates and errors on short inputs', () => {
    expect(yearStatesSchema.safeParse(ref.years).success).toBe(true);
    expect(() => simulatePath(base, expected().slice(0, 5))).toThrow(RangeError);
    expect(() => run({ etfReturns: [0.05] })).toThrow(RangeError);
  });

  it('turnover events create vacancy and re-let at the (capped) market rent', () => {
    const r = run({
      leaseEvents: {
        'we-1': [{ calendarYear: 2029, turnover: true, vacancyMonths: 3, rentLossRate: 0 }],
      },
    });
    const y = r.years[2]!;
    expect(y.vacancyLoss).toBeLessThan(0);
    expect(y.rentLoss).toBe(0);
    expect(r.years[3]!.grossPotentialRent).toBeGreaterThan(ref.years[3]!.grossPotentialRent);
  });

  it('idiosyncratic special levies: cash out, deductible unless flagged', () => {
    const r = run({
      specialLevies: [
        { calendarYear: 2028, amount: 3_000 },
        { calendarYear: 2029, amount: 2_000, deductible: false },
        { calendarYear: 2090, amount: 1 },
      ],
    });
    expect(r.years[1]!.specialLevies).toBeCloseTo(-3_000);
    expect(r.years[1]!.rentalIncomeTaxable).toBeCloseTo(ref.years[1]!.rentalIncomeTaxable - 3_000);
    expect(r.years[2]!.specialLevies).toBeCloseTo(-2_000);
    expect(r.years[2]!.rentalIncomeTaxable).toBeCloseTo(ref.years[2]!.rentalIncomeTaxable);
    expect(r.years[2]!.cashFlowBeforeTax).toBeCloseTo(ref.years[2]!.cashFlowBeforeTax - 2_000);
  });

  it('insufficient WEG reserve → Sonderumlage for the shortfall (not deductible again)', () => {
    const s = scenario((r) => {
      r.operatingCosts.maintenanceReserveContribution = 0;
    });
    const r = run({ costIndexMode: 'fixed' }, s);
    const y = r.years[4]!; // heating renewal 2031 financed by the reserve
    const heating = 120 * 62 * 0.028 * 1.025 ** 4; // own share × cost index
    expect(y.specialLevies).toBeCloseTo(-heating, 6);
    expect(y.wegReserveBalance).toBe(0);
    const r2 = run({ initialWegReserveBalance: 10_000, costIndexMode: 'fixed' }, s);
    expect(r2.years[4]!.specialLevies).toBe(0);
    expect(r2.years[4]!.wegReserveBalance).toBeCloseTo(10_000 - heating, 6);
    expect(r2.years[4]!.rentalIncomeTaxable).toBeCloseTo(y.rentalIncomeTaxable);
  });

  it('decisions: special repayment, refinancing rate, modernization, relet discount, early sale', () => {
    const sp = run({ decisions: { specialRepayment: () => 5_000 } });
    expect(sp.years[0]!.specialRepayment).toBeCloseTo(-5_000);
    expect(sp.years[0]!.outstandingDebt).toBeCloseTo(ref.years[0]!.outstandingDebt - 5_000);

    const refi = run({ decisions: { followUpRate: (cy) => (cy === 2037 ? 0.01 : undefined) } });
    expect(refi.years[11]!.interest).toBeGreaterThan(ref.years[11]!.interest); // smaller (negative) amount

    const mod = run({
      decisions: { modernizations: { 'we-1': [{ date: '2030-03-01', cost: 10_000 }] } },
    });
    expect(mod.years[3]!.capexCapitalized).toBeCloseTo(-10_000);
    expect(mod.years[3]!.capexCashOut).toBeCloseTo(-10_000);
    expect(mod.years[5]!.grossPotentialRent).toBeGreaterThan(ref.years[5]!.grossPotentialRent);
    expect(mod.years[5]!.depreciation).toBeLessThan(ref.years[5]!.depreciation);
    const zero = run({
      decisions: { modernizations: { 'we-1': [{ date: '2030-03-01', cost: 0 }] } },
    });
    expect(zero.years[3]!.capexCapitalized).toBe(0);

    const ev = {
      'we-1': [{ calendarYear: 2029, turnover: true, vacancyMonths: 0, rentLossRate: 0 }],
    };
    const full = run({ leaseEvents: ev });
    const disc = run({ leaseEvents: ev, decisions: { reletDiscount: () => 0.1 } });
    expect(disc.years[3]!.grossPotentialRent).toBeLessThan(full.years[3]!.grossPotentialRent);

    const sold = run({ decisions: { sellAtEndOfYear: (cy) => cy === 2031 } });
    expect(sold.summary.exitYear).toBe(5);
    expect(sold.years).toHaveLength(5);
    expect(sold.years[4]!.netSaleProceedsAfterTax).toBeCloseTo(
      sold.summary.netSaleProceedsAfterTax,
    );
    const never = run({ decisions: { sellAtEndOfYear: () => false } });
    expect(never.summary.exitYear).toBe(15);
  });

  it("'multiple' valuation follows M_t / M_0 × annual rent", () => {
    const s = scenario((r) => (r.exit.valuation = { mode: 'multiple', multiple: 25 }));
    const m = flat(30).map((y, t) => ({ ...y, priceMultiple: t < 5 ? 25 : 20 }));
    const r = simulatePath(s, m, { initialPriceMultiple: 25 });
    const annualRent0 = r.years[0]!.marketValue / 25;
    expect(annualRent0).toBeCloseTo(12 * 669.6, 6); // contract rent at year end × 12
    expect(r.years[5]!.marketValue / r.years[4]!.marketValue).toBeLessThan(0.85);
  });

  it('exit matrix IRR switch and stochastic paths', () => {
    const noIrr = run({ exitMatrixIrr: false });
    expect(noIrr.summary.exitMatrix.every((e) => e.irr === null && e.equityMultiple === null)).toBe(
      true,
    );
    expect(noIrr.summary.irrAfterTax).toBeCloseTo(ref.summary.irrAfterTax!, 10);
    expect(noIrr.summary.equityMultiple).toBeCloseTo(ref.summary.equityMultiple!, 10);

    const s = scenario((r) => {
      r.financing.followUp = { mode: 'model', bankMargin: 0.008 };
    });
    const mp = simulateMarketPaths(s.simulation, { paths: 4 });
    for (let p = 0; p < 4; p++) {
      const r = simulatePath(s, marketYearsFromPaths(mp, p, 2027), {
        etfReturns: Array.from({ length: 30 }, (_, t) => 0.07 + 0.1 * Math.sin(t + p)),
      });
      expect(yearStatesSchema.safeParse(r.years).success).toBe(true);
    }
  });

  it('over-financing: negative equity0 is reported as ETF shortfall', () => {
    const s = scenario((r) => {
      r.financing.tranches[0]!.principal = 300_000;
    });
    const r = run({}, s);
    expect(r.summary.equity0).toBeLessThan(0);
    expect(r.summary.etfShortfall).toBeGreaterThanOrEqual(-r.summary.equity0);
  });

  it('handover after the start year: no flows before the handover', () => {
    const s = scenario((r) => {
      r.purchase.contractDate = '2027-03-01';
      r.purchase.handoverDate = '2027-07-01';
    });
    const r = run({}, s);
    expect(r.years[0]!.operatingCosts).toBeCloseTo(-1_750 / 2);
    expect(yearStatesSchema.safeParse(r.years).success).toBe(true);
  });
});
