import { parseScenario, type ScenarioInput } from './schema/input';
import type { YearState } from './schema/output';

/**
 * Deterministic base case. Phase 0: validates the input and returns no years yet.
 * Pure: same input → same output.
 */
export function simulateDeterministic(input: ScenarioInput | unknown): YearState[] {
  parseScenario(input);
  return [];
}
