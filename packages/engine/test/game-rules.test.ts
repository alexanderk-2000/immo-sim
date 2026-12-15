import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { marketYearsFromPaths, simulatePath, type MarketYear } from '../src/engine/path';
import { berlinEtw2Zi } from '../src/fixtures/berlin-etw-2zi';
import {
  evaluateCondition,
  resolveRules,
  decisionsFromRules,
  valueOfFlexibility,
  type BaseContext,
  type Rule,
} from '../src/game';
import { simulateMarketPaths } from '../src/market/paths';
import { drawPathEvents } from '../src/mc/events';
import { parseScenario, type ScenarioInput, type ScenarioInputRaw } from '../src/schema/input';

function scenario(mutate: (s: ScenarioInputRaw) => void = () => {}): ScenarioInput {
  const s = structuredClone(berlinEtw2Zi);
  mutate(s);
  return parseScenario(s);
}
const input = scenario((s) => {
  s.exit.valuation = { mode: 'multiple', multiple: 25 };
  s.financing.followUp = { mode: 'model', bankMargin: 0.008 };
  s.exit.holdingPeriod = 20;
});
const mp = simulateMarketPaths({ ...input.simulation, seed: 3 }, { paths: 30 });
function pathData(p: number): { market: MarketYear[]; context: BaseContext } {
  const market = marketYearsFromPaths(mp, p, input.simulation.startYear);
  const ev = drawPathEvents(input, 3, p, market);
  return { market, context: { ...ev } };
}

const sondertilgung: Rule = {
  id: 'st',
  label: 'Sondertilgung max wenn Anschlusszins > 5 %',
  when: { kind: 'followUpRate', op: '>', value: 0.05 },
  then: { kind: 'maxSpecialRepayment' },
};

describe('conditions', () => {
  const snap = {
    year: 5,
    calendarYear: 2031,
    ltv: 0.7,
    dscr: null,
    cumulativeLiquidity: -100,
    priceMultiple: 24,
    followUpRate: null,
    refixThisYear: false,
  };
  it('evaluates all kinds', () => {
    expect(evaluateCondition({ kind: 'ltv', op: '>', value: 0.6 }, snap)).toBe(true);
    expect(evaluateCondition({ kind: 'ltv', op: '<=', value: 0.6 }, snap)).toBe(false);
    expect(evaluateCondition({ kind: 'dscr', op: '<', value: 1 }, snap)).toBe(false);
    expect(evaluateCondition({ kind: 'followUpRate', op: '>', value: 0 }, snap)).toBe(false);
    expect(evaluateCondition({ kind: 'cumulativeLiquidity', op: '<', value: 0 }, snap)).toBe(true);
    expect(evaluateCondition({ kind: 'year', op: '>=', value: 5 }, snap)).toBe(true);
    expect(evaluateCondition({ kind: 'priceMultiple', op: '<', value: 20 }, snap)).toBe(false);
    expect(evaluateCondition({ kind: 'refixThisYear' }, snap)).toBe(false);
    expect(
      evaluateCondition(
        {
          kind: 'all',
          conditions: [
            { kind: 'year', op: '>', value: 1 },
            { kind: 'ltv', op: '<', value: 1 },
          ],
        },
        snap,
      ),
    ).toBe(true);
    expect(
      evaluateCondition(
        {
          kind: 'any',
          conditions: [{ kind: 'year', op: '>', value: 10 }, { kind: 'refixThisYear' }],
        },
        snap,
      ),
    ).toBe(false);
  });
});

describe('resolveRules', () => {
  it('without rules equals the plain path', () => {
    const { market, context } = pathData(0);
    const r = resolveRules([], input, { market, context, seed: 3, pathIndex: 0 });
    const ref = simulatePath(input, market, {
      ...context,
      costIndexMode: 'inflationLinked',
      exitMatrixIrr: false,
    });
    expect(r.result.years).toEqual(ref.years);
    expect(r.runs).toBe(1);
    expect(r.firings).toEqual([]);
  });

  it('special repayment rule fires from the refix year on when the follow-up rate is high', () => {
    const hot = pathData(1);
    // Force a high market rate from the refix year 2037 on.
    const market = hot.market.map((m) =>
      m.calendarYear >= 2037 ? { ...m, interestRate: 0.06 } : m,
    );
    const r = resolveRules([sondertilgung], input, { market, context: hot.context });
    expect(r.firings[0]?.calendarYear).toBe(2037);
    expect(r.result.years[10]!.specialRepayment).toBeLessThan(0);
    expect(r.result.years[9]!.specialRepayment).toBe(0);
    expect(r.runs).toBeLessThanOrEqual(3);
  });

  it('sell rule ends the path; cash-out and term choice are applied', () => {
    const { market, context } = pathData(2);
    const sell = resolveRules(
      [{ id: 's', when: { kind: 'year', op: '>=', value: 8 }, then: { kind: 'sell' } }],
      input,
      { market, context },
    );
    expect(sell.result.summary.exitYear).toBe(8);
    const co = resolveRules(
      [
        {
          id: 'c',
          when: {
            kind: 'all',
            conditions: [
              { kind: 'year', op: '>=', value: 6 },
              { kind: 'year', op: '<=', value: 6 },
            ],
          },
          then: { kind: 'cashOutRefinance', targetLtv: 0.95 },
        },
      ],
      scenario(),
      { market, context },
    );
    expect(co.result.cashOuts).toHaveLength(1);
    expect(co.result.years[6]!.outstandingDebt).toBeGreaterThan(
      co.result.years[5]!.outstandingDebt,
    );
    const five = resolveRules(
      [{ id: 'f', when: { kind: 'refixThisYear' }, then: { kind: 'chooseFixedPeriod', term: 5 } }],
      input,
      { market, context },
    );
    expect(five.firings.map((f) => f.calendarYear)).toEqual([2037, 2042]);
    const dec = decisionsFromRules(
      [{ id: 'f', when: { kind: 'refixThisYear' }, then: { kind: 'chooseFixedPeriod', term: 5 } }],
      input,
      { market, context },
    );
    expect(dec.followUpRate?.(2037, 'bank-1')).toBeCloseTo(
      market[10]!.interestRate + 0.008 - 0.003,
    );
  });

  it('optimal holding period resolves over the horizon', () => {
    const opt = scenario((s) => {
      s.exit.holdingPeriod = 'optimal';
    });
    const { market, context } = pathData(4);
    const r = resolveRules([sondertilgung], opt, { market, context });
    expect(r.result.summary.exitYear).toBe(30);
  });

  it('never looks ahead: decisions up to year t do not depend on the market after t', () => {
    const rules: Rule[] = [
      sondertilgung,
      {
        id: 'ltv',
        when: { kind: 'ltv', op: '<', value: 0.45 },
        then: { kind: 'cashOutRefinance', targetLtv: 0.6 },
      },
      { id: 'sell', when: { kind: 'priceMultiple', op: '>', value: 33 }, then: { kind: 'sell' } },
    ];
    fc.assert(
      fc.property(
        fc.integer({ min: 0, max: 29 }),
        fc.integer({ min: 1, max: 19 }),
        fc.double({ min: -0.02, max: 0.04, noNaN: true }),
        fc.double({ min: 0.7, max: 1.4, noNaN: true }),
        (p, t, dr, fm) => {
          const { market, context } = pathData(p);
          const shocked = market.map((m, i) =>
            i >= t
              ? {
                  ...m,
                  interestRate: Math.max(0, m.interestRate + dr),
                  priceMultiple: m.priceMultiple * fm,
                }
              : m,
          );
          const a = resolveRules(rules, input, { market, context });
          const b = resolveRules(rules, input, { market: shocked, context });
          const upTo = (f: typeof a.firings) => f.filter((x) => x.year <= t);
          expect(upTo(b.firings)).toEqual(upTo(a.firings));
          const cy = input.simulation.startYear + t - 1;
          for (let y = input.simulation.startYear; y <= cy; y++) {
            expect(b.decisions.specialRepayment?.(y, 'bank-1') ?? 0).toBe(
              a.decisions.specialRepayment?.(y, 'bank-1') ?? 0,
            );
            expect(b.decisions.sellAtEndOfYear?.(y) ?? false).toBe(
              a.decisions.sellAtEndOfYear?.(y) ?? false,
            );
            expect(
              b.decisions.cashOutRefinance?.(y, { marketValue: 1, outstandingDebt: 0 })?.targetLtv,
            ).toBe(
              a.decisions.cashOutRefinance?.(y, { marketValue: 1, outstandingDebt: 0 })?.targetLtv,
            );
          }
        },
      ),
      { numRuns: 25, seed: 11 },
    );
  });
});

describe('valueOfFlexibility', () => {
  it('Sondertilgung max wenn Anschlusszins > 5 %: CRN delta on a small path count', () => {
    const v = valueOfFlexibility(input, [sondertilgung], { paths: 60, seed: 3 });
    expect(v.paths).toBe(60);
    expect(v.shareFired).toBeGreaterThanOrEqual(0);
    expect(v.shareFired).toBeLessThanOrEqual(1);
    expect(v.delta.mean).toBeCloseTo(v.with.mean - v.without.mean, 6);
    expect(v.meanPairedDelta).toBeCloseTo(v.delta.mean, 6);
    expect(Number.isFinite(v.standardError)).toBe(true);
    // Paths without firing are unchanged (CRN) → Sondertilgung can only raise the sale proceeds.
    expect(v.meanPairedDelta).toBeGreaterThanOrEqual(0);
    if (v.shareFired > 0) expect(v.firingsByRule.st).toBeGreaterThan(0);
  });

  it('identical with an empty rule set; term rules use yearly refixes without changing unfired paths', () => {
    const v = valueOfFlexibility(input, [], { paths: 10, seed: 3 });
    expect(v.delta.mean).toBe(0);
    expect(v.shareFired).toBe(0);
    const w = valueOfFlexibility(
      input,
      [
        {
          id: 'never',
          when: { kind: 'year', op: '>', value: 99 },
          then: { kind: 'chooseFixedPeriod', term: 15 },
        },
      ],
      { paths: 10, seed: 3 },
    );
    expect(w.meanPairedDelta).toBeCloseTo(0, 6);
  });
});
