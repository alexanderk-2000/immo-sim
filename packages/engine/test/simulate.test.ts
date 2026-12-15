import { describe, expect, it } from 'vitest';
import { amortizeFinancing } from '../src/finance/loan';
import { berlinEtw2Zi } from '../src/fixtures/berlin-etw-2zi';
import { parseScenario, type ScenarioInputRaw } from '../src/schema/input';
import { yearStateSchema, type YearState } from '../src/schema/output';
import { simulateDeterministic, simulateDeterministicDetailed } from '../src/simulate';
import { computeAcquisitionCosts } from '../src/tax/acquisition';
import { totalTax } from '../src/tax/income';

function variant(mutate: (s: ScenarioInputRaw) => void): ScenarioInputRaw {
  const s = structuredClone(berlinEtw2Zi);
  mutate(s);
  return s;
}

const close = (a: number, b: number, eps = 1e-6) => expect(Math.abs(a - b)).toBeLessThan(eps);

function checkIdentities(years: YearState[]): void {
  let cum = 0;
  for (const y of years) {
    expect(yearStateSchema.safeParse(y).success).toBe(true);
    close(y.effectiveRent, y.grossPotentialRent + y.vacancyLoss + y.rentLoss);
    close(y.netOperatingIncome, y.effectiveRent + y.operatingCosts);
    close(
      y.cashFlowBeforeTax,
      y.netOperatingIncome +
        y.interest +
        y.commitmentFees +
        y.scheduledRepayment +
        y.specialRepayment +
        y.capexCashOut! +
        y.specialLevies!,
    );
    close(y.cashFlowAfterTax, y.cashFlowBeforeTax + y.taxEffect);
    cum += y.cashFlowAfterTax;
    close(y.cumulativeLiquidity, cum, 1e-4);
    close(y.netWorth, y.marketValue - y.outstandingDebt);
    if (y.ltv !== null) close(y.ltv, y.outstandingDebt / y.marketValue);
    // § 21 EStG: deductible items (reserve contribution and repayments are not Werbungskosten).
    close(
      y.rentalIncomeTaxable,
      y.effectiveRent +
        (y.operatingCosts - y.maintenanceReserveContribution!) +
        y.interest +
        y.commitmentFees +
        y.depreciation +
        y.capexImmediatelyDeductible +
        y.capexDistributedDeduction +
        y.specialLevies!,
      1e-4,
    );
  }
}

describe('simulateDeterministic – Berlin-ETW fixture', () => {
  const input = parseScenario(berlinEtw2Zi);
  const res = simulateDeterministicDetailed(berlinEtw2Zi);
  const years = res.years;
  const y1 = years[0]!;

  it('returns one valid YearState per holding year and satisfies all identities', () => {
    expect(years).toHaveLength(15);
    expect(years.map((y) => y.calendarYear)).toEqual(
      Array.from({ length: 15 }, (_, i) => 2027 + i),
    );
    checkIdentities(years);
    expect(simulateDeterministic(berlinEtw2Zi)).toEqual(years);
  });

  it('debt matches the loan module', () => {
    const loan = amortizeFinancing(input.financing, {
      startYear: 2027,
      years: 30,
      handoverDate: '2027-01-01',
      followUpRate: () => 0.04,
    }).total;
    years.forEach((y, i) => {
      close(y.outstandingDebt, loan[i]!.closingBalance);
      close(-y.interest, loan[i]!.interest);
      close(-y.scheduledRepayment, loan[i]!.scheduledRepayment);
    });
  });

  it('year 1 by hand: rent, costs, interest, AfA, tax', () => {
    // Rent: 620 €/month; Kappungsgrenze base = 620 / 1.15 until 2024-06 → first § 558 increase effective 2027-06
    // (36-month window passes the last increase), to the Mietspiegel 10.80 × 62 = 669.60.
    const gross = 5 * 620 + 7 * 669.6;
    close(y1.grossPotentialRent, gross);
    const vacancy = (0.08 * 2 * gross) / 12; // expected vacancy
    close(-y1.vacancyLoss, vacancy);
    close(-y1.rentLoss, 0.02 * (gross - vacancy));
    // Running costs (35 + 30) × 12 + 5 × 62 = 1,090; reserve 55 × 12 = 660.
    close(y1.operatingCosts, -1_750);
    close(y1.maintenanceReserveContribution!, -660);
    // Annuity 230,000 × (3.65 % + 2 %) / 12, interest in arrears per month.
    let bal = 230_000;
    let interest = 0;
    const pay = (230_000 * 0.0565) / 12;
    for (let m = 0; m < 12; m++) {
      const i = (bal * 0.0365) / 12;
      interest += i;
      bal -= pay - i;
    }
    close(-y1.interest, interest);
    close(y1.outstandingDebt, bal, 1e-6);
    // AfA golden value (afa.test.ts): 172,531.848 × 2.5 % = 4,313.2962 (completion 1911, handover 1 Jan → 12/12),
    // plus inventory (3,000 + pro-rata notary/broker) / 10 years.
    const acq = computeAcquisitionCosts(input);
    close(acq.buildingBasis, 172_531.848, 1e-3);
    close(-y1.depreciation, 4_313.2962 + acq.inventoryBasis / 10, 1e-3);
    // Immediate measures (6,000 maintenance) are deductible in year 1 but paid at t = 0 (equity0).
    close(y1.capexImmediatelyDeductible, -6_000);
    close(y1.capexCashOut!, 0);
    close(res.summary.equity0, acq.total + 6_000 - 230_000);
    // Loss from letting → tax refund (positive cash effect) via the Differenzmethode.
    expect(y1.rentalIncomeTaxable).toBeLessThan(0);
    const p = { calendarYear: 2027, assessment: 'single' as const, churchRate: null };
    const expected =
      totalTax({ ...p, zvE: 72_000 }).total -
      totalTax({ ...p, zvE: 72_000 + y1.rentalIncomeTaxable }).total;
    close(y1.taxEffect, expected);
    expect(y1.taxEffect).toBeGreaterThan(4_000);
    close(y1.marketValue, 242_000 * 1.02);
  });

  it('component renewals: own bathrooms in 2032 are cash out, reserve-financed heating is not', () => {
    const y2032 = years[5]!;
    close(-y2032.capexCashOut!, 250 * 62 * 1.025 ** 5, 1e-6);
    const y2031 = years[4]!;
    expect(y2031.capexCashOut).toBe(0);
    expect(y2031.capexImmediatelyDeductible).toBeLessThan(0); // heating, deductible when the WEG spends it
    expect(y2031.specialLevies).toBe(0); // reserve suffices
  });

  it('summary is consistent', () => {
    const s = res.summary;
    expect(s.exitYear).toBe(15);
    expect(s.exitMatrix).toHaveLength(30);
    const last = years[14]!;
    close(s.terminalWealthProperty, last.netSaleProceedsAfterTax!);
    close(s.minCumulativeLiquidity, Math.min(...years.map((y) => y.cumulativeLiquidity)));
    close(s.maxShortfall, Math.max(0, ...years.map((y) => -y.cashFlowAfterTax)));
    close(s.dscrMin!, Math.min(...years.map((y) => y.dscr!)));
    close(s.cashOnCashYear1!, y1.cashFlowBeforeTax / s.equity0);
    expect(s.irrAfterTax).toBeGreaterThan(0);
    expect(s.equityMultiple).toBeGreaterThan(1);
    expect(s.bestExitYear).not.toBeNull();
    expect(res.etf).toHaveLength(15);
    close(s.terminalWealthEtf, s.exitMatrix[14]!.terminalWealthEtf);
    // Year 10 sale (2036-12-31) is after the 10-year period (2036-12-01) → no § 23 tax.
    expect(s.saleTax).toBe(0);
  });

  it('is deterministic (same input → deep-equal output)', () => {
    expect(simulateDeterministicDetailed(structuredClone(berlinEtw2Zi))).toEqual(res);
  });

  it('throws on invalid input', () => {
    expect(() => simulateDeterministic({ foo: 1 })).toThrow();
  });
});

describe('§ 23 EStG – holding 9 vs. 11 years (golden behaviour)', () => {
  const at = (h: number) =>
    simulateDeterministicDetailed(variant((s) => (s.exit.holdingPeriod = h)));
  it('sale within 10 years is taxed, after 10 years not', () => {
    const r9 = at(9);
    const r11 = at(11);
    expect(r9.years).toHaveLength(9);
    expect(r11.years).toHaveLength(11);
    expect(r9.summary.saleTax).toBeGreaterThan(0);
    expect(r9.years[8]!.saleTax).toBeLessThan(0);
    expect(r9.summary.exitMatrix[8]!.withinSpeculationPeriod).toBe(true);
    expect(r11.summary.saleTax).toBe(0);
    expect(r11.years[10]!.saleTax).toBe(0);
    expect(r11.summary.exitMatrix[10]!.withinSpeculationPeriod).toBe(false);
    // Sale tax ≈ marginal rate × taxable gain; gain = price − costs − (AK − AfA).
    const row = r9.summary.exitMatrix[8]!;
    expect(row.saleTax / row.saleGain).toBeGreaterThan(0.3);
    expect(row.saleTax / row.saleGain).toBeLessThan(0.48);
    // Operations unchanged by the exit year.
    expect(r9.years.slice(0, 8)).toEqual(r11.years.slice(0, 8));
  });
});

describe('variants', () => {
  it('MFH with 3 units', () => {
    const raw = variant((s) => {
      s.property.kind = 'MFH';
      s.property.livingArea = 200;
      const base = s.property.units[0]!;
      s.property.units = [
        { ...structuredClone(base), id: 'a', label: 'EG', livingArea: 60 },
        {
          ...structuredClone(base),
          id: 'b',
          label: '1. OG',
          livingArea: 70,
          lease: {
            ...structuredClone(base.lease),
            contract: { type: 'index' },
            currentMonthlyColdRent: 800,
          },
        },
        {
          ...structuredClone(base),
          id: 'c',
          label: '2. OG',
          livingArea: 70,
          lease: {
            ...structuredClone(base.lease),
            currentMonthlyColdRent: 750,
            contract: { type: 'graduated', steps: [{ from: '2028-01-01', monthlyColdRent: 800 }] },
          },
        },
      ];
      s.property.land = { mode: 'share', landValueShare: 0.3 };
      s.property.components = s.property.components.map((c) => ({
        ...c,
        costShare: 1,
        paidFromWegReserve: false,
      }));
      s.operatingCosts.maintenanceReserveContribution = 0;
      s.purchase.price = 700_000;
      s.financing.tranches[0]!.principal = 600_000;
    });
    const res = simulateDeterministicDetailed(raw);
    checkIdentities(res.years);
    expect(res.years[0]!.grossPotentialRent).toBeGreaterThan(12 * (620 + 800 + 750) * 0.99);
    expect(res.years[1]!.grossPotentialRent).toBeGreaterThan(res.years[0]!.grossPotentialRent);
  });

  it('KfW tranche with repayment grant', () => {
    const raw = variant((s) => {
      s.financing.tranches[0]!.principal = 130_000;
      s.financing.tranches.push({
        type: 'kfw',
        id: 'kfw-261',
        principal: 100_000,
        interestRate: 0.0201,
        fixedRatePeriodYears: 10,
        termYears: 30,
        repaymentFreeYears: 2,
        repaymentGrantRate: 0.15,
        repaymentGrantAfterMonths: 18,
      });
    });
    const res = simulateDeterministicDetailed(raw);
    checkIdentities(res.years);
    const grantYear = res.years.find((y) => y.repaymentGrant > 0)!;
    expect(grantYear.calendarYear).toBe(2028);
    close(grantYear.repaymentGrant, 15_000);
    const loan = amortizeFinancing(parseScenario(raw).financing, {
      startYear: 2027,
      years: 30,
      handoverDate: '2027-01-01',
      followUpRate: () => 0.04,
    }).total;
    res.years.forEach((y, i) => close(y.outstandingDebt, loan[i]!.closingBalance));
  });

  it("'optimal' holding period sells in the best exit year", () => {
    const res = simulateDeterministicDetailed(variant((s) => (s.exit.holdingPeriod = 'optimal')));
    const s = res.summary;
    expect(s.exitYear).toBe(s.bestExitYear);
    expect(res.years).toHaveLength(s.exitYear);
    const best = Math.max(...s.exitMatrix.map((r) => r.advantageAtHorizon));
    expect(s.exitMatrix[s.exitYear - 1]!.advantageAtHorizon).toBe(best);
  });

  it('multiple valuation, model follow-up rate, church tax, joint assessment', () => {
    const raw = variant((s) => {
      s.exit.valuation = { mode: 'multiple', multiple: 30 };
      s.financing.followUp = { mode: 'model', bankMargin: 0.01 };
      s.investor.churchTax = { enabled: true };
      s.investor.assessment = 'joint';
      s.exit.holdingPeriod = 20;
    });
    const res = simulateDeterministicDetailed(raw);
    checkIdentities(res.years);
    const y11 = res.years[10]!;
    // Expected market rate in 2037 + 1 % margin applies after the 10-year fixed period.
    expect(-y11.interest / res.years[9]!.outstandingDebt).toBeGreaterThan(0.04);
    expect(res.years[0]!.marketValue).toBeGreaterThan(20 * 12 * 620);
  });
});
