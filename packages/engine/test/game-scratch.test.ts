import { it } from 'vitest';
import { simulatePath, marketYearsFromPaths } from '../src/engine/path';
import { simulateMarketPaths } from '../src/market/paths';
import { berlinEtw2Zi } from '../src/fixtures/berlin-etw-2zi';
import { parseScenario } from '../src/schema/input';
it('t', () => {
  const s = parseScenario(berlinEtw2Zi);
  const mp = simulateMarketPaths(s.simulation, { paths: 10 });
  const m = marketYearsFromPaths(mp, 3, 2027);
  for (let i = 0; i < 50; i++) simulatePath(s, m, {});
  let t0 = performance.now();
  for (let i = 0; i < 200; i++) simulatePath(s, m, {});
  console.log('ms/run', (performance.now() - t0) / 200);
  t0 = performance.now();
  for (let i = 0; i < 200; i++) simulatePath(s, m, {exitMatrixIrr:false});
  console.log('ms/run noirr', (performance.now() - t0) / 200);
  console.log(JSON.stringify(s.property.units.map(u=>u.lease)), JSON.stringify(s.property.components), JSON.stringify(s.financing));
});
