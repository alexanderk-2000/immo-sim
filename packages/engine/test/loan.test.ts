import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { berlinEtw2Zi } from '../src/fixtures/berlin-etw-2zi';
import {
  amortizeFinancing,
  amortizeTranche,
  type LoanOptions,
  type LoanYear,
} from '../src/finance/loan';
import { trancheSchema, type ScenarioInput, type Tranche } from '../src/schema/input';

const annuity = (p: Partial<Tranche> & Record<string, unknown> = {}): Tranche =>
  trancheSchema.parse({
    type: 'annuity',
    id: 'a',
    principal: 100_000,
    interestRate: 0.03,
    fixedRatePeriodYears: 10,
    initialRepaymentRate: 0.02,
    ...p,
  });
const bullet = (p: Record<string, unknown> = {}): Tranche =>
  trancheSchema.parse({
    type: 'bullet',
    id: 'b',
    principal: 100_000,
    interestRate: 0.04,
    fixedRatePeriodYears: 10,
    termYears: 5,
    ...p,
  });
const kfw = (p: Record<string, unknown> = {}): Tranche =>
  trancheSchema.parse({
    type: 'kfw',
    id: 'k',
    principal: 100_000,
    interestRate: 0.02,
    fixedRatePeriodYears: 10,
    termYears: 10,
    repaymentFreeYears: 2,
    ...p,
  });

const baseOpts = (p: Partial<LoanOptions> = {}): LoanOptions => ({
  startYear: 2027,
  years: 15,
  handoverDate: '2027-01-01',
  followUpRate: () => 0.05,
  followUpFixedRatePeriodYears: 10,
  ...p,
});

/** Closed-form annuity balance after n monthly payments A at monthly rate i: B·qⁿ − A·(qⁿ − 1)/i. */
const balanceAfter = (b: number, annualRate: number, a: number, n: number) => {
  const i = annualRate / 12;
  const q = (1 + i) ** n;
  return b * q - (a * (q - 1)) / i;
};

const y = (s: LoanYear[], k: number) => s[k]!;
const sum = (s: LoanYear[], f: (l: LoanYear) => number) => s.reduce((acc, l) => acc + f(l), 0);

describe('amortizeTranche – annuity', () => {
  it('golden: 100,000 € at 3 % with 2 % initial repayment', () => {
    // Monthly payment A = 100,000 × (0.03 + 0.02) / 12 = 416.666… €
    // Monthly rate i = 0.0025; q¹² = 1.0025¹² = 1.030415957
    // Balance after 12 payments = 100,000 × 1.030415957 − 416.6667 × (1.030415957 − 1)/0.0025
    //                           = 103,041.5957 − 416.6667 × 12.16638277 = 103,041.5957 − 5,069.3262 = 97,972.27 €
    // Repayment year 1 = 100,000 − 97,972.27 = 2,027.73 €; interest = 12 × 416.6667 − 2,027.73 = 2,972.27 €
    // First month: interest 250.00, repayment 166.67.
    const s = amortizeTranche(annuity(), baseOpts());
    const y1 = y(s, 0);
    expect(y1.calendarYear).toBe(2027);
    expect(y1.openingBalance).toBe(0);
    expect(y1.disbursed).toBe(100_000);
    expect(y1.closingBalance).toBeCloseTo(97_972.27, 2);
    expect(Math.abs(y1.closingBalance - 97_972.2695)).toBeLessThan(0.01);
    expect(Math.abs(y1.scheduledRepayment - 2_027.7305)).toBeLessThan(0.01);
    expect(Math.abs(y1.interest - 2_972.2695)).toBeLessThan(0.01);
    expect(y1.interest + y1.scheduledRepayment).toBeCloseTo(5_000, 8);
    expect(y1.nominalRate).toBe(0.03);
    expect(y1.fixedRateEndedThisYear).toBe(false);
    expect(y(s, 1).openingBalance).toBe(y1.closingBalance);
    expect(
      Math.abs(y(s, 1).closingBalance - balanceAfter(100_000, 0.03, 416.6666666666667, 24)),
    ).toBeLessThan(0.01);
    const one = amortizeTranche(annuity(), baseOpts({ years: 1, handoverDate: '2027-01-01' }));
    expect(one).toHaveLength(1);
  });

  it('partial first year: handover 2027-07-01 → 6 instalments', () => {
    // Balance after 6 payments = 100,000 × 1.0025⁶ − 416.6667 × (1.0025⁶ − 1)/0.0025 = 98,993.73 €
    const s = amortizeTranche(annuity(), baseOpts({ handoverDate: '2027-07-01' }));
    const y1 = y(s, 0);
    expect(Math.abs(y1.closingBalance - 98_993.7291)).toBeLessThan(0.01);
    expect(y1.interest + y1.scheduledRepayment).toBeCloseTo(6 * 416.6666667, 4);
    // Fixed period ends 2037-07 → refix flagged in 2037.
    expect(s.findIndex((l) => l.fixedRateEndedThisYear)).toBe(10);
  });

  it('refix after 10 years keeps the instalment if it covers interest + 1 %', () => {
    const a = 416.6666666666667;
    const s = amortizeTranche(
      annuity(),
      baseOpts({ followUpRate: (cy, id) => (cy === 2037 && id === 'a' ? 0.05 : NaN) }),
    );
    const b10 = balanceAfter(100_000, 0.03, a, 120);
    expect(Math.abs(y(s, 9).closingBalance - b10)).toBeLessThan(0.01);
    expect(y(s, 9).nominalRate).toBe(0.03);
    expect(y(s, 9).fixedRateEndedThisYear).toBe(false);
    expect(y(s, 10).fixedRateEndedThisYear).toBe(true);
    expect(y(s, 10).nominalRate).toBe(0.05);
    // b10 ≈ 76,7xx € → 1 %-floor instalment b10 × 6 % / 12 ≈ 384 € < 416.67 € → instalment kept.
    expect(Math.abs(y(s, 10).closingBalance - balanceAfter(b10, 0.05, a, 12))).toBeLessThan(0.01);
    expect(y(s, 10).interest + y(s, 10).scheduledRepayment).toBeCloseTo(12 * a, 6);
    expect(s.filter((l) => l.fixedRateEndedThisYear)).toHaveLength(1);
  });

  it('refix raises the instalment to interest + 1 % if needed', () => {
    const s = amortizeTranche(annuity(), baseOpts({ followUpRate: () => 0.09 }));
    const b10 = y(s, 9).closingBalance;
    const a2 = (b10 * 0.1) / 12;
    expect(Math.abs(y(s, 10).closingBalance - balanceAfter(b10, 0.09, a2, 12))).toBeLessThan(0.01);
  });

  it('refix uses followUpRepaymentRate when given', () => {
    const s = amortizeTranche(annuity(), baseOpts({ followUpRepaymentRate: 0.03 }));
    const b10 = y(s, 9).closingBalance;
    const a2 = (b10 * 0.08) / 12;
    expect(Math.abs(y(s, 10).closingBalance - balanceAfter(b10, 0.05, a2, 12))).toBeLessThan(0.01);
    expect(y(s, 10).interest + y(s, 10).scheduledRepayment).toBeCloseTo(12 * a2, 6);
  });

  it('repeated refixes every followUpFixedRatePeriodYears', () => {
    const calls: number[] = [];
    const s = amortizeTranche(
      annuity({ fixedRatePeriodYears: 5, initialRepaymentRate: 0.01 }),
      baseOpts({
        years: 20,
        followUpFixedRatePeriodYears: 5,
        followUpRate: (cy) => (calls.push(cy), 0.04),
      }),
    );
    expect(calls).toEqual([2032, 2037, 2042]);
    expect(s.filter((l) => l.fixedRateEndedThisYear).map((l) => l.calendarYear)).toEqual([
      2032, 2037, 2042,
    ]);
  });

  it('final payoff month: payment never exceeds balance + interest, balance ends at 0', () => {
    const s = amortizeTranche(
      annuity({ initialRepaymentRate: 0.1 }),
      baseOpts({ years: 12, followUpRate: () => 0.03 }),
    );
    const last = s.findIndex((l) => l.closingBalance === 0);
    expect(last).toBeGreaterThan(5);
    expect(sum(s, (l) => l.scheduledRepayment)).toBeCloseTo(100_000, 6);
    expect(y(s, last).interest + y(s, last).scheduledRepayment).toBeLessThan(
      (12 * (100_000 * 0.13)) / 12,
    );
    expect(y(s, last).nominalRate).toBe(0);
    expect(y(s, last + 1)).toMatchObject({
      interest: 0,
      scheduledRepayment: 0,
      openingBalance: 0,
      closingBalance: 0,
    });
  });

  it('zero interest rate amortizes linearly', () => {
    const s = amortizeTranche(annuity({ interestRate: 0 }), baseOpts({ years: 2 }));
    expect(y(s, 0).interest).toBe(0);
    expect(y(s, 0).scheduledRepayment).toBeCloseTo(2_000, 8);
  });

  it('special repayment is capped at the right (5 % of principal) and the balance; instalment unchanged', () => {
    const t = annuity({ specialRepaymentRightRate: 0.05 });
    const s = amortizeTranche(
      t,
      baseOpts({
        years: 3,
        specialRepayment: (cy) => (cy === 2027 ? 20_000 : cy === 2028 ? 1_000 : -5),
      }),
    );
    expect(y(s, 0).specialRepayment).toBe(5_000);
    expect(y(s, 1).specialRepayment).toBe(1_000);
    expect(y(s, 2).specialRepayment).toBe(0);
    expect(y(s, 0).closingBalance).toBeCloseTo(97_972.2695 - 5_000, 3);
    // Instalment stays 416.67 → shorter term.
    expect(y(s, 1).interest + y(s, 1).scheduledRepayment).toBeCloseTo(5_000, 6);
    const noRight = amortizeTranche(
      annuity(),
      baseOpts({ years: 1, specialRepayment: () => 10_000 }),
    );
    expect(y(noRight, 0).specialRepayment).toBe(0);
    const capped = amortizeTranche(
      annuity({ principal: 10_000, specialRepaymentRightRate: 1, initialRepaymentRate: 0.2 }),
      baseOpts({ years: 3, specialRepayment: () => 1e9 }),
    );
    expect(y(capped, 0).specialRepayment).toBeCloseTo(10_000 - y(capped, 0).scheduledRepayment, 8);
    expect(y(capped, 0).closingBalance).toBe(0);
    expect(y(capped, 1).specialRepayment).toBe(0);
  });

  it('disbursement schedule with commitment fees (free months counted from handover)', () => {
    // Principal 300,000; 100k on 2027-01, 2027-07, 2028-01; fee 0.25 %/month; 3 free months from handover 2027-01.
    // Fees 2027: Apr–Jun 200,000 × 0.25 % × 3 = 1,500; Jul–Dec 100,000 × 0.25 % × 6 = 1,500 → 3,000.
    // Interest 2027 (interest only): 100,000 × 0.25 % × 6 + 200,000 × 0.25 % × 6 = 1,500 + 3,000 = 4,500.
    // From 2028-01: annuity 300,000 × 5 % / 12 = 1,250 €.
    const t = annuity({
      principal: 300_000,
      commitmentFeeRateMonthly: 0.0025,
      commitmentFreeMonths: 3,
      disbursements: [
        { date: '2027-07-01', amount: 100_000 },
        { date: '2027-01-15', amount: 100_000 },
        { date: '2028-01-01', amount: 100_000 },
      ],
    });
    const s = amortizeTranche(t, baseOpts({ years: 3 }));
    expect(y(s, 0)).toMatchObject({
      disbursed: 200_000,
      scheduledRepayment: 0,
      closingBalance: 200_000,
    });
    expect(y(s, 0).commitmentFees).toBeCloseTo(3_000, 8);
    expect(y(s, 0).interest).toBeCloseTo(4_500, 8);
    expect(y(s, 1).commitmentFees).toBe(0);
    expect(y(s, 1).disbursed).toBe(100_000);
    expect(Math.abs(y(s, 1).closingBalance - balanceAfter(300_000, 0.03, 1_250, 12))).toBeLessThan(
      0.01,
    );
  });

  it('disbursements before the start year are folded into year 1', () => {
    const t = annuity({ disbursements: [{ date: '2026-11-01', amount: 100_000 }] });
    const s = amortizeTranche(t, baseOpts({ years: 2, handoverDate: '2027-01-01' }));
    expect(y(s, 0).openingBalance).toBe(0);
    expect(y(s, 0).disbursed).toBe(100_000);
    expect(
      Math.abs(y(s, 0).closingBalance - balanceAfter(100_000, 0.03, 416.6666666666667, 14)),
    ).toBeLessThan(0.01);
  });

  it('years = 0 yields an empty schedule', () => {
    expect(amortizeTranche(annuity(), baseOpts({ years: 0 }))).toEqual([]);
  });
});

describe('amortizeTranche – bullet', () => {
  it('interest only, full repayment at the end of the term', () => {
    const s = amortizeTranche(bullet(), baseOpts({ years: 7 }));
    for (let k = 0; k < 5; k++) expect(y(s, k).interest).toBeCloseTo(4_000, 8);
    expect(
      s.slice(0, 4).every((l) => l.scheduledRepayment === 0 && l.closingBalance === 100_000),
    ).toBe(true);
    expect(y(s, 4)).toMatchObject({
      calendarYear: 2031,
      scheduledRepayment: 100_000,
      closingBalance: 0,
      nominalRate: 0,
    });
    expect(y(s, 5).interest).toBe(0);
  });

  it('refix within the term changes the rate but stays interest-only; special repayments reduce interest', () => {
    const s = amortizeTranche(
      bullet({ fixedRatePeriodYears: 2, specialRepaymentRightRate: 0.1 }),
      baseOpts({ years: 5, followUpRate: () => 0.06, specialRepayment: () => 10_000 }),
    );
    expect(y(s, 2).fixedRateEndedThisYear).toBe(true);
    expect(y(s, 2).interest).toBeCloseTo(80_000 * 0.06, 8);
    expect(y(s, 4).scheduledRepayment).toBeCloseTo(60_000, 8);
    expect(sum(s, (l) => l.scheduledRepayment + l.specialRepayment)).toBeCloseTo(100_000, 8);
  });
});

describe('amortizeTranche – KfW', () => {
  it('2 repayment-free years, 15 % grant after 12 months, repaid exactly at term end', () => {
    // Year 1: interest only 100,000 × 2 % = 2,000.
    // Grant 15,000 credited at the start of month 13 → year 2 interest 85,000 × 2 % = 1,700.
    // From 2029-01: level instalment on 85,000 over 96 months at 2 %.
    const s = amortizeTranche(
      kfw({ repaymentGrantRate: 0.15, repaymentGrantAfterMonths: 12 }),
      baseOpts({ years: 12 }),
    );
    expect(y(s, 0).interest).toBeCloseTo(2_000, 8);
    expect(y(s, 0).scheduledRepayment).toBe(0);
    expect(y(s, 1).repaymentGrant).toBe(15_000);
    expect(y(s, 1).interest).toBeCloseTo(1_700, 8);
    expect(y(s, 1).closingBalance).toBe(85_000);
    const i = 0.02 / 12;
    const a = (85_000 * i) / (1 - (1 + i) ** -96);
    expect(y(s, 2).interest + y(s, 2).scheduledRepayment).toBeCloseTo(12 * a, 6);
    expect(y(s, 9).closingBalance).toBe(0);
    expect(y(s, 9).scheduledRepayment).toBeGreaterThan(0);
    expect(y(s, 10).scheduledRepayment).toBe(0);
    expect(sum(s, (l) => l.scheduledRepayment) + sum(s, (l) => l.repaymentGrant)).toBeCloseTo(
      100_000,
      6,
    );
    expect(sum(s, (l) => l.interest + l.scheduledRepayment)).toBeLessThan(100_000);
  });

  it('grant during the repayment phase re-levels the instalment; refix re-levels over the remaining term', () => {
    const s = amortizeTranche(
      kfw({
        repaymentFreeYears: 0,
        termYears: 20,
        fixedRatePeriodYears: 10,
        repaymentGrantRate: 0.1,
        repaymentGrantAfterMonths: 30,
      }),
      baseOpts({ years: 25, followUpRate: () => 0.05 }),
    );
    expect(y(s, 2).repaymentGrant).toBe(10_000);
    expect(y(s, 10).fixedRateEndedThisYear).toBe(true);
    expect(y(s, 19).closingBalance).toBe(0);
    expect(y(s, 18).closingBalance).toBeGreaterThan(0);
    // After refix: level instalment → year 11 and 12 instalment totals equal.
    expect(y(s, 10).interest + y(s, 10).scheduledRepayment).toBeCloseTo(
      y(s, 11).interest + y(s, 11).scheduledRepayment,
      6,
    );
  });

  it('term not longer than the free years → bullet-like repayment at term end', () => {
    const s = amortizeTranche(kfw({ termYears: 4, repaymentFreeYears: 5 }), baseOpts({ years: 6 }));
    expect(y(s, 3).scheduledRepayment).toBe(100_000);
    expect(s.slice(0, 3).every((l) => l.scheduledRepayment === 0)).toBe(true);
  });

  it('zero-rate KfW repays linearly', () => {
    const s = amortizeTranche(
      kfw({ interestRate: 0, repaymentFreeYears: 0 }),
      baseOpts({ years: 10 }),
    );
    expect(y(s, 0).scheduledRepayment).toBeCloseTo(10_000, 8);
    expect(y(s, 9).closingBalance).toBe(0);
  });
});

describe('amortizeFinancing', () => {
  const fin = (p: Partial<ScenarioInput['financing']> = {}): ScenarioInput['financing'] => ({
    tranches: [annuity({ id: 'bank' }), kfw({ id: 'kfw', interestRate: 0.01 })],
    followUp: { mode: 'fixed', interestRate: 0.05 },
    followUpFixedRatePeriodYears: 10,
    ...p,
  });
  const fOpts = {
    startYear: 2027,
    years: 15,
    handoverDate: '2027-01-01',
    followUpRate: () => 0.05,
  };

  it('sums tranches per year and weights the rate by balance', () => {
    const { byTranche, total } = amortizeFinancing(fin(), fOpts);
    expect(Object.keys(byTranche)).toEqual(['bank', 'kfw']);
    const b = byTranche.bank!;
    const k = byTranche.kfw!;
    total.forEach((t, i) => {
      const keys = [
        'openingBalance',
        'closingBalance',
        'interest',
        'scheduledRepayment',
        'specialRepayment',
        'commitmentFees',
        'repaymentGrant',
        'disbursed',
      ] as const;
      for (const key of keys) expect(t[key]).toBeCloseTo(b[i]![key] + k[i]![key], 6);
      expect(t.fixedRateEndedThisYear).toBe(
        b[i]!.fixedRateEndedThisYear || k[i]!.fixedRateEndedThisYear,
      );
    });
    const t0 = total[0]!;
    expect(t0.nominalRate).toBeCloseTo(
      (b[0]!.closingBalance * 0.03 + k[0]!.closingBalance * 0.01) / t0.closingBalance,
      12,
    );
    expect(total[10]!.fixedRateEndedThisYear).toBe(true);
    expect(total[12]!.closingBalance).toBeGreaterThan(0);
  });

  it('passes the financing follow-up settings to the tranches', () => {
    const f = fin({ tranches: [annuity({ id: 'bank' })], followUpRepaymentRate: 0.04 });
    const { byTranche } = amortizeFinancing(f, fOpts);
    const direct = amortizeTranche(
      annuity({ id: 'bank' }),
      baseOpts({ followUpRepaymentRate: 0.04 }),
    );
    expect(byTranche.bank).toEqual(direct);
  });

  it('total rate is 0 once everything is repaid', () => {
    const { total } = amortizeFinancing(fin({ tranches: [bullet({ id: 'x' })] }), fOpts);
    expect(total[6]!.nominalRate).toBe(0);
  });

  it('rejects duplicate tranche ids', () => {
    expect(() => amortizeFinancing(fin({ tranches: [annuity(), annuity()] }), fOpts)).toThrow(
      /Duplicate/,
    );
  });

  it('works on the Berlin fixture', () => {
    // 230,000 € at 3.65 % with 2 % → instalment 1,082.92 €; balance after 10 years 174,583.71 €.
    const f = {
      ...berlinEtw2Zi.financing,
      followUpFixedRatePeriodYears: 10,
    } as ScenarioInput['financing'];
    const { total } = amortizeFinancing(f, {
      startYear: 2027,
      years: 30,
      handoverDate: '2027-01-01',
      followUpRate: () => 0.04,
    });
    expect(Math.abs(total[9]!.closingBalance - 174_583.7103)).toBeLessThan(0.01);
    expect(total[10]!.fixedRateEndedThisYear).toBe(true);
    expect(total[10]!.nominalRate).toBe(0.04);
  });
});

describe('properties', () => {
  const trancheArb: fc.Arbitrary<Tranche> = fc.oneof(
    fc
      .record({
        principal: fc.integer({ min: 1_000, max: 2_000_000 }),
        interestRate: fc.integer({ min: 0, max: 800 }).map((x) => x / 10_000),
        fixedRatePeriodYears: fc.integer({ min: 1, max: 20 }),
        initialRepaymentRate: fc.integer({ min: 150, max: 2000 }).map((x) => x / 10_000),
        specialRepaymentRightRate: fc.constantFrom(0, 0.05, 0.1),
      })
      .map((r) => annuity(r)),
    fc
      .record({
        principal: fc.integer({ min: 1_000, max: 2_000_000 }),
        interestRate: fc.integer({ min: 0, max: 800 }).map((x) => x / 10_000),
        fixedRatePeriodYears: fc.integer({ min: 1, max: 20 }),
        termYears: fc.integer({ min: 1, max: 30 }),
        specialRepaymentRightRate: fc.constantFrom(0, 0.05),
      })
      .map((r) => bullet(r)),
    fc
      .record({
        principal: fc.integer({ min: 1_000, max: 2_000_000 }),
        interestRate: fc.integer({ min: 0, max: 800 }).map((x) => x / 10_000),
        fixedRatePeriodYears: fc.integer({ min: 1, max: 20 }),
        termYears: fc.integer({ min: 4, max: 35 }),
        repaymentFreeYears: fc.integer({ min: 0, max: 5 }),
        repaymentGrantRate: fc.constantFrom(0, 0.05, 0.2),
        repaymentGrantAfterMonths: fc.integer({ min: 0, max: 60 }),
        specialRepaymentRightRate: fc.constantFrom(0, 0.05),
      })
      .map((r) => kfw(r)),
  );
  const optsArb = fc.record({
    handoverMonth: fc.integer({ min: 1, max: 12 }),
    followUp: fc.integer({ min: 0, max: 800 }).map((x) => x / 10_000),
    special: fc.integer({ min: 0, max: 50_000 }),
    followUpRepaymentRate: fc.option(fc.constantFrom(0.01, 0.02, 0.03), { nil: undefined }),
  });
  const mkOpts = (
    o: {
      handoverMonth: number;
      followUp: number;
      special: number;
      followUpRepaymentRate: number | undefined;
    },
    years: number,
  ): LoanOptions => ({
    ...baseOpts({
      years,
      handoverDate: `2027-${String(o.handoverMonth).padStart(2, '0')}-01`,
      followUpRate: (cy) => o.followUp + (cy % 3) * 0.005,
      specialRepayment: () => o.special,
    }),
    ...(o.followUpRepaymentRate !== undefined
      ? { followUpRepaymentRate: o.followUpRepaymentRate }
      : {}),
  });

  it('balance never negative and the balance identity holds every year', () => {
    fc.assert(
      fc.property(trancheArb, optsArb, (t, o) => {
        const s = amortizeTranche(t, mkOpts(o, 40));
        for (const l of s) {
          expect(l.closingBalance).toBeGreaterThanOrEqual(0);
          expect(l.interest).toBeGreaterThanOrEqual(0);
          expect(l.scheduledRepayment).toBeGreaterThanOrEqual(0);
          const expected =
            l.openingBalance +
            l.disbursed -
            l.scheduledRepayment -
            l.specialRepayment -
            l.repaymentGrant;
          expect(Math.abs(l.closingBalance - expected)).toBeLessThan(
            1e-6 * Math.max(1, t.principal),
          );
        }
      }),
    );
  });

  it('fully repaid over a long horizon: repayments + grant = disbursed', () => {
    fc.assert(
      fc.property(trancheArb, optsArb, (t, o) => {
        // Instalment kept at refix (never decreases) → guaranteed full repayment. With
        // followUpRepaymentRate the instalment is re-based on the balance and may decay geometrically.
        const s = amortizeTranche(t, mkOpts({ ...o, followUpRepaymentRate: undefined }, 100));
        expect(s[s.length - 1]!.closingBalance).toBe(0);
        const out = sum(s, (l) => l.scheduledRepayment + l.specialRepayment + l.repaymentGrant);
        expect(Math.abs(out - sum(s, (l) => l.disbursed))).toBeLessThan(1e-6 * t.principal);
        expect(sum(s, (l) => l.disbursed)).toBe(t.principal);
      }),
    );
  });

  it('is deterministic', () => {
    fc.assert(
      fc.property(trancheArb, optsArb, (t, o) => {
        expect(amortizeTranche(t, mkOpts(o, 30))).toEqual(amortizeTranche(t, mkOpts(o, 30)));
      }),
      { numRuns: 30 },
    );
  });
});
