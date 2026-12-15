import { describe, expect, it } from 'vitest';
import { marketYearsFromPaths, simulatePath } from '../src/engine/path';
import { berlinEtw2Zi } from '../src/fixtures/berlin-etw-2zi';
import {
  compilePlan,
  componentSchedule,
  deferralDamageYear,
  emptyPlan,
  GAME_ASSUMPTIONS,
  periodInForce,
  refixSchedule,
  type BaseContext,
} from '../src/game';
import { expectedMarketPath } from '../src/market/paths';
import { parseScenario, type ScenarioInputRaw } from '../src/schema/input';

const scenario = (mutate: (s: ScenarioInputRaw) => void = () => {}) => {
  const s = structuredClone(berlinEtw2Zi);
  mutate(s);
  return parseScenario(s);
};
const input = scenario();
const market = marketYearsFromPaths(expectedMarketPath(input.simulation), 0, 2027);
const noEvents: BaseContext = {
  leaseEvents: {},
  componentCostFactors: {},
  renewalYearOverrides: {},
  specialLevies: [],
  etfReturns: new Array<number>(30).fill(0.06),
};
const seed = { seed: 1, pathIndex: 0 };

describe('refixSchedule', () => {
  it('follows the scenario period and chosen terms', () => {
    const plan = emptyPlan();
    expect(refixSchedule(input, market, plan)['bank-1']!.map((s) => s.calendarYear)).toEqual([
      2037, 2047,
    ]);
    plan.refixChoices['bank-1'] = { 2037: 15 };
    const s = refixSchedule(input, market, plan)['bank-1']!;
    expect(s.map((x) => x.calendarYear)).toEqual([2037, 2052]);
    expect(periodInForce(s, 2036)).toBeNull();
    expect(periodInForce(s, 2040)?.term).toBe(15);
    plan.refixTermAll[2052] = 'variable';
    const v = refixSchedule(input, market, plan)['bank-1']!;
    // variable for one year, then the scenario term again
    expect(v.slice(1).map((x) => x.calendarYear)).toEqual([2052, 2053]);
  });

  it('bullet / KfW tranches stop at the end of their term', () => {
    const kfw = scenario((s) => {
      s.financing.tranches.push({
        type: 'kfw',
        id: 'kfw',
        principal: 20000,
        interestRate: 0.02,
        fixedRatePeriodYears: 10,
        termYears: 15,
        repaymentFreeYears: 1,
      } as never);
    });
    expect(refixSchedule(kfw, market, emptyPlan()).kfw!.map((s) => s.calendarYear)).toEqual([2037]);
  });

  it('yearly refix mode with locked rates reproduces the scenario term exactly', () => {
    const plan = emptyPlan();
    const a = compilePlan(input, market, noEvents, plan, seed);
    const b = compilePlan(input, market, noEvents, plan, seed, { forceYearlyRefix: true });
    expect(b.input.financing.followUpFixedRatePeriodYears).toBe(1);
    expect(simulatePath(b.input, market, b.ctx).years).toEqual(
      simulatePath(a.input, market, a.ctx).years,
    );
    expect(b.ctx.decisions?.followUpRate?.(2030, 'bank-1')).toBeUndefined();
    expect(b.ctx.decisions?.followUpRate?.(2030, 'other')).toBeUndefined();
  });
});

describe('components', () => {
  it('deferral damage is deterministic and raises cost and rent loss', () => {
    let found: { idx: number; year: number; dmg: number } | null = null;
    for (let p = 0; p < 200 && !found; p++) {
      const d = deferralDamageYear(9, p, 2, 2034, 3);
      expect(deferralDamageYear(9, p, 2, 2034, 3)).toBe(d);
      if (d !== null) found = { idx: p, year: 2034, dmg: d };
    }
    expect(found).not.toBeNull();
    const pathIndex = found!.idx;
    const windows = input.property.components.findIndex((c) => c.type === 'windows');
    const due = componentSchedule(input, market, noEvents, emptyPlan()).find(
      (d) => d.type === 'windows',
    )!;
    expect(due.calendarYear).toBe(2034);
    expect(due.first).toBe(true);
    const dmgSeed = { seed: 9, pathIndex };
    // Ensure the damage draw is for this component index.
    const dmg = deferralDamageYear(9, pathIndex, windows, 2034, 3);
    const plan = emptyPlan();
    plan.components[windows] = { 2034: { mode: 'defer', years: 3 } };
    const deferred = componentSchedule(input, market, noEvents, plan, dmgSeed).find(
      (d) => d.type === 'windows',
    )!;
    expect(deferred.calendarYear).toBe(2037);
    const c = compilePlan(input, market, noEvents, plan, dmgSeed);
    if (dmg !== null) {
      expect(c.ctx.componentCostFactors!.windows).toBeCloseTo(
        GAME_ASSUMPTIONS.value.deferral.damageCostFactor,
      );
      const ev = c.ctx.leaseEvents!.w1 ?? Object.values(c.ctx.leaseEvents!)[0]!;
      expect(ev.find((e) => e.calendarYear === dmg)!.rentLossRate).toBeGreaterThan(0.1);
    } else {
      expect(c.ctx.componentCostFactors!.windows ?? 1).toBe(1);
    }
    // invalid component index is ignored
    const bad = emptyPlan();
    bad.components[99] = { 2030: { mode: 'modernize' } };
    expect(
      compilePlan(input, market, noEvents, bad, seed).ctx.decisions?.modernizations,
    ).toBeUndefined();
  });

  it('forced damage path: some seed damages every deferral', () => {
    const windows = input.property.components.findIndex((c) => c.type === 'windows');
    let hit = false;
    for (let p = 0; p < 100 && !hit; p++) {
      const dmg = deferralDamageYear(4, p, windows, 2034, 3);
      if (dmg === null) continue;
      hit = true;
      const plan = emptyPlan();
      plan.components[windows] = { 2034: { mode: 'defer', years: 3 } };
      const c = compilePlan(input, market, noEvents, plan, { seed: 4, pathIndex: p });
      expect(c.ctx.componentCostFactors!.windows).toBeCloseTo(1.3);
      const unit = input.property.units[0]!.id;
      expect(
        c.ctx.leaseEvents![unit]!.find((e) => e.calendarYear === dmg)!.rentLossRate,
      ).toBeCloseTo(input.property.units[0]!.lease.rentLossRate + 0.1);
    }
    expect(hit).toBe(true);
  });
});

describe('quick re-letting emulation', () => {
  it('adds the discount as rent loss until the next turnover (half weight then)', () => {
    const unit = input.property.units[0]!;
    const evs = [2030, 2031, 2032, 2033].map((y) => ({
      calendarYear: y,
      turnover: y === 2030 || y === 2033,
      vacancyMonths: 2,
      rentLossRate: 0.02,
    }));
    const base: BaseContext = { ...noEvents, leaseEvents: { [unit.id]: evs } };
    const plan = emptyPlan();
    plan.quickRelets[unit.id] = { 2030: 0.1, 2031: 0.1 };
    const out = compilePlan(input, market, base, plan, seed).ctx.leaseEvents![unit.id]!;
    const at = (y: number) => out.find((e) => e.calendarYear === y)!;
    expect(at(2030).vacancyMonths).toBeCloseTo(0.5);
    expect(at(2030).rentLossRate).toBeCloseTo(0.02 + (0.1 * 5.5) / 11.5);
    expect(at(2031).rentLossRate).toBeCloseTo(0.12);
    expect(at(2033).rentLossRate).toBeCloseTo(0.07);
    expect(out.find((e) => e.calendarYear === 2034)).toBeUndefined();
  });
});
