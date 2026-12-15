import { COMPONENT_LABELS, COMPONENT_LIFETIMES } from '../config/defaults/component-lifetimes';
import {
  costIndexPath,
  type Decisions,
  type MarketYear,
  type PathContext,
  type SpecialLevy,
} from '../engine/path';
import { streamRng } from '../random/rng';
import type { LeaseEvents } from '../rent/lease';
import type { BuildingComponent, ScenarioInput } from '../schema/input';
import { absoluteMonth } from '../util/date';
import { GAME_ASSUMPTIONS, type FixedTerm, type LoanTerm } from '../config/defaults/game';
import { offeredRate, scenarioFollowUpRate } from './rates';

/**
 * Path randomness of a game / rule run (JSON-serialisable subset of `PathContext`, identical to what the Monte Carlo
 * engine draws for the same (seed, path)).
 */
export interface BaseContext {
  leaseEvents: Record<string, LeaseEvents[]>;
  componentCostFactors: Record<string, number>;
  renewalYearOverrides: Record<string, number>;
  specialLevies: SpecialLevy[];
  etfReturns: number[];
  initialPriceMultiple?: number;
}

/** Choice for a due component: renew now, defer by 1–3 years, or renew plus energetic modernization (§ 559 BGB). */
export type ComponentMode =
  { mode: 'renew' } | { mode: 'defer'; years: number } | { mode: 'modernize' };

/**
 * Neutral, decision-source-independent plan (from the game's decision log or from rules). Keys: calendar years.
 * Everything here is applied by `compilePlan`.
 */
export interface Plan {
  /** Term of the follow-up period starting in a calendar year, per tranche id. */
  refixChoices: Record<string, Record<number, LoanTerm>>;
  /** Term for every tranche refixing in a calendar year (rule mode); per-tranche choices take precedence. */
  refixTermAll: Record<number, LoanTerm>;
  /** Requested special repayment per tranche and calendar year (Infinity = maximum allowed by the contract). */
  specialRepayments: Record<string, Record<number, number>>;
  /** Requested special repayment for every original tranche (rule mode). */
  specialRepaymentAll: Record<number, number>;
  /** Sale at the end of this calendar year. */
  sellYear?: number;
  /** Cash-out refinancing at the end of a calendar year. */
  cashOuts: Record<number, { targetLtv: number; term: FixedTerm }>;
  /** "Schnell vermieten" per unit id and turnover year: discount on the permitted rent. */
  quickRelets: Record<string, Record<number, number>>;
  /** Choice per component index (position in `property.components`) and due calendar year. */
  components: Record<number, Record<number, ComponentMode>>;
}

export function emptyPlan(): Plan {
  return {
    refixChoices: {},
    refixTermAll: {},
    specialRepayments: {},
    specialRepaymentAll: {},
    cashOuts: {},
    quickRelets: {},
    components: {},
  };
}

export interface RefixStart {
  calendarYear: number;
  /** 1-based month in which the new rate applies. */
  month: number;
  /** 'scenario' = the scenario's follow-up rule (no decision). */
  term: LoanTerm | 'scenario';
  /** Locked rate of the period ('variable': rate of its first year, re-fixed yearly). */
  rate: number;
}

/** First disbursement month (absolute) of a tranche. */
function firstMonthOf(input: ScenarioInput, trancheIdx: number): number {
  const tr = input.financing.tranches[trancheIdx]!;
  const dates = tr.disbursements?.map((d) => d.date) ?? [input.purchase.handoverDate];
  return Math.min(...dates.map(absoluteMonth));
}

function termOf(plan: Plan, trancheId: string, cy: number): LoanTerm | 'scenario' {
  return plan.refixChoices[trancheId]?.[cy] ?? plan.refixTermAll[cy] ?? 'scenario';
}

/**
 * Follow-up periods per original tranche given the plan: the first refix is the end of the tranche's fixed-rate period
 * (month of first disbursement + fixedRatePeriodYears, like the loan module); afterwards the chosen term (or the
 * scenario's followUpFixedRatePeriodYears, or 1 year for a variable loan). Bullet / KfW tranches stop at their term.
 * Refixes of cash-out tranches are not tracked (they follow the scenario rule).
 */
export function refixSchedule(
  input: ScenarioInput,
  market: MarketYear[],
  plan: Plan,
): Record<string, RefixStart[]> {
  const { startYear, horizonYears: H } = input.simulation;
  const end = startYear + H;
  const fuYears = input.financing.followUpFixedRatePeriodYears;
  const out: Record<string, RefixStart[]> = {};
  input.financing.tranches.forEach((tr, i) => {
    const first = firstMonthOf(input, i);
    const termEnd = tr.type === 'annuity' ? Infinity : first + 12 * tr.termYears - 1;
    const starts: RefixStart[] = [];
    let m = first + 12 * tr.fixedRatePeriodYears;
    while (m < end * 12 && m <= termEnd) {
      const cy = Math.floor(m / 12);
      const term = termOf(plan, tr.id, cy);
      const rate =
        term === 'scenario'
          ? scenarioFollowUpRate(input, market, cy)
          : offeredRate(input, market, cy, term);
      starts.push({ calendarYear: cy, month: m - cy * 12 + 1, term, rate });
      const step =
        term === 'scenario'
          ? fuYears
          : term === 'variable'
            ? GAME_ASSUMPTIONS.value.variableReviewYears
            : term;
      m += 12 * step;
    }
    out[tr.id] = starts;
  });
  return out;
}

/** Period in force in `cy` for a tranche (null before the first refix). */
export function periodInForce(starts: RefixStart[], cy: number): RefixStart | null {
  let cur: RefixStart | null = null;
  for (const s of starts) {
    if (s.calendarYear <= cy) cur = s;
    else break;
  }
  return cur;
}

/** Does the plan need yearly refixes in the loan module (a chosen term that differs from the scenario's)? */
function needsYearlyRefix(input: ScenarioInput, schedule: Record<string, RefixStart[]>): boolean {
  const fu = input.financing.followUpFixedRatePeriodYears;
  return Object.values(schedule).some((starts) =>
    starts.some((s) => s.term !== 'scenario' && (s.term === 'variable' || s.term !== fu)),
  );
}

export interface DueComponent {
  /** Index in `property.components`. */
  index: number;
  type: BuildingComponent['type'];
  label: string;
  calendarYear: number;
  /** Investor's share of the renewal cost incl. cost index and path cost factor (EUR). */
  cost: number;
  paidFromWegReserve: boolean;
  /** True for the first renewal within the horizon (only that one can be deferred, see `compilePlan`). */
  first: boolean;
}

/** Component renewals within the horizon given the path's overrides and the plan's deferrals (as in capex). */
export function componentSchedule(
  input: ScenarioInput,
  market: MarketYear[],
  base: BaseContext,
  plan: Plan,
  seedInfo?: { seed: number; pathIndex: number },
): DueComponent[] {
  const { startYear, horizonYears: H } = input.simulation;
  const endYear = startYear + H - 1;
  const ov = componentOverrides(input, base, plan, market, seedInfo);
  const costIdx = costIndexPath(input, market, 'inflationLinked');
  const out: DueComponent[] = [];
  input.property.components.forEach((c, index) => {
    const lifetime = COMPONENT_LIFETIMES.value[c.type];
    const firstYear = ov.renewal[c.type] ?? startYear + Math.floor(c.remainingLifeYears);
    const factor = ov.cost[c.type] ?? 1;
    let first = true;
    for (let y = firstYear; y <= endYear; y += lifetime) {
      if (y < startYear) continue;
      const cost =
        c.renewalCostPerSqm *
        input.property.livingArea *
        c.costShare *
        costIdx[y - startYear]! *
        factor;
      if (cost > 0) {
        out.push({
          index,
          type: c.type,
          label: COMPONENT_LABELS[c.type],
          calendarYear: y,
          cost,
          paidFromWegReserve: c.paidFromWegReserve,
          first,
        });
      }
      first = false;
    }
  });
  return out.sort((a, b) => a.calendarYear - b.calendarYear || a.index - b.index);
}

/** Damage draws of a deferral: year of the first consequential damage within the deferred years, or null. */
export function deferralDamageYear(
  seed: number,
  pathIndex: number,
  componentIndex: number,
  dueYear: number,
  years: number,
): number | null {
  const p = GAME_ASSUMPTIONS.value.deferral.damageProbabilityPerYear;
  // Own substream per (component, due year), stream ids ≥ 1000 (disjoint from market / Monte Carlo streams).
  const rng = streamRng(seed, pathIndex, 1000 + componentIndex * 100 + (dueYear % 100));
  for (let j = 0; j < years; j++) if (rng.next() < p) return dueYear + j;
  return null;
}

interface ComponentEffects {
  renewal: Record<string, number>;
  cost: Record<string, number>;
  /** Extra rent-loss rate per calendar year (all units). */
  rentLoss: Record<number, number>;
  modernizations: Record<string, { date: string; cost: number }[]>;
}

/**
 * Effects of component choices. Deferral of the first renewal moves `renewalYearOverrides` (later cycles shift with
 * it); with consequential damage (`deferralDamageYear`) the renewal costs × damageCostFactor and every year from the
 * damage until the renewal carries an extra rent loss (Mietminderung, § 536 BGB). A modernization keeps the
 * like-for-like renewal (maintenance) and adds the extra cost of the energetic upgrade as a modernization per unit
 * (pro rata by living area): only that share is levied under § 559 BGB, because § 559 Abs. 2 BGB excludes the
 * maintenance share; for tax it is Herstellungsaufwand.
 */
function componentOverrides(
  input: ScenarioInput,
  base: BaseContext,
  plan: Plan,
  market: MarketYear[],
  seedInfo?: { seed: number; pathIndex: number },
): ComponentEffects {
  const renewal = { ...base.renewalYearOverrides };
  const cost = { ...base.componentCostFactors };
  const rentLoss: Record<number, number> = {};
  const modernizations: Record<string, { date: string; cost: number }[]> = {};
  const a = GAME_ASSUMPTIONS.value;
  const { startYear } = input.simulation;
  const choices = Object.entries(plan.components)
    .flatMap(([idx, byYear]) =>
      Object.entries(byYear).map(([y, c]) => ({ index: Number(idx), year: Number(y), c })),
    )
    .sort((x, y) => x.year - y.year);
  for (const { index, year, c } of choices) {
    const comp = input.property.components[index];
    if (!comp) continue;
    if (c.mode === 'defer') {
      const years = Math.min(Math.max(1, Math.round(c.years)), a.deferral.maxYears);
      renewal[comp.type] = year + years;
      if (seedInfo) {
        const dmg = deferralDamageYear(seedInfo.seed, seedInfo.pathIndex, index, year, years);
        if (dmg !== null) {
          cost[comp.type] = (cost[comp.type] ?? 1) * a.deferral.damageCostFactor;
          for (let y = dmg; y < year + years; y++)
            rentLoss[y] = (rentLoss[y] ?? 0) + a.deferral.damageRentLossRate;
        }
      }
    } else if (c.mode === 'modernize') {
      const costIdx = costIndexPath(input, market, 'inflationLinked');
      const t = Math.min(Math.max(year - startYear, 0), costIdx.length - 1);
      const renewalCost =
        comp.renewalCostPerSqm *
        input.property.livingArea *
        comp.costShare *
        costIdx[t]! *
        (cost[comp.type] ?? 1);
      const extra = renewalCost * (a.modernizationCostFactor - 1);
      if (extra <= 0) continue;
      for (const u of input.property.units) {
        (modernizations[u.id] ??= []).push({
          date: `${year}-07-01`,
          cost: (extra * u.livingArea) / input.property.livingArea,
        });
      }
    }
  }
  return { renewal, cost, rentLoss, modernizations };
}

export interface Compiled {
  input: ScenarioInput;
  ctx: PathContext;
  schedule: Record<string, RefixStart[]>;
}

/**
 * Translates a plan into `simulatePath` arguments (input with possibly yearly refixes, context incl. `Decisions`).
 *
 * Loan terms: the loan module only knows one follow-up period length. If a chosen term differs from the scenario's,
 * the loan is refixed every year (`followUpFixedRatePeriodYears = 1`) and `followUpRate` returns the rate locked at
 * the start of the chosen period (variable: the current year's short rate). With an unchanged rate the module keeps
 * the instalment, so this reproduces the chosen period exactly. LIMITATION: `followUpRepaymentRate` is dropped in that
 * mode (the instalment is kept, raised to the minimum follow-up repayment if needed), and KfW instalments are
 * re-levelled yearly.
 *
 * Tenant turnovers: "schnell vermieten" shortens the path's vacancy to vacancyFactor × vacancy and is emulated as an
 * extra rent-loss rate equal to the discount until the unit's next turnover (half-year weighted in the turnover year,
 * turnover on 1 July). `Decisions.reletDiscount` is per unit for the whole path and would change earlier re-lettings.
 */
export function compilePlan(
  input: ScenarioInput,
  market: MarketYear[],
  base: BaseContext,
  plan: Plan,
  seedInfo: { seed: number; pathIndex: number },
  opts: { forceYearlyRefix?: boolean } = {},
): Compiled {
  const { startYear, horizonYears: H } = input.simulation;
  const schedule = refixSchedule(input, market, plan);
  const yearly = opts.forceYearlyRefix === true || needsYearlyRefix(input, schedule);
  let simInput = input;
  if (yearly) {
    const financing = { ...input.financing, followUpFixedRatePeriodYears: 1 };
    delete financing.followUpRepaymentRate;
    simInput = { ...input, financing };
  }

  const comp = componentOverrides(input, base, plan, market, seedInfo);

  // ---- lease events ----
  const leaseEvents: Record<string, LeaseEvents[]> = {};
  for (const unit of input.property.units) {
    const evs = base.leaseEvents[unit.id];
    const byYear = new Map<number, LeaseEvents>();
    for (const e of evs ?? []) byYear.set(e.calendarYear, { ...e });
    const extra: Record<number, number> = { ...comp.rentLoss };
    const relets = plan.quickRelets[unit.id] ?? {};
    for (const [ys, discount] of Object.entries(relets)) {
      const y = Number(ys);
      const ev = byYear.get(y);
      if (!ev?.turnover) continue;
      ev.vacancyMonths *= GAME_ASSUMPTIONS.value.quickRelet.vacancyFactor;
      const vac = Math.min(ev.vacancyMonths, 12);
      extra[y] = (extra[y] ?? 0) + (discount * Math.max(0, 6 - vac)) / Math.max(1e-9, 12 - vac);
      for (let s = y + 1; s < startYear + H; s++) {
        const next = byYear.get(s);
        if (next?.turnover) {
          extra[s] = (extra[s] ?? 0) + discount * 0.5;
          break;
        }
        extra[s] = (extra[s] ?? 0) + discount;
      }
    }
    for (const [ys, x] of Object.entries(extra)) {
      const y = Number(ys);
      if (y < startYear || y >= startYear + H || x === 0) continue;
      const ev = byYear.get(y) ?? {
        calendarYear: y,
        turnover: false,
        vacancyMonths: 0,
        rentLossRate: unit.lease.rentLossRate,
      };
      ev.rentLossRate = Math.min(1, ev.rentLossRate + x);
      byYear.set(y, ev);
    }
    if (byYear.size > 0) {
      leaseEvents[unit.id] = [...byYear.values()].sort((a, b) => a.calendarYear - b.calendarYear);
    }
  }

  // ---- decisions ----
  const decisions: Decisions = {};
  const trancheIds = new Set(input.financing.tranches.map((t) => t.id));
  const hasRefixChoice = Object.values(schedule).some((s) => s.some((x) => x.term !== 'scenario'));
  if (yearly || hasRefixChoice) {
    decisions.followUpRate = (cy, trancheId) => {
      const starts = schedule[trancheId];
      if (!starts) return undefined;
      const cur = periodInForce(starts, cy);
      if (!cur) return undefined;
      if (cur.term === 'variable') return offeredRate(input, market, cy, 'variable');
      return cur.rate;
    };
  }
  const hasSpecial =
    Object.keys(plan.specialRepaymentAll).length > 0 ||
    Object.values(plan.specialRepayments).some((r) => Object.keys(r).length > 0);
  if (hasSpecial) {
    decisions.specialRepayment = (cy, trancheId) => {
      if (!trancheIds.has(trancheId)) return 0;
      return (plan.specialRepayments[trancheId]?.[cy] ?? 0) + (plan.specialRepaymentAll[cy] ?? 0);
    };
  }
  if (plan.sellYear !== undefined) {
    const sy = plan.sellYear;
    decisions.sellAtEndOfYear = (cy) => cy === sy;
  }
  if (Object.keys(plan.cashOuts).length > 0) {
    decisions.cashOutRefinance = (cy) => {
      const c = plan.cashOuts[cy];
      if (!c) return null;
      return {
        targetLtv: c.targetLtv,
        interestRate: offeredRate(input, market, cy + 1, c.term),
        fixedRatePeriodYears: c.term,
        initialRepaymentRate: GAME_ASSUMPTIONS.value.cashOutRepaymentRate,
      };
    };
  }
  if (Object.keys(comp.modernizations).length > 0) decisions.modernizations = comp.modernizations;

  const ctx: PathContext = {
    leaseEvents,
    componentCostFactors: comp.cost,
    renewalYearOverrides: comp.renewal,
    specialLevies: base.specialLevies,
    etfReturns: base.etfReturns,
    costIndexMode: 'inflationLinked',
    exitMatrixIrr: false,
    ...(base.initialPriceMultiple !== undefined
      ? { initialPriceMultiple: base.initialPriceMultiple }
      : {}),
    decisions,
  };
  return { input: simInput, ctx, schedule };
}
