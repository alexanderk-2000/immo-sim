import { describe, expect, it } from 'vitest';
import { simulatePath } from '../src/engine/path';
import { runMonteCarlo } from '../src/mc/run';
import { berlinEtw2Zi } from '../src/fixtures/berlin-etw-2zi';
import {
  advance,
  compilePlan,
  createGame,
  decide,
  emptyPlan,
  planFromLog,
  undo,
  view,
  type GameState,
} from '../src/game';
import { parseScenario, type ScenarioInput, type ScenarioInputRaw } from '../src/schema/input';

function scenario(mutate: (s: ScenarioInputRaw) => void = () => {}): ScenarioInput {
  const s = structuredClone(berlinEtw2Zi);
  mutate(s);
  return parseScenario(s);
}

const base = scenario();
/** Market-driven variant: value = multiple × rent, follow-up at market rate + margin. */
const marketDriven = scenario((s) => {
  s.exit.valuation = { mode: 'multiple', multiple: 25 };
  s.financing.followUp = { mode: 'model', bankMargin: 0.008 };
});
const random = (s: ScenarioInput = base, pathIndex = 3) =>
  createGame(s, { source: { kind: 'random', seed: 7, pathIndex } });

/** Advances, taking the default choice for every required event, until `year` is completed. */
function playTo(s: GameState, year: number): GameState {
  let g = s;
  while (g.currentYear < year && !g.ended) {
    for (const e of g.pendingEvents) {
      if (e.kind === 'refix') g = decide(g, e.id, { kind: 'refix', term: 'scenario' });
      else if (e.kind === 'turnover') g = decide(g, e.id, { kind: 'turnover', mode: 'maxRent' });
      else if (e.kind === 'component') g = decide(g, e.id, { kind: 'component', mode: 'renew' });
    }
    g = advance(g, 1);
  }
  return g;
}

describe('createGame', () => {
  it('is deterministic and JSON-serialisable', () => {
    const a = random();
    const b = random();
    expect(a).toEqual(b);
    expect(JSON.parse(JSON.stringify(a))).toEqual(a);
    expect(a.currentYear).toBe(0);
    expect(a.market).toHaveLength(30);
    expect(a.input.exit.holdingPeriod).toBe(30);
    expect(view(a).yearsSoFar).toHaveLength(0);
    expect(view(a).kpis).toBeNull();
  });

  it('rejects an invalid path index', () => {
    expect(() => createGame(base, { source: { kind: 'random', seed: 1, pathIndex: -1 } })).toThrow(
      RangeError,
    );
  });

  it('quantile source picks the Monte Carlo path closest to the quantile', () => {
    const p10 = createGame(marketDriven, {
      source: { kind: 'quantile', q: 0.1, seed: 5, paths: 40 },
    });
    const p90 = createGame(marketDriven, {
      source: { kind: 'quantile', q: 0.9, seed: 5, paths: 40 },
    });
    expect(p10.pathIndex).not.toBe(p90.pathIndex);
    expect(p10.pathIndex).toBeGreaterThanOrEqual(0);
    expect(p10.pathIndex).toBeLessThan(40);
  });

  it('game path reproduces the Monte Carlo path (Common Random Numbers)', () => {
    const g = playTo(
      createGame(marketDriven, { source: { kind: 'random', seed: 5, pathIndex: 6 } }),
      14,
    );
    const mc = runMonteCarlo(marketDriven, { paths: 7, seed: 5, keepYearStates: true });
    expect(view(g).yearsSoFar).toEqual(mc.yearStates![6]!.slice(0, 14));
  });

  it('historical source replays the rate shock', () => {
    const g = createGame(base, { source: { kind: 'historical', scenarioId: 'zinsanstieg-2022' } });
    expect(g.market[0]!.interestRate).toBeLessThan(g.market[3]!.interestRate);
    expect(g.market[2]!.inflation).toBeCloseTo(0.069);
  });
});

describe('advance / view', () => {
  it('advancing without decisions equals simulatePath of the same path', () => {
    const g = playTo(random(), 12);
    expect(g.currentYear).toBe(12);
    const v = view(g);
    const c = compilePlan(g.input, g.market, g.baseContext, emptyPlan(), {
      seed: g.ctxSeed,
      pathIndex: g.pathIndex,
    });
    expect(c.ctx.decisions).toEqual({});
    const ref = simulatePath(g.input, g.market, {
      ...g.baseContext,
      costIndexMode: 'inflationLinked',
      exitMatrixIrr: false,
    });
    expect(v.yearsSoFar).toEqual(ref.years.slice(0, 12));
    expect(v.kpis!.netWorth).toBe(ref.years[11]!.netWorth);
  });

  it('stops at a required event and continues after the decision', () => {
    let g = random();
    let guard = 0;
    while (g.pendingEvents.length === 0 && !g.ended && guard++ < 40) g = advance(g, 5);
    expect(g.pendingEvents.length).toBeGreaterThan(0);
    const before = g.currentYear;
    expect(advance(g, 1)).toBe(g);
    const e = g.pendingEvents[0]!;
    g = decide(g, e.id, defaultChoice(e.kind));
    g = playTo(g, before + 1);
    expect(g.currentYear).toBe(before + 1);
  });

  it('view is fast (< 5 ms)', () => {
    const g = playTo(random(), 15);
    view(g);
    const t0 = performance.now();
    for (let i = 0; i < 20; i++) view(g);
    expect((performance.now() - t0) / 20).toBeLessThan(5);
  });

  it('ends at the horizon with a sale', () => {
    const g = playTo(random(), 30);
    expect(g.ended).toBe(true);
    const v = view(g);
    expect(v.yearsSoFar).toHaveLength(30);
    expect(v.result?.exitYear).toBe(30);
    expect(advance(g, 1)).toBe(g);
    expect(() => decide(g, 'annual:2056', { kind: 'annual', mode: 'hold' })).toThrow();
  });
});

function defaultChoice(kind: string) {
  if (kind === 'refix') return { kind: 'refix', term: 'scenario' } as const;
  if (kind === 'turnover') return { kind: 'turnover', mode: 'maxRent' } as const;
  return { kind: 'component', mode: 'renew' } as const;
}

describe('undo', () => {
  it('restores the previous state exactly (years and decisions)', () => {
    const g0 = playTo(random(), 3);
    const g1 = advance(g0, 1);
    expect(undo(g1)).toEqual(g0);
    const g2 = decide(g0, 'annual:2029', { kind: 'annual', mode: 'hold' });
    expect(undo(g2)).toEqual(g0);
    expect(undo(random())).toEqual(random());
  });

  it('five-year jump is undone year by year', () => {
    const g0 = random(base, 11);
    const g5 = advance(g0, 5);
    let g = g5;
    for (let k = 0; k < g5.currentYear; k++) g = undo(g);
    expect(g).toEqual(g0);
  });
});

describe('decisions', () => {
  it('refix decision changes interest from the refix year on', () => {
    const g = playTo(random(), 10);
    const e = g.pendingEvents.find((x) => x.kind === 'refix');
    expect(e).toBeDefined();
    if (e?.kind !== 'refix') return;
    expect(e.calendarYear).toBe(2037);
    expect(e.offers.map((o) => o.term)).toEqual([5, 10, 15, 'variable']);
    const def = playTo(decide(g, e.id, { kind: 'refix', term: 'scenario' }), 20);
    const five = playTo(decide(g, e.id, { kind: 'refix', term: 5 }), 20);
    const vd = view(def).yearsSoFar;
    const v5 = view(five).yearsSoFar;
    expect(v5.slice(0, 10)).toEqual(vd.slice(0, 10));
    expect(v5[10]!.interest).not.toBeCloseTo(vd[10]!.interest, 0);
    // A 5-year term asks again 5 years later.
    expect(five.decisions.some((d) => d.eventId === 'refix:2042:bank-1')).toBe(true);
    expect(def.decisions.some((d) => d.eventId === 'refix:2042:bank-1')).toBe(false);
  });

  it('refix with the scenario term and a special repayment lowers the debt', () => {
    const g = playTo(random(), 10);
    const e = g.pendingEvents.find((x) => x.kind === 'refix')!;
    const a = playTo(decide(g, e.id, { kind: 'refix', term: 10 }), 12);
    const b = playTo(decide(g, e.id, { kind: 'refix', term: 10, specialRepayment: 5000 }), 12);
    expect(view(b).yearsSoFar[10]!.outstandingDebt).toBeCloseTo(
      view(a).yearsSoFar[10]!.outstandingDebt - 5000,
      2,
    );
    expect(() => decide(g, e.id, { kind: 'refix', term: 10, specialRepayment: -1 })).toThrow();
  });

  it('variable rate follows the market every year', () => {
    const g = playTo(random(), 10);
    const e = g.pendingEvents.find((x) => x.kind === 'refix')!;
    let v = decide(g, e.id, { kind: 'refix', term: 'variable' });
    v = advance(v, 1);
    expect(v.pendingEvents.some((x) => x.id === 'refix:2038:bank-1')).toBe(true);
  });

  it('sell ends the game at the end of the current year', () => {
    const g = playTo(random(), 6);
    const s = decide(g, 'annual:2032', { kind: 'annual', mode: 'sell' });
    expect(s.ended).toBe(true);
    expect(s.pendingEvents).toEqual([]);
    const v = view(s);
    expect(v.result?.exitYear).toBe(6);
    expect(v.yearsSoFar[5]!.netSaleProceedsAfterTax).toBeDefined();
    expect(advance(s, 3).currentYear).toBe(6);
    expect(() => decide(s, 'annual:2032', { kind: 'annual', mode: 'hold' })).toThrow(/ended/);
    expect(undo(s)).toEqual(g);
  });

  it('cash-out refinancing pays out money and raises the debt', () => {
    const g = playTo(random(), 5);
    const ann = view(g).upcoming.find((e) => e.kind === 'annual');
    expect(ann?.kind).toBe('annual');
    const r = playTo(
      decide(g, 'annual:2031', { kind: 'annual', mode: 'refinance', targetLtv: 0.95, term: 10 }),
      7,
    );
    const h = playTo(decide(g, 'annual:2031', { kind: 'annual', mode: 'hold' }), 7);
    expect(view(r).yearsSoFar[5]!.outstandingDebt).toBeGreaterThan(
      view(h).yearsSoFar[5]!.outstandingDebt,
    );
    expect(view(r).upcoming.some((e) => e.id === 'annual:2031')).toBe(false);
    expect(() =>
      decide(g, 'annual:2031', { kind: 'annual', mode: 'refinance', targetLtv: 1.5, term: 10 }),
    ).toThrow(RangeError);
    expect(() => decide(g, 'annual:2040', { kind: 'annual', mode: 'hold' })).toThrow(/not open/);
  });

  it('quick re-letting shortens the vacancy and costs rent afterwards', () => {
    // Find a path with an early turnover.
    let found: GameState | null = null;
    for (let p = 0; p < 40 && !found; p++) {
      let g = random(base, p);
      g = playToEvent(g, 'turnover', 25);
      if (g.pendingEvents.some((e) => e.kind === 'turnover')) found = g;
    }
    expect(found).not.toBeNull();
    const g = found!;
    const e = g.pendingEvents.find((x) => x.kind === 'turnover')!;
    if (e.kind !== 'turnover') return;
    expect(e.quickVacancyMonths).toBeCloseTo(e.vacancyMonths * 0.25);
    const t = e.year;
    const max = playTo(decide(g, e.id, { kind: 'turnover', mode: 'maxRent' }), t + 1);
    const quick = playTo(
      decide(g, e.id, { kind: 'turnover', mode: 'quick', discount: 0.1 }),
      t + 1,
    );
    const vm = view(max).yearsSoFar;
    const vq = view(quick).yearsSoFar;
    expect(Math.abs(vq[t - 1]!.vacancyLoss)).toBeLessThan(Math.abs(vm[t - 1]!.vacancyLoss));
    if (t < 30) expect(vq[t]!.rentLoss).toBeLessThan(vm[t]!.rentLoss);
    expect(() => decide(g, e.id, { kind: 'turnover', mode: 'quick', discount: 0.5 })).toThrow();
    expect(() => decide(g, e.id, { kind: 'refix', term: 5 })).toThrow(/does not fit/);
  });

  it('component: defer moves the renewal, modernize adds a § 559 levy and capitalized cost', () => {
    let g = playToEvent(random(base, 2), 'component', 30);
    const e = g.pendingEvents.find((x) => x.kind === 'component')!;
    if (e.kind !== 'component') throw new Error('no component event');
    const t = e.year;
    const renew = playTo(decide(g, e.id, { kind: 'component', mode: 'renew' }), t);
    const defer = decide(g, e.id, { kind: 'component', mode: 'defer', years: 2 });
    expect(defer.pendingEvents.some((x) => x.id === e.id)).toBe(false);
    const deferred = playTo(defer, t + 2);
    expect(
      deferred.decisions.some(
        (d) => d.eventId === `component:${e.calendarYear + 2}:${e.componentIndex}`,
      ),
    ).toBe(true);
    const capexRenew = view(renew).yearsSoFar[t - 1]!;
    const capexDefer = view(deferred).yearsSoFar[t - 1]!;
    expect(capexDefer.capexImmediatelyDeductible + (capexDefer.capexDistributed ?? 0)).not.toEqual(
      capexRenew.capexImmediatelyDeductible + (capexRenew.capexDistributed ?? 0),
    );
    if (e.canModernize) {
      const mod = playTo(decide(g, e.id, { kind: 'component', mode: 'modernize' }), t);
      expect(view(mod).yearsSoFar[t - 1]!.capexCapitalized).toBeLessThan(
        capexRenew.capexCapitalized,
      );
    } else {
      expect(() => decide(g, e.id, { kind: 'component', mode: 'modernize' })).toThrow();
    }
    expect(() => decide(g, e.id, { kind: 'component', mode: 'defer', years: 9 })).toThrow();
    g = undo(defer);
    expect(g.pendingEvents.some((x) => x.id === e.id)).toBe(true);
  });

  it('planFromLog ignores mismatched entries and hold/renew/maxRent choices', () => {
    const g = playTo(random(), 12);
    const plan = planFromLog(g.decisions);
    expect(plan.sellYear).toBeUndefined();
    expect(plan.quickRelets).toEqual({});
  });
});

function playToEvent(s: GameState, kind: string, maxYear: number): GameState {
  let g = s;
  while (!g.ended && g.currentYear < maxYear) {
    if (g.pendingEvents.some((e) => e.kind === kind)) return g;
    for (const e of g.pendingEvents) g = decide(g, e.id, defaultChoice(e.kind));
    g = advance(g, 1);
  }
  return g;
}
