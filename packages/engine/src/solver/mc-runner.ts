import { marketYearsFromPaths, simulatePath } from '../engine/path';
import { simulateMarketPaths } from '../market/paths';
import type { ScenarioInput } from '../schema/input';
import type { McMetrics } from './criteria';

/** TEMPORARY until runMonteCarlo lands: market paths only, expected vacancy, no idiosyncratic events. */
export function defaultMcRunner(
  input: ScenarioInput,
  opts: { paths: number; seed: number },
): McMetrics {
  const sim = { ...input.simulation, seed: opts.seed };
  const mp = simulateMarketPaths(sim, { paths: opts.paths });
  const n = opts.paths;
  const out: McMetrics = {
    terminalWealthProperty: new Float64Array(n),
    terminalWealthEtf: new Float64Array(n),
    irrAfterTax: new Float64Array(n),
    minCumulativeLiquidity: new Float64Array(n),
  };
  for (let p = 0; p < n; p++) {
    const r = simulatePath(input, marketYearsFromPaths(mp, p, sim.startYear), {
      expectedVacancy: true,
    });
    out.terminalWealthProperty[p] = r.summary.terminalWealthProperty;
    out.terminalWealthEtf[p] = r.summary.terminalWealthEtf;
    out.irrAfterTax[p] = r.summary.irrAfterTax ?? Number.NaN;
    out.minCumulativeLiquidity[p] = r.summary.minCumulativeLiquidity;
  }
  return out;
}
