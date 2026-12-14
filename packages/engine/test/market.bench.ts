/** Manual benchmark, outside the test glob: run with a vitest config whose test.include is ['test/*.bench.ts']. */
import { describe, it } from 'vitest';
import { MARKET_PROCESS_DEFAULTS } from '../src/config/defaults/market';
import { simulateMarketPaths } from '../src/market/paths';
import type { ScenarioInput } from '../src/schema/input';

const D = MARKET_PROCESS_DEFAULTS.value;
const sim: ScenarioInput['simulation'] = {
  horizonYears: 30,
  startYear: 2027,
  paths: 10_000,
  seed: 1,
  correlation: D.correlation.map((r) => [...r]),
  processes: {
    interestRate: { ...D.interestRate },
    inflation: { ...D.inflation },
    marketRent: { ...D.marketRent },
    priceMultiple: { ...D.priceMultiple },
    regimeSwitching: {
      enabled: true,
      pNormalToCrisis: 0.05,
      pCrisisToNormal: 0.4,
      crisisVolatilityMultiplier: 2,
      crisisMultipleShock: -0.1,
    },
  },
  idiosyncratic: {
    componentCostLogSd: 0.2,
    componentFailureWeibullShape: 3,
    specialLevyProbability: 0.02,
    specialLevyPerSqm: 50,
  },
};

describe('market paths benchmark', () => {
  it('10,000 paths × 30 years (regime switching on)', () => {
    for (let i = 0; i < 3; i++) simulateMarketPaths(sim);
    const runs = 20;
    const times: number[] = [];
    for (let i = 0; i < runs; i++) {
      const t0 = performance.now();
      simulateMarketPaths(sim);
      times.push(performance.now() - t0);
    }
    times.sort((a, b) => a - b);
    console.log(
      `median ${times[runs >> 1]!.toFixed(1)} ms, min ${times[0]!.toFixed(1)} ms, max ${times[runs - 1]!.toFixed(1)} ms`,
    );
  });
});
