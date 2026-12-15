import { simulatePath, marketYearsFromPaths, type PathResult } from './engine/path';
import { expectedMarketPath } from './market/paths';
import { parseScenario, type ScenarioInput } from './schema/input';
import type { YearState } from './schema/output';

/**
 * Deterministic base case with full details: expected market path (all shocks zero, no crisis regime), no
 * simulated tenant turnovers — instead the expected vacancy Σ turnoverProbability × vacancyMonths / 12 × rent is
 * deducted every year — no idiosyncratic events, operating costs growing at costGrowthRate ('fixed' cost index),
 * ETF at benchmark.expectedReturn. Note: without turnovers the expected re-letting uplift (market vs. contract
 * rent) is not included, which is conservative where the market rent exceeds the contract rent.
 * Pure: same input → same output.
 */
export function simulateDeterministicDetailed(input: ScenarioInput | unknown): PathResult {
  const s = parseScenario(input);
  const market = marketYearsFromPaths(expectedMarketPath(s.simulation), 0, s.simulation.startYear);
  return simulatePath(s, market, { expectedVacancy: true, costIndexMode: 'fixed' });
}

/** Deterministic base case: one `YearState` per year of the holding period (years 1 … exit year). */
export function simulateDeterministic(input: ScenarioInput | unknown): YearState[] {
  return simulateDeterministicDetailed(input).years;
}
