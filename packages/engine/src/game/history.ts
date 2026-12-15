import { HISTORY_GERMANY } from '../config/history/germany';
import { HISTORICAL_SCENARIOS, type HistoricalScenarioId } from '../config/history/scenarios';
import { marketYearsFromPaths, type MarketYear } from '../engine/path';
import { expectedMarketPath } from '../market/paths';
import type { ScenarioInput } from '../schema/input';
import { bankMarginOf } from './rates';

export function historicalScenario(id: string): (typeof HISTORICAL_SCENARIOS)[number] {
  const s = HISTORICAL_SCENARIOS.find((x) => x.id === id);
  if (!s) throw new RangeError(`unknown historical scenario ${id}`);
  return s;
}

function series(id: keyof typeof HISTORY_GERMANY, year: number): number {
  const v = (HISTORY_GERMANY[id].values as Record<number, number>)[year];
  if (v === undefined) throw new RangeError(`no ${id} value for ${year}`);
  return v;
}

/**
 * Market path of a historical replay: the historical years `fromYear … toYear` become simulation years 1, 2, …
 * (calendar years stay those of the scenario). Mapping:
 * - interestRate = historical effective mortgage rate − bank margin of the scenario's follow-up rule (so a model
 *   follow-up rate reproduces the historical effective rate);
 * - inflation = VPI change; marketRentGrowth = growth of offer rents;
 * - priceMultiple = longRunMean × factor_t / factor_{fromYear−1} (only the relative course of the price factor is
 *   used; year 0 = the scenario's long-run multiple).
 * After `toYear` the model's expected path (no shocks) continues, started at the last observed rate, inflation and
 * multiple. Indices (CPI, rent) are chained. Shorter horizons simply cut the replay.
 */
export function historicalMarket(
  scenarioId: HistoricalScenarioId | string,
  input: ScenarioInput,
): MarketYear[] {
  const sc = historicalScenario(scenarioId);
  const { startYear, horizonYears: H } = input.simulation;
  const margin = bankMarginOf(input);
  const m0 = input.simulation.processes.priceMultiple.longRunMean;
  const baseFactor = series('priceFactor', sc.fromYear - 1);
  const out: MarketYear[] = [];
  let cpi = 1;
  let rent = 1;
  const replayYears = Math.min(H, sc.toYear - sc.fromYear + 1);
  for (let t = 0; t < replayYears; t++) {
    const hy = sc.fromYear + t;
    const inflation = series('cpiInflation', hy);
    const growth = series('offerRentGrowth', hy);
    cpi *= 1 + inflation;
    rent *= 1 + growth;
    out.push({
      calendarYear: startYear + t,
      interestRate: Math.max(0, series('mortgageRate10y', hy) - margin),
      inflation,
      marketRentGrowth: growth,
      priceMultiple: (m0 * series('priceFactor', hy)) / baseFactor,
      cpiIndex: cpi,
      rentIndex: rent,
    });
  }
  if (replayYears < H) {
    const last = out[replayYears - 1]!;
    const sim = input.simulation;
    const cont = expectedMarketPath(
      {
        ...sim,
        processes: {
          ...sim.processes,
          interestRate: { ...sim.processes.interestRate, initial: last.interestRate },
          inflation: { ...sim.processes.inflation, initial: last.inflation },
        },
      },
      { years: H - replayYears, initialPriceMultiple: last.priceMultiple },
    );
    const tail = marketYearsFromPaths(cont, 0, startYear + replayYears);
    for (const y of tail) {
      out.push({
        ...y,
        cpiIndex: y.cpiIndex * last.cpiIndex,
        rentIndex: y.rentIndex * last.rentIndex,
      });
    }
  }
  return out;
}
