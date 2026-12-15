import type { MarketYear } from '../engine/path';
import type { ScenarioInput } from '../schema/input';
import { GAME_ASSUMPTIONS, type LoanTerm } from '../config/defaults/game';

/** Bank margin over the model market rate: the scenario's (follow-up mode 'model') or the game default. */
export function bankMarginOf(input: ScenarioInput): number {
  const fu = input.financing.followUp;
  return fu.mode === 'model' ? fu.bankMargin : GAME_ASSUMPTIONS.value.defaultBankMargin;
}

/** Market index of a calendar year, clamped to the path. */
export function marketAt(
  market: MarketYear[],
  startYear: number,
  calendarYear: number,
): MarketYear {
  const t = Math.min(Math.max(calendarYear - startYear, 0), market.length - 1);
  return market[t]!;
}

/** Nominal rate offered for a new period of `term` starting in `calendarYear` (market + margin + term premium). */
export function offeredRate(
  input: ScenarioInput,
  market: MarketYear[],
  calendarYear: number,
  term: LoanTerm,
): number {
  const m = marketAt(market, input.simulation.startYear, calendarYear);
  return Math.max(
    0,
    m.interestRate + bankMarginOf(input) + GAME_ASSUMPTIONS.value.termPremium[term],
  );
}

/** Rate of the scenario's own follow-up rule (what happens without a decision). */
export function scenarioFollowUpRate(
  input: ScenarioInput,
  market: MarketYear[],
  calendarYear: number,
): number {
  const fu = input.financing.followUp;
  if (fu.mode === 'fixed') return fu.interestRate;
  return marketAt(market, input.simulation.startYear, calendarYear).interestRate + fu.bankMargin;
}
