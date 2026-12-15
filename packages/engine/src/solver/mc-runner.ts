import { runMonteCarlo } from '../mc/run';
import type { ScenarioInput } from '../schema/input';
import type { McMetrics } from './criteria';

/** Default MC evaluation of the solver: `runMonteCarlo` with a fixed path count and seed (CRN). */
export function defaultMcRunner(
  input: ScenarioInput,
  opts: { paths: number; seed: number },
): McMetrics {
  const r = runMonteCarlo(input, { paths: opts.paths, seed: opts.seed });
  return {
    terminalWealthProperty: r.terminalWealthProperty,
    terminalWealthEtf: r.terminalWealthEtf,
    irrAfterTax: r.irrAfterTax,
    minCumulativeLiquidity: r.minCumulativeLiquidity,
  };
}
