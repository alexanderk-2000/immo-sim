import { it } from 'vitest';
import { berlinEtw2Zi, parseScenario } from '../src';
import { solveMaxPrice } from '../src/solver/solve';
import { defaultMcRunner } from '../src/solver/mc-runner';
import { simulateDeterministicDetailed } from '../src/simulate';
it('scratch', () => {
  const s = parseScenario(berlinEtw2Zi);
  const d = simulateDeterministicDetailed(s);
  console.log('cf y1', d.years[0]!.cashFlowAfterTax / 12, d.summary.terminalWealthProperty, d.summary.terminalWealthEtf, d.summary.irrAfterTax);
  let t = performance.now();
  defaultMcRunner(s, { paths: 500, seed: 42 });
  console.log('mc500 ms', performance.now() - t);
  t = performance.now();
  const r = solveMaxPrice(s, [{ kind: 'cfYear1Monthly', min: -200 }, { kind: 'p50VsEtf' }, {kind:'irrP50', min: 0.03}], { paths: 500 });
  console.log(JSON.stringify({ ...r, maxPriceByCriterion: r.maxPriceByCriterion.map(x => [x.label, x.maxPrice, x.iterations, x.valueAtMax]) }, null, 1), performance.now() - t);
}, 600000);
