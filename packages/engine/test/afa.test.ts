import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { DEGRESSIVE_AFA_5A } from '../src/config/tax/depreciation';
import { berlinEtw2Zi } from '../src/fixtures/berlin-etw-2zi';
import { parseScenario, type ScenarioInputRaw } from '../src/schema/input';
import { computeAcquisitionCosts, type AcquisitionCosts } from '../src/tax/acquisition';
import { depreciationEligibility, depreciationSchedule } from '../src/tax/afa';

function scenario(mutate: (s: ScenarioInputRaw) => void = () => {}) {
  const raw = structuredClone(berlinEtw2Zi);
  mutate(raw);
  return parseScenario(raw);
}

/** New build 100 m², completed 2025, bought off-plan in March 2025, handover 1 July 2025. */
function newBuild(price: number, mutate: (s: ScenarioInputRaw) => void = () => {}) {
  return scenario((s) => {
    s.property.constructionYear = 2024;
    s.property.completionYear = 2025;
    s.property.livingArea = 100;
    s.property.units[0]!.livingArea = 100;
    s.property.land = { mode: 'share', landValueShare: 0.2 };
    s.purchase.contractDate = '2025-03-01';
    s.purchase.handoverDate = '2025-07-01';
    s.purchase.price = price;
    s.purchase.transferTaxRate = 0.05;
    s.purchase.brokerRate = 0;
    s.purchase.inventoryValue = 0;
    s.simulation.startYear = 2025;
    s.simulation.horizonYears = 40;
    s.exit.holdingPeriod = 10;
    mutate(s);
  });
}

const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);

describe('depreciationSchedule – linear', () => {
  it('golden: Berlin fixture, 2.5 % for a 1911 building, full first year', () => {
    const input = scenario();
    const acq = computeAcquisitionCosts(input);
    // buildingBasis = 172,531.848 (see acquisition.test.ts); § 7 Abs. 4 Satz 1 Nr. 2 b: 2.5 %
    // → 172,531.848 × 0.025 = 4,313.2962 per year; handover 1 Jan 2027 → 12/12 in 2027.
    // Inventory 3,167.10 / 10 years = 316.71 per year.
    const rows = depreciationSchedule(input, acq, [], 30);
    expect(rows).toHaveLength(30);
    expect(rows[0]!.calendarYear).toBe(2027);
    expect(rows[0]!.building).toBeCloseTo(4_313.2962, 6);
    expect(rows[0]!.inventory).toBeCloseTo(316.71, 6);
    expect(rows[0]!.total).toBeCloseTo(4_630.0062, 6);
    expect(rows[0]!.buildingBookValue).toBeCloseTo(172_531.848 - 4_313.2962, 6);
    expect(rows[9]!.inventory).toBeCloseTo(316.71, 6);
    expect(rows[10]!.inventory).toBeCloseTo(0, 9);
    expect(rows[29]!.building).toBeCloseTo(4_313.2962, 6);
  });

  it('golden: pro rata first year (handover 15 April → 9/12)', () => {
    const input = scenario((s) => {
      s.purchase.handoverDate = '2027-04-15';
    });
    const acq = computeAcquisitionCosts(input);
    const rows = depreciationSchedule(input, acq, [], 41);
    // 4,313.2962 × 9/12 = 3,234.97215; inventory 316.71 × 9/12 = 237.5325
    expect(rows[0]!.building).toBeCloseTo(3_234.97215, 6);
    expect(rows[0]!.inventory).toBeCloseTo(237.5325, 6);
    expect(rows[1]!.building).toBeCloseTo(4_313.2962, 6);
    // 40 years of useful life end in 2067 with the remaining 3/12.
    expect(rows[40]!.building).toBeCloseTo(4_313.2962 * 0.25, 6);
    expect(rows[40]!.buildingBookValue).toBe(0);
    expect(sum(rows.map((r) => r.building))).toBeCloseTo(acq.buildingBasis, 6);
    expect(sum(rows.map((r) => r.inventory))).toBeCloseTo(acq.inventoryBasis, 6);
  });

  it('shortened useful life by expert report (§ 7 Abs. 4 Satz 2)', () => {
    const input = scenario((s) => {
      s.investor.depreciation.remainingUsefulLifeReportYears = 25;
    });
    const acq = computeAcquisitionCosts(input);
    expect(depreciationSchedule(input, acq, [], 1)[0]!.building).toBeCloseTo(
      acq.buildingBasis / 25,
      6,
    );
    const longer = scenario((s) => {
      s.investor.depreciation.remainingUsefulLifeReportYears = 60;
    });
    const elig = depreciationEligibility(longer, acq);
    expect(elig.shortenedUsefulLife).toBe(false);
    expect(elig.linearRate).toBe(0.025);
    expect(elig.warnings.join()).toMatch(/ignoriert/);
  });

  it('additions increase the basis from their year with the same rate', () => {
    const input = scenario();
    const acq = computeAcquisitionCosts(input);
    const rows = depreciationSchedule(
      input,
      acq,
      [
        { calendarYear: 2029, amount: 40_000 },
        { calendarYear: 2020, amount: 1_000 }, // before handover → treated as handover year
        { calendarYear: 2030, amount: 0 },
      ],
      30,
    );
    expect(rows[0]!.building).toBeCloseTo((acq.buildingBasis + 1_000) * 0.025, 6);
    expect(rows[2]!.building).toBeCloseTo((acq.buildingBasis + 41_000) * 0.025, 6);
  });

  it('years before the handover are zero', () => {
    const input = scenario((s) => {
      s.simulation.startYear = 2026;
      s.purchase.contractDate = '2026-01-01';
    });
    const rows = depreciationSchedule(input, computeAcquisitionCosts(input), [], 2);
    expect(rows[0]).toEqual({
      calendarYear: 2026,
      building: 0,
      inventory: 0,
      special7b: 0,
      total: 0,
      buildingBookValue: 0,
    });
    expect(rows[1]!.building).toBeGreaterThan(0);
  });

  it('handover before the start year: only window years are returned', () => {
    const input = scenario((s) => {
      s.simulation.startYear = 2029;
    });
    const rows = depreciationSchedule(input, computeAcquisitionCosts(input), [], 3);
    expect(rows.map((r) => r.calendarYear)).toEqual([2029, 2030, 2031]);
    expect(rows[0]!.buildingBookValue).toBeCloseTo(172_531.848 - 3 * 4_313.2962, 6);
  });
});

describe('depreciationSchedule – degressive § 7 Abs. 5a', () => {
  it('5 % of book value, pro rata first year, switch to remaining useful life', () => {
    const input = newBuild(500_000, (s) => {
      s.investor.depreciation.method = 'degressive_7_5a';
    });
    const acq = computeAcquisitionCosts(input);
    // RE basis 500,000 × 1.07 = 535,000; building 80 % = 428,000
    expect(acq.buildingBasis).toBeCloseTo(428_000, 6);
    const elig = depreciationEligibility(input, acq);
    expect(elig.effectiveMethod).toBe('degressive_7_5a');
    expect(elig.linearRate).toBe(0.03);
    const rows = depreciationSchedule(input, acq, [], 40);
    // 2025: 428,000 × 5 % × 6/12 = 10,700
    expect(rows[0]!.building).toBeCloseTo(10_700, 6);
    expect(rows[1]!.building).toBeCloseTo((428_000 - 10_700) * 0.05, 6);
    // Elapsed life at start of year y = y − 2025 − 0.5; remaining < 20 years first in 2039 (33.33 − 13.5 = 19.83).
    for (let i = 1; i < 14; i++) {
      expect(rows[i]!.building).toBeCloseTo(rows[i - 1]!.buildingBookValue * 0.05, 6);
    }
    const bookBeforeSwitch = rows[13]!.buildingBookValue;
    expect(rows[14]!.calendarYear).toBe(2039);
    expect(rows[14]!.building).toBeCloseTo(bookBeforeSwitch / (33.33 - 13.5), 6);
    expect(rows[14]!.building).toBeGreaterThan(bookBeforeSwitch * 0.05);
    expect(rows[15]!.building).toBeCloseTo(rows[14]!.building, 6);
    const last = rows.findIndex((r) => r.buildingBookValue === 0);
    expect(rows[last]!.calendarYear).toBe(2058);
    expect(sum(rows.map((r) => r.building))).toBeCloseTo(428_000, 6);
    expect(rows[39]!.building).toBe(0);
  });

  it('falls back to linear when not eligible (old building)', () => {
    const input = scenario((s) => {
      s.investor.depreciation.method = 'degressive_7_5a';
    });
    const acq = computeAcquisitionCosts(input);
    const elig = depreciationEligibility(input, acq);
    expect(elig.degressive.eligible).toBe(false);
    expect(elig.degressive.reasons).toEqual([
      'Anschaffung nicht bis Ende des Fertigstellungsjahres',
    ]);
    expect(elig.effectiveMethod).toBe('linear');
    expect(elig.warnings.join()).toMatch(/linear verwendet/);
    expect(depreciationSchedule(input, acq, [], 1)[0]!.building).toBeCloseTo(4_313.2962, 6);
  });

  it('contract window boundaries', () => {
    const { constructionStartFrom, constructionStartTo } = DEGRESSIVE_AFA_5A.value;
    const at = (date: string) =>
      newBuild(500_000, (s) => {
        s.purchase.contractDate = date;
      });
    const elig = (date: string) =>
      depreciationEligibility(at(date), computeAcquisitionCosts(at(date))).degressive.eligible;
    expect(elig('2023-09-30')).toBe(false);
    expect(elig(constructionStartFrom)).toBe(true);
    expect(constructionStartTo).toBe('2029-09-30');
  });
});

describe('§ 7b special AfA', () => {
  it('5 % for 4 years on the capped basis, no pro rata, then remaining value over remaining life', () => {
    const input = newBuild(550_000, (s) => {
      s.investor.depreciation.special7b = true;
    });
    const acq = computeAcquisitionCosts(input);
    // building 0.8 × 588,500 = 470,800 → 4,708 €/m² ≤ 5,200; basis capped at 4,000 × 100 = 400,000
    const elig = depreciationEligibility(input, acq);
    expect(elig.special7b.eligible).toBe(true);
    expect(elig.special7b.basis).toBe(400_000);
    expect(elig.warnings.join()).toMatch(/Effizienzhaus 40/);
    const rows = depreciationSchedule(input, acq, [], 40);
    expect(rows.slice(0, 4).map((r) => r.special7b)).toEqual([20_000, 20_000, 20_000, 20_000]);
    expect(rows[4]!.special7b).toBe(0);
    expect(rows[0]!.building).toBeCloseTo(470_800 * 0.03 * 0.5, 6);
    expect(rows[1]!.building).toBeCloseTo(470_800 * 0.03, 6);
    // § 7a Abs. 9: 2029 remaining life = 33.33 − 3.5
    expect(rows[4]!.building).toBeCloseTo(rows[3]!.buildingBookValue / (33.33 - 3.5), 6);
    expect(sum(rows.map((r) => r.total))).toBeCloseTo(470_800, 4);
  });

  it('combines with degressive AfA', () => {
    const input = newBuild(550_000, (s) => {
      s.investor.depreciation.special7b = true;
      s.investor.depreciation.method = 'degressive_7_5a';
    });
    const rows = depreciationSchedule(input, computeAcquisitionCosts(input), [], 6);
    expect(rows[0]!.building).toBeCloseTo(470_800 * 0.05 * 0.5, 6);
    expect(rows[0]!.special7b).toBe(20_000);
    expect(rows[4]!.building).toBeCloseTo(rows[3]!.buildingBookValue * 0.05, 6);
  });

  it('not eligible above the cost cap or for old buildings', () => {
    const expensive = newBuild(700_000, (s) => {
      s.investor.depreciation.special7b = true;
    });
    const acq = computeAcquisitionCosts(expensive);
    const elig = depreciationEligibility(expensive, acq);
    expect(elig.special7b.eligible).toBe(false);
    expect(elig.special7b.costPerSqm).toBeCloseTo(5_992, 6);
    expect(elig.warnings.join()).toMatch(/§ 7b nicht anwendbar/);
    expect(depreciationSchedule(expensive, acq, [], 4).every((r) => r.special7b === 0)).toBe(true);

    const old = scenario((s) => {
      s.investor.depreciation.special7b = true;
    });
    expect(
      depreciationEligibility(old, computeAcquisitionCosts(old)).special7b.reasons,
    ).toHaveLength(2);
  });
});

describe('properties', () => {
  it('sum of AfA ≤ basis + additions, book value ≥ 0', () => {
    const base = newBuild(500_000);
    fc.assert(
      fc.property(
        fc.record({
          building: fc.double({ min: 0, max: 2_000_000, noNaN: true }),
          inventory: fc.double({ min: 0, max: 50_000, noNaN: true }),
          month: fc.integer({ min: 1, max: 12 }),
          degressive: fc.boolean(),
          s7b: fc.boolean(),
          report: fc.option(fc.integer({ min: 1, max: 60 }), { nil: undefined }),
          additions: fc.array(
            fc.record({
              calendarYear: fc.integer({ min: 2020, max: 2070 }),
              amount: fc.double({ min: -1_000, max: 200_000, noNaN: true }),
            }),
            { maxLength: 4 },
          ),
        }),
        (p) => {
          const input = structuredClone(base);
          input.purchase.handoverDate = `2025-${String(p.month).padStart(2, '0')}-01`;
          input.investor.depreciation.method = p.degressive ? 'degressive_7_5a' : 'linear';
          input.investor.depreciation.special7b = p.s7b;
          input.investor.depreciation.remainingUsefulLifeReportYears = p.report;
          const acq: AcquisitionCosts = {
            ...computeAcquisitionCosts(input),
            buildingBasis: p.building,
            inventoryBasis: p.inventory,
          };
          const rows = depreciationSchedule(input, acq, p.additions, 40);
          const added = sum(
            p.additions.filter((a) => a.amount > 0 && a.calendarYear <= 2064).map((a) => a.amount),
          );
          const tol = 1e-6 * (1 + p.building + added);
          expect(sum(rows.map((r) => r.building + r.special7b))).toBeLessThanOrEqual(
            p.building + added + tol,
          );
          expect(sum(rows.map((r) => r.inventory))).toBeLessThanOrEqual(
            p.inventory + 1e-6 * (1 + p.inventory),
          );
          for (const r of rows) {
            expect(r.buildingBookValue).toBeGreaterThanOrEqual(0);
            expect(r.building).toBeGreaterThanOrEqual(0);
            expect(r.special7b).toBeGreaterThanOrEqual(0);
          }
        },
      ),
      { numRuns: 300 },
    );
  });
});
