import type { HistoricalScenarioId } from '../config/history/scenarios';
import {
  marketYearsFromPaths,
  simulatePath,
  type MarketYear,
  type PathResult,
} from '../engine/path';
import { simulateMarketPaths } from '../market/paths';
import { drawPathEvents } from '../mc/events';
import { runMonteCarlo } from '../mc/run';
import type { ScenarioInput } from '../schema/input';
import type { YearState } from '../schema/output';
import { pathAtQuantile } from '../stats';
import { GAME_ASSUMPTIONS, type FixedTerm, type LoanTerm } from '../config/defaults/game';
import { historicalMarket } from './history';
import {
  compilePlan,
  componentSchedule,
  emptyPlan,
  refixSchedule,
  type BaseContext,
  type Plan,
} from './plan';
import { offeredRate } from './rates';

export type GameSource =
  | { kind: 'random'; seed: number; pathIndex: number }
  | { kind: 'quantile'; q: 0.1 | 0.5 | 0.9; seed: number; paths: number }
  | { kind: 'historical'; scenarioId: HistoricalScenarioId };

interface EventBase {
  /** Deterministic id `<kind>:<calendarYear>:<key>`. */
  id: string;
  /** Simulation year (1-based) the event belongs to. */
  year: number;
  calendarYear: number;
  /** Must be decided before the year can be simulated. */
  required: boolean;
}

export interface RefixEvent extends EventBase {
  kind: 'refix';
  trancheId: string;
  trancheLabel: string;
  /** Month (1–12) from which the new rate applies. */
  month: number;
  /** Debt outstanding at the start of the year (all tranches). */
  outstandingDebt: number;
  /** Rate under the scenario's follow-up rule (no decision). */
  scenarioRate: number;
  offers: { term: LoanTerm; rate: number }[];
  /** Contractual Sondertilgung right per year (EUR). */
  maxSpecialRepayment: number;
}

export interface TurnoverEvent extends EventBase {
  kind: 'turnover';
  unitId: string;
  unitLabel: string;
  /** Vacancy (months) of this path's turnover when letting at the maximum permitted rent. */
  vacancyMonths: number;
  quickVacancyMonths: number;
  discountRange: [number, number];
  rentControlArea: boolean;
}

export interface ComponentEvent extends EventBase {
  kind: 'component';
  componentIndex: number;
  componentType: string;
  label: string;
  cost: number;
  paidFromWegReserve: boolean;
  canDefer: boolean;
  canModernize: boolean;
  /** Extra investment for an energetic upgrade (Herstellungsaufwand, levied under § 559 BGB). */
  modernizationExtraCost: number;
  /** § 559 Abs. 1 BGB: 8 % of the levied cost per year (before the cap of § 559 Abs. 3a BGB). */
  modernizationAnnualLevy: number;
}

/** Optional end-of-year decision for the year just completed: hold, sell or cash-out refinance. */
export interface AnnualEvent extends EventBase {
  kind: 'annual';
  marketValue: number;
  outstandingDebt: number;
  ltv: number | null;
  canRefinance: boolean;
  refinanceOffers: { term: FixedTerm; rate: number }[];
  defaultTargetLtv: number;
}

export type GameEvent = RefixEvent | TurnoverEvent | ComponentEvent | AnnualEvent;

export type GameChoice =
  | { kind: 'refix'; term: LoanTerm | 'scenario'; specialRepayment?: number }
  | { kind: 'turnover'; mode: 'maxRent' }
  | { kind: 'turnover'; mode: 'quick'; discount: number }
  | { kind: 'component'; mode: 'renew' }
  | { kind: 'component'; mode: 'defer'; years: number }
  | { kind: 'component'; mode: 'modernize' }
  | { kind: 'annual'; mode: 'hold' }
  | { kind: 'annual'; mode: 'sell' }
  | { kind: 'annual'; mode: 'refinance'; targetLtv: number; term: FixedTerm };

export interface DecisionLogEntry {
  eventId: string;
  calendarYear: number;
  year: number;
  /** `currentYear` when the decision was taken. */
  atYear: number;
  event: GameEvent;
  choice: GameChoice;
}

interface UndoSnapshot {
  currentYear: number;
  decisionsLength: number;
  pendingEvents: GameEvent[];
  ended: boolean;
}

/** Complete, JSON-serialisable game state (store / undo by value). */
export interface GameState {
  version: 1;
  /** Scenario as played: `exit.holdingPeriod` = horizon (the player decides when to sell). */
  input: ScenarioInput;
  source: GameSource;
  market: MarketYear[];
  /** Path randomness (tenant turnovers, cost factors, levies, ETF returns) of (ctxSeed, pathIndex). */
  baseContext: BaseContext;
  ctxSeed: number;
  pathIndex: number;
  /** Completed simulation years (0 = before year 1). */
  currentYear: number;
  decisions: DecisionLogEntry[];
  /** Required events of year currentYear + 1 that are not decided yet. */
  pendingEvents: GameEvent[];
  /** Sold or horizon reached. */
  ended: boolean;
  history: UndoSnapshot[];
}

export interface GameKpis {
  year: number;
  calendarYear: number;
  effectiveRent: number;
  cashFlowBeforeTax: number;
  cashFlowAfterTax: number;
  outstandingDebt: number;
  marketValue: number;
  netWorth: number;
  cumulativeLiquidity: number;
  ltv: number | null;
  dscr: number | null;
  marketRate: number;
}

export interface GameView {
  yearsSoFar: YearState[];
  kpis: GameKpis | null;
  /** Pending required events plus the optional end-of-year decision (if any). */
  upcoming: GameEvent[];
  ended: boolean;
  /** Present once the game ended: summary of the played path (exit = sale year). */
  result?: PathResult['summary'];
  equity0: number;
}

// ---------------------------------------------------------------------------------------------------------------

function seedInfo(s: GameState) {
  return { seed: s.ctxSeed, pathIndex: s.pathIndex };
}

/** Decision log → neutral plan. */
export function planFromLog(log: DecisionLogEntry[]): Plan {
  const plan = emptyPlan();
  for (const d of log) {
    const e = d.event;
    const c = d.choice;
    if (e.kind === 'refix' && c.kind === 'refix') {
      if (c.term !== 'scenario') (plan.refixChoices[e.trancheId] ??= {})[e.calendarYear] = c.term;
      if (c.specialRepayment !== undefined && c.specialRepayment > 0)
        (plan.specialRepayments[e.trancheId] ??= {})[e.calendarYear] = c.specialRepayment;
    } else if (e.kind === 'turnover' && c.kind === 'turnover') {
      if (c.mode === 'quick') (plan.quickRelets[e.unitId] ??= {})[e.calendarYear] = c.discount;
    } else if (e.kind === 'component' && c.kind === 'component') {
      if (c.mode !== 'renew') {
        (plan.components[e.componentIndex] ??= {})[e.calendarYear] =
          c.mode === 'defer' ? { mode: 'defer', years: c.years } : { mode: 'modernize' };
      }
    } else if (e.kind === 'annual' && c.kind === 'annual') {
      if (c.mode === 'sell') plan.sellYear = e.calendarYear;
      else if (c.mode === 'refinance')
        plan.cashOuts[e.calendarYear] = { targetLtv: c.targetLtv, term: c.term };
    }
  }
  return plan;
}

function run(s: GameState): PathResult {
  const c = compilePlan(s.input, s.market, s.baseContext, planFromLog(s.decisions), seedInfo(s));
  return simulatePath(c.input, s.market, c.ctx);
}

function marketPath(input: ScenarioInput, seed: number, pathIndex: number): MarketYear[] {
  const sim = input.simulation;
  const mp = simulateMarketPaths({ ...sim, seed }, { paths: pathIndex + 1 });
  return marketYearsFromPaths(mp, pathIndex, sim.startYear);
}

function baseContextFor(
  input: ScenarioInput,
  seed: number,
  pathIndex: number,
  market: MarketYear[],
): BaseContext {
  const ev = drawPathEvents(input, seed, pathIndex, market);
  return {
    leaseEvents: ev.leaseEvents,
    componentCostFactors: ev.componentCostFactors,
    renewalYearOverrides: ev.renewalYearOverrides,
    specialLevies: ev.specialLevies,
    etfReturns: ev.etfReturns,
  };
}

/**
 * Starts a game. Market path and path events are those of the Monte Carlo engine for (seed, pathIndex) (Common Random
 * Numbers), so a quantile path is exactly the Monte Carlo path whose terminal wealth (scenario holding period) is
 * closest to the quantile. Historical replay: `historicalMarket` + the events of path 0 of the scenario seed.
 */
export function createGame(input: ScenarioInput, opts: { source: GameSource }): GameState {
  const src = opts.source;
  const sim = input.simulation;
  let market: MarketYear[];
  let seed: number;
  let pathIndex: number;
  if (src.kind === 'historical') {
    market = historicalMarket(src.scenarioId, input);
    seed = sim.seed;
    pathIndex = 0;
  } else {
    seed = src.seed;
    if (src.kind === 'random') {
      if (!Number.isInteger(src.pathIndex) || src.pathIndex < 0)
        throw new RangeError('pathIndex must be a non-negative integer');
      pathIndex = src.pathIndex;
    } else {
      const mc = runMonteCarlo(input, { paths: src.paths, seed });
      pathIndex = pathAtQuantile(mc.terminalWealthProperty, src.q);
      if (pathIndex < 0) throw new Error('no finite terminal wealth');
    }
    market = marketPath(input, seed, pathIndex);
  }
  const gameInput: ScenarioInput = {
    ...input,
    exit: { ...input.exit, holdingPeriod: sim.horizonYears },
  };
  const s: GameState = {
    version: 1,
    input: gameInput,
    source: src,
    market,
    baseContext: baseContextFor(input, seed, pathIndex, market),
    ctxSeed: seed,
    pathIndex,
    currentYear: 0,
    decisions: [],
    pendingEvents: [],
    ended: false,
    history: [],
  };
  return { ...s, pendingEvents: detectEvents(s, run(s)) };
}

/**
 * Required events of year currentYear + 1, derived from a dry run of the current decision log (no look-ahead for the
 * player: only the event itself is revealed, not its outcome):
 * - Zinsbindungsende: refix schedule of every original tranche (end of the fixed period, then the chosen terms), if
 *   debt is outstanding at the start of the year;
 * - Mieterwechsel: the path's turnover events (from the handover year on);
 * - Bauteil fällig: component renewals from the capex schedule incl. the path's premature failures and earlier
 *   deferrals.
 * Already decided events are skipped.
 */
export function detectEvents(s: GameState, dry: PathResult): GameEvent[] {
  const input = s.input;
  const { startYear, horizonYears: H } = input.simulation;
  const t = s.currentYear + 1;
  if (s.ended || t > H) return [];
  const cy = startYear + t - 1;
  const decided = new Set(s.decisions.map((d) => d.eventId));
  const plan = planFromLog(s.decisions);
  const out: GameEvent[] = [];
  const prev = t >= 2 ? dry.years[t - 2] : undefined;
  const debtStart = prev
    ? prev.outstandingDebt
    : input.financing.tranches.reduce((a, tr) => a + tr.principal, 0);

  // Zinsbindungsende
  const schedule = refixSchedule(input, s.market, plan);
  for (const tr of input.financing.tranches) {
    const start = schedule[tr.id]?.find((x) => x.calendarYear === cy);
    if (!start || debtStart <= 0) continue;
    const id = `refix:${cy}:${tr.id}`;
    if (decided.has(id)) continue;
    const terms: LoanTerm[] = [5, 10, 15, 'variable'];
    out.push({
      id,
      kind: 'refix',
      year: t,
      calendarYear: cy,
      required: true,
      trancheId: tr.id,
      trancheLabel: tr.label ?? tr.id,
      month: start.month,
      outstandingDebt: debtStart,
      scenarioRate:
        input.financing.followUp.mode === 'fixed'
          ? input.financing.followUp.interestRate
          : s.market[t - 1]!.interestRate + input.financing.followUp.bankMargin,
      offers: terms.map((term) => ({ term, rate: offeredRate(input, s.market, cy, term) })),
      maxSpecialRepayment: tr.specialRepaymentRightRate * tr.principal,
    });
  }

  // Mieterwechsel
  const handoverYear = Number(input.purchase.handoverDate.slice(0, 4));
  const q = GAME_ASSUMPTIONS.value.quickRelet;
  for (const unit of input.property.units) {
    const ev = s.baseContext.leaseEvents[unit.id]?.find((e) => e.calendarYear === cy);
    if (!ev?.turnover || cy < handoverYear) continue;
    const id = `turnover:${cy}:${unit.id}`;
    if (decided.has(id)) continue;
    out.push({
      id,
      kind: 'turnover',
      year: t,
      calendarYear: cy,
      required: true,
      unitId: unit.id,
      unitLabel: unit.label,
      vacancyMonths: ev.vacancyMonths,
      quickVacancyMonths: ev.vacancyMonths * q.vacancyFactor,
      discountRange: [q.minDiscount, q.maxDiscount],
      rentControlArea: unit.lease.rentControlArea,
    });
  }

  // Bauteil fällig
  const a = GAME_ASSUMPTIONS.value;
  for (const due of componentSchedule(input, s.market, s.baseContext, plan, seedInfo(s))) {
    if (due.calendarYear !== cy) continue;
    const id = `component:${cy}:${due.index}`;
    if (decided.has(id)) continue;
    const extra = due.cost * (a.modernizationCostFactor - 1);
    out.push({
      id,
      kind: 'component',
      year: t,
      calendarYear: cy,
      required: true,
      componentIndex: due.index,
      componentType: due.type,
      label: due.label,
      cost: due.cost,
      paidFromWegReserve: due.paidFromWegReserve,
      canDefer: due.first && t < H,
      canModernize: a.modernizableComponents.includes(due.type),
      modernizationExtraCost: extra,
      modernizationAnnualLevy: 0.08 * extra,
    });
  }
  return out;
}

function annualEvent(s: GameState, dry: PathResult): AnnualEvent | null {
  const { startYear, horizonYears: H } = s.input.simulation;
  const t = s.currentYear;
  if (s.ended || t < 1 || t >= H) return null;
  const cy = startYear + t - 1;
  const row = dry.years[t - 1];
  if (!row) return null;
  const terms: FixedTerm[] = [5, 10, 15];
  return {
    id: `annual:${cy}`,
    kind: 'annual',
    year: t,
    calendarYear: cy,
    required: false,
    marketValue: row.marketValue,
    outstandingDebt: row.outstandingDebt,
    ltv: row.ltv,
    canRefinance: !s.decisions.some((d) => d.eventId === `annual:${cy}`),
    refinanceOffers: terms.map((term) => ({
      term,
      rate: offeredRate(s.input, s.market, cy + 1, term),
    })),
    defaultTargetLtv: GAME_ASSUMPTIONS.value.defaultTargetLtv,
  };
}

function snapshot(s: GameState): UndoSnapshot {
  return {
    currentYear: s.currentYear,
    decisionsLength: s.decisions.length,
    pendingEvents: s.pendingEvents,
    ended: s.ended,
  };
}

/**
 * Advances up to `years` years. Stops early (returning the state with `pendingEvents`) as soon as the next year has a
 * required event that is not decided yet; each simulated year is one undo step.
 */
export function advance(state: GameState, years = 1): GameState {
  let s = state;
  const H = s.input.simulation.horizonYears;
  for (let k = 0; k < years; k++) {
    if (s.ended || s.pendingEvents.length > 0) break;
    const currentYear = s.currentYear + 1;
    const next: GameState = {
      ...s,
      currentYear,
      history: [...s.history, snapshot(s)],
      ended: currentYear >= H,
      pendingEvents: [],
    };
    s = next.ended ? next : { ...next, pendingEvents: detectEvents(next, run(next)) };
  }
  return s;
}

function validateChoice(e: GameEvent, c: GameChoice): void {
  if (e.kind !== c.kind) throw new Error(`choice ${c.kind} does not fit event ${e.kind}`);
  const a = GAME_ASSUMPTIONS.value;
  if (c.kind === 'refix' && c.specialRepayment !== undefined && !(c.specialRepayment >= 0))
    throw new RangeError('specialRepayment must be ≥ 0');
  if (c.kind === 'turnover' && c.mode === 'quick') {
    if (!(c.discount >= a.quickRelet.minDiscount && c.discount <= a.quickRelet.maxDiscount))
      throw new RangeError('discount out of range');
  }
  if (c.kind === 'component' && e.kind === 'component') {
    if (c.mode === 'defer' && (!e.canDefer || !(c.years >= 1 && c.years <= a.deferral.maxYears)))
      throw new RangeError('deferral not allowed');
    if (c.mode === 'modernize' && !e.canModernize)
      throw new RangeError('modernization not offered');
  }
  if (c.kind === 'annual' && c.mode === 'refinance') {
    if (!(c.targetLtv > 0 && c.targetLtv <= 1)) throw new RangeError('targetLtv must be in (0, 1]');
    if (e.kind === 'annual' && !e.canRefinance) throw new RangeError('refinancing not possible');
  }
}

/** Records a choice for a pending event or for the optional end-of-year event (`annual:<calendarYear>`). */
export function decide(state: GameState, eventId: string, choice: GameChoice): GameState {
  if (state.ended) throw new Error('game has ended');
  let event: GameEvent | undefined = state.pendingEvents.find((e) => e.id === eventId);
  if (!event) {
    const ann = annualEvent(state, run(state));
    if (ann && ann.id === eventId && !state.decisions.some((d) => d.eventId === eventId))
      event = ann;
  }
  if (!event) throw new Error(`event ${eventId} is not open`);
  validateChoice(event, choice);
  const entry: DecisionLogEntry = {
    eventId,
    calendarYear: event.calendarYear,
    year: event.year,
    atYear: state.currentYear,
    event,
    choice,
  };
  const ended = choice.kind === 'annual' && choice.mode === 'sell';
  const next: GameState = {
    ...state,
    decisions: [...state.decisions, entry],
    history: [...state.history, snapshot(state)],
    ended,
    pendingEvents: [],
  };
  return ended ? next : { ...next, pendingEvents: detectEvents(next, run(next)) };
}

/** Zurück: undoes the last step (one simulated year or one decision); restores the previous state exactly. */
export function undo(state: GameState): GameState {
  const last = state.history[state.history.length - 1];
  if (!last) return state;
  return {
    ...state,
    currentYear: last.currentYear,
    decisions: state.decisions.slice(0, last.decisionsLength),
    pendingEvents: last.pendingEvents,
    ended: last.ended,
    history: state.history.slice(0, -1),
  };
}

/** Years played so far, KPIs and upcoming events; re-runs `simulatePath` with the decision log (≈ 1 ms). */
export function view(state: GameState): GameView {
  const r = run(state);
  const yearsSoFar = r.years.slice(0, state.currentYear);
  const last = yearsSoFar[yearsSoFar.length - 1];
  const kpis: GameKpis | null = last
    ? {
        year: last.year,
        calendarYear: last.calendarYear,
        effectiveRent: last.effectiveRent,
        cashFlowBeforeTax: last.cashFlowBeforeTax,
        cashFlowAfterTax: last.cashFlowAfterTax,
        outstandingDebt: last.outstandingDebt,
        marketValue: last.marketValue,
        netWorth: last.netWorth,
        cumulativeLiquidity: last.cumulativeLiquidity,
        ltv: last.ltv,
        dscr: last.dscr,
        marketRate: state.market[last.year - 1]!.interestRate,
      }
    : null;
  const ann = annualEvent(state, r);
  const upcoming: GameEvent[] = [...state.pendingEvents];
  if (ann && ann.canRefinance) upcoming.push(ann);
  return {
    yearsSoFar,
    kpis,
    upcoming,
    ended: state.ended,
    ...(state.ended ? { result: r.summary } : {}),
    equity0: r.summary.equity0,
  };
}
