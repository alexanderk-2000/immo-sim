import { describe, expect, it } from 'vitest';
import { berlinEtw2Zi } from '../src/fixtures/berlin-etw-2zi';
import { parseScenario, type ScenarioInput, type ScenarioInputRaw } from '../src/schema/input';
import { simulateDeterministicDetailed } from '../src/simulate';
import {
  aggregate,
  annualNetColdRent,
  bisectMax,
  cashFlowYear1Monthly,
  criterionLabel,
  evaluateDeterministicCriterion,
  evaluateMcCriterion,
  initialEquity,
  isDeterministic,
  sensitivityTable,
  shiftScenario,
  solveMaxPrice,
  withPrice,
  type McMetrics,
  type McRunner,
  type SolverCriterion,
} from '../src/solver';
import { computeAcquisitionCosts } from '../src/tax/acquisition';

const base = parseScenario(berlinEtw2Zi);

function variant(mutate: (s: ScenarioInputRaw) => void): ScenarioInput {
  const s = structuredClone(berlinEtw2Zi);
  mutate(s);
  return parseScenario(s);
}

const metrics = (o: Partial<Record<keyof McMetrics, number[]>>): McMetrics => ({
  terminalWealthProperty: Float64Array.from(o.terminalWealthProperty ?? [0]),
  terminalWealthEtf: Float64Array.from(o.terminalWealthEtf ?? [0]),
  irrAfterTax: Float64Array.from(o.irrAfterTax ?? [0]),
  minCumulativeLiquidity: Float64Array.from(o.minCumulativeLiquidity ?? [0]),
});

/** Synthetic MC runner: one path, property wealth = k − price (monotone decreasing). */
const linearRunner =
  (k: number): McRunner =>
  (input) =>
    metrics({ terminalWealthProperty: [k - input.purchase.price], terminalWealthEtf: [0] });

describe('withPrice', () => {
  it('anchors growth valuation at the offer value, so a cheaper purchase gains at exit', () => {
    expect(base.exit.valuation.mode).toBe('growth');
    const cheap = withPrice(base, 200_000);
    const v = cheap.exit.valuation;
    expect(v.mode === 'growth' && v.initialMarketValue).toBe(
      base.purchase.price - base.purchase.inventoryValue,
    );
    const yearsBase = simulateDeterministicDetailed(base).years;
    const yearsCheap = simulateDeterministicDetailed(cheap).years;
    expect(yearsCheap[0]!.marketValue).toBeCloseTo(yearsBase[0]!.marketValue, 6);
    const explicit = withPrice(withPrice(base, 200_000), 150_000);
    const ev = explicit.exit.valuation;
    expect(ev.mode === 'growth' && ev.initialMarketValue).toBe(
      base.purchase.price - base.purchase.inventoryValue,
    );
  });

  it('scales incidental costs via rates and keeps the LTV by default', () => {
    const s = withPrice(base, 300_000);
    const a0 = computeAcquisitionCosts(base);
    const a1 = computeAcquisitionCosts(s);
    expect(s.purchase.price).toBe(300_000);
    expect(a1.notary / a1.price).toBeCloseTo(a0.notary / a0.price, 12);
    expect(a1.broker / a1.price).toBeCloseTo(a0.broker / a0.price, 12);
    expect(a1.transferTax / a1.realEstatePrice).toBeCloseTo(
      a0.transferTax / a0.realEstatePrice,
      12,
    );
    const ltv = (x: ScenarioInput) => x.financing.tranches[0]!.principal / x.purchase.price;
    expect(ltv(s)).toBeCloseTo(ltv(base), 12);
    expect(s.purchase.immediateMeasures).toEqual(base.purchase.immediateMeasures);
    expect(s.purchase.inventoryValue).toBe(base.purchase.inventoryValue);
    // pure
    expect(base.purchase.price).toBe(245_000);
    expect(base.financing.tranches[0]!.principal).toBe(230_000);
  });

  it('keepEquity keeps the cash at t = 0, keepLoan the principal', () => {
    const e = withPrice(base, 280_000, { financing: 'keepEquity' });
    expect(initialEquity(e)).toBeCloseTo(initialEquity(base), 6);
    const l = withPrice(base, 280_000, { financing: 'keepLoan' });
    expect(l.financing).toBe(base.financing);
    // Price far below the equity: tranches floored at 1 €.
    const tiny = withPrice(base, 10_000, { financing: 'keepEquity' });
    expect(tiny.financing.tranches[0]!.principal).toBe(1);
  });

  it('land: share mode scales the land value, standardLandValue keeps it absolute', () => {
    const shareMode = variant((s) => {
      s.property.land = { mode: 'share', landValueShare: 0.2 };
    });
    const a = computeAcquisitionCosts(withPrice(shareMode, 490_000));
    expect(a.landShare).toBe(0.2);
    const b0 = computeAcquisitionCosts(base);
    const b1 = computeAcquisitionCosts(withPrice(base, 490_000));
    expect(b1.landShare * b1.realEstatePrice).toBeCloseTo(b0.landShare * b0.realEstatePrice, 6);
  });

  it('scales disbursement schedules, caps inventory and rejects invalid prices', () => {
    const d = variant((s) => {
      s.financing.tranches[0]!.disbursements = [
        { date: '2027-01-01', amount: 200_000 },
        { date: '2027-06-01', amount: 30_000 },
      ];
    });
    const s = withPrice(d, 490_000);
    expect(s.financing.tranches[0]!.disbursements!.map((x) => x.amount)).toEqual([400_000, 60_000]);
    expect(withPrice(base, 2_000).purchase.inventoryValue).toBe(2_000);
    expect(() => withPrice(base, 0)).toThrow(RangeError);
    expect(() => withPrice(base, Number.NaN)).toThrow(RangeError);
  });

  it('annual net cold rent', () => {
    expect(annualNetColdRent(base)).toBe(7_440);
  });
});

describe('bisectMax', () => {
  const threshold = 123_456.7;
  const margin = (x: number) => threshold - x;

  it.each(['bisection', 'interpolation'] as const)(
    '%s hits the threshold within ±500 €',
    (method) => {
      const r = bisectMax(margin, { lo: 50_000, hi: 400_000, tolerance: 500, method });
      expect(r.kind).toBe('found');
      if (r.kind !== 'found') return;
      expect(r.lo).toBeLessThanOrEqual(threshold);
      expect(r.hi).toBeGreaterThan(threshold);
      expect(r.hi - r.lo).toBeLessThanOrEqual(500);
      expect(Math.abs(r.lo - threshold)).toBeLessThanOrEqual(500);
    },
  );

  it('interpolation on a non-linear and a step function', () => {
    const cubic = (x: number) => 1 - (x / threshold) ** 3;
    const r = bisectMax(cubic, { lo: 1_000, hi: 1_000_000, tolerance: 500 });
    expect(r.kind === 'found' && r.lo <= threshold && r.hi > threshold).toBe(true);
    const step = (x: number) => (x <= threshold ? 1 : -1);
    const s = bisectMax(step, { lo: 1_000, hi: 1_000_000, tolerance: 500 });
    expect(s.kind === 'found' && s.hi - s.lo <= 500 && s.lo <= threshold).toBe(true);
  });

  it('expands the bracket on both sides', () => {
    const down = bisectMax(margin, { lo: 300_000, hi: 400_000, tolerance: 100 });
    expect(down.kind === 'found' && Math.abs(down.lo - threshold) <= 100).toBe(true);
    const up = bisectMax(margin, { lo: 10_000, hi: 40_000, tolerance: 100 });
    expect(up.kind === 'found' && Math.abs(up.lo - threshold) <= 100).toBe(true);
  });

  it('reports never / unbounded', () => {
    expect(bisectMax(() => -1, { lo: 1000, hi: 2000, tolerance: 10 }).kind).toBe('never');
    expect(bisectMax(() => -1, { lo: 1, hi: 2000, tolerance: 10 }).kind).toBe('never');
    expect(bisectMax(() => 1, { lo: 1000, hi: 2000, tolerance: 10 }).kind).toBe('unbounded');
  });

  it('uses known points to tighten the bracket', () => {
    let calls = 0;
    const r = bisectMax(
      (x) => {
        calls++;
        return margin(x);
      },
      {
        lo: 50_000,
        hi: 400_000,
        tolerance: 500,
        method: 'bisection',
        known: () => [
          [123_000, margin(123_000)],
          [123_400, margin(123_400)],
          [123_800, margin(123_800)],
          [10, 1], // outside the bracket: ignored
        ],
      },
    );
    expect(r).toEqual({ kind: 'found', lo: 123_400, hi: 123_800, iterations: 0 });
    expect(calls).toBe(2);
  });
});

describe('criteria', () => {
  const m = metrics({
    terminalWealthProperty: [100, 200, 300, 400],
    terminalWealthEtf: [150, 150, 250, 450],
    irrAfterTax: [0.01, Number.NaN, 0.05, 0.06],
    minCumulativeLiquidity: [1_000, -500, -2_000, -10_000],
  });

  it('evaluates every stochastic criterion', () => {
    expect(evaluateMcCriterion({ kind: 'p50VsEtf' }, m)).toEqual({
      value: 50,
      margin: 50,
      satisfied: true,
    });
    expect(evaluateMcCriterion({ kind: 'pBeatsEtf', min: 0.6 }, m)).toMatchObject({
      value: 0.5,
      satisfied: false,
    });
    expect(evaluateMcCriterion({ kind: 'pTopUp', max: 0.75 }, m)).toMatchObject({
      value: 0.75,
      satisfied: true,
    });
    expect(evaluateMcCriterion({ kind: 'pTopUp', max: 0.5, buffer: 1_000 }, m)).toMatchObject({
      value: 0.5,
      satisfied: true,
    });
    // shortfalls 0, 500, 2000, 10000 → P90 = 2000 + 0.7 × 8000
    expect(evaluateMcCriterion({ kind: 'maxShortfallP90', max: 7_000 }, m).value).toBeCloseTo(
      7_600,
    );
    // NaN IRR counts as −100 %: −1, 0.01, 0.05, 0.06 → median 0.03
    expect(evaluateMcCriterion({ kind: 'irrP50', min: 0.03 }, m)).toMatchObject({
      satisfied: true,
    });
    expect(evaluateMcCriterion({ kind: 'irrP50', min: 0.03 }, m).value).toBeCloseTo(0.03, 12);
    expect(() => evaluateMcCriterion({ kind: 'cfYear1Monthly', min: 0 }, m)).toThrow();
    expect(() =>
      evaluateDeterministicCriterion(
        { kind: 'p50VsEtf' },
        base,
        simulateDeterministicDetailed(base),
      ),
    ).toThrow();
  });

  it('labels and kinds', () => {
    const all: SolverCriterion[] = [
      { kind: 'p50VsEtf' },
      { kind: 'pBeatsEtf', min: 0.5 },
      { kind: 'pTopUp', max: 0.1 },
      { kind: 'pTopUp', max: 0.1, buffer: 5_000 },
      { kind: 'maxShortfallP90', max: 20_000 },
      { kind: 'irrP50', min: 0.04 },
      { kind: 'cfYear1Monthly', min: -100 },
    ];
    for (const c of all) expect(criterionLabel(c).length).toBeGreaterThan(5);
    expect(all.filter(isDeterministic)).toHaveLength(1);
    expect(criterionLabel({ kind: 'pTopUp', max: 0.1, buffer: 5_000 })).toContain('5.000 €');
  });

  it('monthly cash flow uses the months from handover', () => {
    const det = simulateDeterministicDetailed(base);
    expect(cashFlowYear1Monthly(base, det)).toBeCloseTo(det.years[0]!.cashFlowAfterTax / 12, 9);
    const mid = variant((s) => {
      s.purchase.handoverDate = '2027-07-01';
    });
    const d2 = simulateDeterministicDetailed(mid);
    expect(cashFlowYear1Monthly(mid, d2)).toBeCloseTo(d2.years[0]!.cashFlowAfterTax / 6, 9);
    expect(cashFlowYear1Monthly(mid, { ...d2, years: [] })).toBeNaN();
    expect(
      evaluateDeterministicCriterion({ kind: 'cfYear1Monthly', min: 0 }, mid, { ...d2, years: [] })
        .satisfied,
    ).toBe(false);
  });
});

describe('solveMaxPrice', () => {
  it('cfYear1Monthly on the Berlin fixture: criterion flips within +1,000 €', () => {
    const c: SolverCriterion = { kind: 'cfYear1Monthly', min: -150 };
    const r = solveMaxPrice(berlinEtw2Zi, [c]);
    expect(typeof r.maxPrice).toBe('number');
    const p = r.maxPrice as number;
    const cfAt = (price: number) => {
      const s = withPrice(base, price);
      return simulateDeterministicDetailed(s).years[0]!.cashFlowAfterTax / 12;
    };
    expect(cfAt(p)).toBeGreaterThanOrEqual(-150);
    expect(cfAt(p + 1_000)).toBeLessThan(-150);
    expect(r.maxPriceByCriterion[0]!.bracket![1] - p).toBeLessThanOrEqual(500);
    expect(r.binding).toEqual(c);
    expect(r.factor).toBeCloseTo(p / 7_440, 9);
    expect(r.perSqm).toBeCloseTo(p / 62, 9);
    expect(r.deltaEur).toBe(p - 245_000);
    expect(r.deltaPct).toBeCloseTo(p / 245_000 - 1, 12);
    expect(r.warnings).toEqual([]);
    expect(r.evaluations).toBeGreaterThan(2);
  });

  it('is reproducible with Common Random Numbers', () => {
    const criteria: SolverCriterion[] = [{ kind: 'p50VsEtf' }, { kind: 'pTopUp', max: 0.9 }];
    const progress: number[] = [];
    const opts = { paths: 100, now: () => 0 };
    const a = solveMaxPrice(berlinEtw2Zi, criteria, {
      ...opts,
      onProgress: (p) => progress.push(p.evaluations),
    });
    const b = solveMaxPrice(berlinEtw2Zi, criteria, opts);
    expect(a).toEqual(b);
    expect(typeof a.maxPrice).toBe('number');
    expect(progress).toEqual(Array.from({ length: a.evaluations }, (_, i) => i + 1));
  });

  it('shares MC runs between criteria and takes the minimum', () => {
    let runs = 0;
    const runMc: McRunner = (input) => {
      runs++;
      return metrics({
        terminalWealthProperty: [300_000 - input.purchase.price],
        terminalWealthEtf: [0],
        irrAfterTax: [(400_000 - input.purchase.price) / 1e6],
      });
    };
    const r = solveMaxPrice(base, [{ kind: 'irrP50', min: 0 }, { kind: 'p50VsEtf' }], {
      runMc,
      method: 'bisection',
    });
    expect(Math.abs((r.maxPriceByCriterion[0]!.maxPrice as number) - 400_000)).toBeLessThanOrEqual(
      500,
    );
    expect(Math.abs((r.maxPriceByCriterion[1]!.maxPrice as number) - 300_000)).toBeLessThanOrEqual(
      500,
    );
    expect(r.bindingIndex).toBe(1);
    expect(r.evaluations).toBe(runs);
    expect(r.iterations).toBe(
      r.maxPriceByCriterion[0]!.iterations + r.maxPriceByCriterion[1]!.iterations,
    );
  });

  it('handles unsatisfiable and unbounded criteria', () => {
    const never = solveMaxPrice(base, [{ kind: 'cfYear1Monthly', min: 100_000 }]);
    expect(never.maxPrice).toBeNull();
    expect(never.factor).toBeNull();
    expect(never.binding).toEqual({ kind: 'cfYear1Monthly', min: 100_000 });
    const unb = solveMaxPrice(base, [{ kind: 'cfYear1Monthly', min: -1e9 }]);
    expect(unb.maxPrice).toBe('unbounded');
    expect(unb.binding).toBeNull();
    expect(unb.perSqm).toBeNull();
    const mixed = solveMaxPrice(
      base,
      [{ kind: 'cfYear1Monthly', min: -1e9 }, { kind: 'p50VsEtf' }],
      {
        runMc: linearRunner(200_000),
      },
    );
    expect(mixed.maxPriceByCriterion[0]!.maxPrice).toBe('unbounded');
    expect(mixed.bindingIndex).toBe(1);
    expect(solveMaxPrice(base, []).maxPrice).toBe('unbounded');
  });

  it('aggregate', () => {
    expect(aggregate([])).toEqual({ maxPrice: 'unbounded', bindingIndex: null });
    expect(aggregate([{ maxPrice: 5 }, { maxPrice: null }])).toEqual({
      maxPrice: null,
      bindingIndex: 1,
    });
    expect(aggregate([{ maxPrice: 5 }, { maxPrice: 'unbounded' }, { maxPrice: 3 }])).toEqual({
      maxPrice: 3,
      bindingIndex: 2,
    });
  });

  it('warns when the criterion is not monotone in the price', () => {
    // Criterion 0 is monotone (threshold 150k); criterion 1 is satisfied below 100k and again in (140k, 160k).
    // Criterion 1 is checked on all prices evaluated for criterion 0 (shared CRN cache).
    const runMc: McRunner = (input) => {
      const p = input.purchase.price;
      return metrics({
        terminalWealthProperty: [150_000 - p],
        irrAfterTax: [p < 100_000 || (p > 140_000 && p < 160_000) ? 0.1 : -0.1],
      });
    };
    const r = solveMaxPrice(base, [{ kind: 'p50VsEtf' }, { kind: 'irrP50', min: 0 }], {
      runMc,
      method: 'bisection',
    });
    expect(r.warnings).toHaveLength(1);
    expect(r.warnings[0]!.criterionIndex).toBe(1);
    expect(r.warnings[0]!.kind).toBe('nonMonotonic');
    expect(r.warnings[0]!.message).toContain('nicht monoton');
  });

  it('overallOnly skips criteria that are satisfied at the binding price', () => {
    const r = solveMaxPrice(base, [{ kind: 'p50VsEtf' }, { kind: 'cfYear1Monthly', min: -150 }], {
      runMc: linearRunner(400_000),
      overallOnly: true,
      maxExpansions: 1,
    });
    expect(r.bindingIndex).toBe(1);
    expect(r.maxPriceByCriterion[0]!.lowerBoundOnly).toBe(true);
    expect(r.maxPriceByCriterion[0]!.maxPrice).toBe(r.maxPrice);
    const n = solveMaxPrice(
      base,
      [{ kind: 'p50VsEtf' }, { kind: 'cfYear1Monthly', min: 1e6 }, { kind: 'pBeatsEtf', min: 0.5 }],
      { runMc: linearRunner(400_000), overallOnly: true },
    );
    expect(n.maxPrice).toBeNull();
    expect(n.bindingIndex).toBe(1);
    expect(n.maxPriceByCriterion[0]!.lowerBoundOnly).toBe(true);
    expect(n.evaluations).toBeGreaterThan(0);
    // binding criterion below the running minimum is solved with hi capped at it
    const c = solveMaxPrice(base, [{ kind: 'cfYear1Monthly', min: -150 }, { kind: 'p50VsEtf' }], {
      runMc: linearRunner(150_000),
      overallOnly: true,
      brackets: [undefined, { lo: 100_000, hi: 200_000 }],
    });
    expect(c.bindingIndex).toBe(1);
    expect(Math.abs((c.maxPrice as number) - 150_000)).toBeLessThanOrEqual(500);
  });
});

describe('sensitivity', () => {
  it('shiftScenario: rates, rent growth, exit value', () => {
    const s = shiftScenario(base, { rate: 0.01 });
    expect(s.financing.tranches[0]!.interestRate).toBeCloseTo(0.0465, 12);
    expect(s.financing.followUp).toEqual({ mode: 'fixed', interestRate: 0.05 });
    const ir0 = base.simulation.processes.interestRate;
    expect(s.simulation.processes.interestRate.longRunMean).toBeCloseTo(ir0.longRunMean + 0.01, 12);
    expect(s.simulation.processes.interestRate.initial).toBeCloseTo(ir0.initial + 0.01, 12);
    const low = shiftScenario(base, { rate: -0.1 });
    expect(low.financing.tranches[0]!.interestRate).toBe(0);

    const model = variant((x) => {
      x.financing.followUp = { mode: 'model', bankMargin: 0.01 };
    });
    expect(shiftScenario(model, { rate: 0.01 }).financing.followUp).toEqual(
      model.financing.followUp,
    );

    const g = shiftScenario(base, { rentGrowth: -0.01 });
    expect(g.simulation.processes.marketRent.realSpread).toBeCloseTo(
      base.simulation.processes.marketRent.realSpread - 0.01,
      12,
    );

    // growth valuation: value at the exit year (15) +10 %
    const e = shiftScenario(base, { exitMultiple: 0.1 });
    const v = e.exit.valuation as { annualAppreciation: number };
    expect((1 + v.annualAppreciation) ** 15 / 1.02 ** 15).toBeCloseTo(1.1, 12);
    const mult = variant((x) => {
      x.exit.valuation = { mode: 'multiple', multiple: 25 };
      x.exit.holdingPeriod = 'optimal';
    });
    expect(shiftScenario(mult, { exitMultiple: -0.1 }).exit.valuation).toEqual({
      mode: 'multiple',
      multiple: 22.5,
    });
    const opt = variant((x) => {
      x.exit.holdingPeriod = 'optimal';
    });
    const vo = shiftScenario(opt, { exitMultiple: 0.1 }).exit.valuation as {
      annualAppreciation: number;
    };
    expect((1 + vo.annualAppreciation) ** 30 / 1.02 ** 30).toBeCloseTo(1.1, 12);
    expect(shiftScenario(base, {})).toBe(base);
  });

  it('builds the grid with CRN and reports progress', () => {
    const progress: number[] = [];
    const t = sensitivityTable(
      berlinEtw2Zi,
      [{ kind: 'cfYear1Monthly', min: -150 }, { kind: 'p50VsEtf' }],
      {
        rates: [-0.01, 0],
        rentGrowth: [0, 0.01],
        exitMultiple: [0],
        paths: 50,
        onProgress: (p) => progress.push(p.done),
        now: () => 0,
      },
    );
    expect(t.cells).toHaveLength(1);
    expect(t.cells[0]).toHaveLength(2);
    expect(t.cells[0]![0]).toHaveLength(2);
    expect(progress).toEqual([1, 2, 3, 4]);
    const p = (r: number, g: number) => t.cells[0]![r]![g]!.maxPrice as number;
    // lower rates → higher max price (cash-flow criterion is unaffected by rent growth in year 1 only partly)
    expect(p(0, 0)).toBeGreaterThan(p(1, 0));
    expect(t.runtimeMs).toBe(0);
    expect(t.evaluations).toBe(t.cells.flat(2).reduce((s, c) => s + c.evaluations, 0));
    const again = sensitivityTable(
      berlinEtw2Zi,
      [{ kind: 'cfYear1Monthly', min: -150 }, { kind: 'p50VsEtf' }],
      {
        rates: [-0.01, 0],
        rentGrowth: [0, 0.01],
        exitMultiple: [0],
        paths: 50,
        now: () => 0,
      },
    );
    expect(again).toEqual(t);
  });

  it('default grid, no centre and warnings per cell', () => {
    const runMc: McRunner = (input) => {
      const p = input.purchase.price;
      return metrics({
        terminalWealthProperty: [150_000 - p],
        irrAfterTax: [p < 100_000 || (p > 140_000 && p < 160_000) ? 0.1 : -0.1],
      });
    };
    const t = sensitivityTable(base, [{ kind: 'p50VsEtf' }, { kind: 'irrP50', min: 0 }], {
      runMc,
      method: 'bisection',
    });
    expect(t.rates).toEqual([-0.01, 0, 0.01]);
    expect(t.cells.flat(2)).toHaveLength(27);
    const noCentre = sensitivityTable(base, [{ kind: 'p50VsEtf' }], {
      runMc: linearRunner(200_000),
      rates: [0.01],
      rentGrowth: [0.01],
      exitMultiple: [0.1],
    });
    expect(noCentre.cells[0]![0]![0]!.bindingIndex).toBe(0);
    expect(typeof t.runtimeMs).toBe('number');
    for (const w of t.warnings) expect(w.cell).toHaveLength(3);
  });
});
