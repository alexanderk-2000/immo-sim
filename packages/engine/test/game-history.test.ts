import { describe, expect, it } from 'vitest';
import { berlinEtw2Zi } from '../src/fixtures/berlin-etw-2zi';
import {
  HISTORICAL_SCENARIOS,
  HISTORY_GERMANY,
  HISTORY_FIRST_YEAR,
  HISTORY_LAST_YEAR,
  GAME_ASSUMPTIONS,
  historicalMarket,
  historicalScenario,
  bankMarginOf,
  offeredRate,
} from '../src/game';
import { parseScenario, type ScenarioInputRaw } from '../src/schema/input';

const scenario = (mutate: (s: ScenarioInputRaw) => void = () => {}) => {
  const s = structuredClone(berlinEtw2Zi);
  mutate(s);
  return parseScenario(s);
};

describe('history config', () => {
  it('every series covers 2010–2025 with ConfigMeta and no false precision', () => {
    for (const s of Object.values(HISTORY_GERMANY)) {
      for (let y = HISTORY_FIRST_YEAR; y <= HISTORY_LAST_YEAR; y++) {
        const v = (s.values as Record<number, number>)[y];
        expect(v, `${s.label} ${y}`).toBeDefined();
        if (s.unit === 'rate') expect(Math.round(v! * 1000)).toBeCloseTo(v! * 1000, 6);
        else expect(Math.round(v! * 2)).toBeCloseTo(v! * 2, 6);
      }
      expect(['uncertain', 'assumption']).toContain(s.meta.status);
      expect(s.meta.source.length).toBeGreaterThan(10);
    }
    for (const sc of HISTORICAL_SCENARIOS) {
      expect(sc.fromYear).toBeGreaterThan(HISTORY_FIRST_YEAR);
      expect(sc.toYear).toBeLessThanOrEqual(HISTORY_LAST_YEAR);
    }
    expect(GAME_ASSUMPTIONS.meta.status).toBe('assumption');
  });
});

describe('historicalMarket', () => {
  it('Zinsanstieg 2022: replays 2020–2025, then continues with the expected path', () => {
    const input = scenario((s) => {
      s.financing.followUp = { mode: 'model', bankMargin: 0.008 };
    });
    const m = historicalMarket('zinsanstieg-2022', input);
    expect(m).toHaveLength(30);
    expect(m[0]!.calendarYear).toBe(2027);
    // 2020 effective rate 1,2 % − margin 0,8 pp
    expect(m[0]!.interestRate).toBeCloseTo(0.004);
    expect(m[3]!.interestRate).toBeCloseTo(0.039 - 0.008);
    // A model follow-up reproduces the historical effective rate.
    expect(m[3]!.interestRate + bankMarginOf(input)).toBeCloseTo(0.039);
    expect(m[2]!.inflation).toBeCloseTo(0.069);
    expect(m[0]!.cpiIndex).toBeCloseTo(1.005);
    expect(m[1]!.rentIndex).toBeCloseTo(1.03 * 1.035);
    // multiple relative to 2019 (factor 28) at the long-run mean 25
    expect(m[1]!.priceMultiple).toBeCloseTo((25 * 31) / 28);
    // continuation: starts from the last observed rate and mean-reverts
    const theta = input.simulation.processes.interestRate.longRunMean;
    expect(Math.abs(m[29]!.interestRate - theta)).toBeLessThan(
      Math.abs(m[5]!.interestRate - theta) + 1e-12,
    );
    expect(m[6]!.cpiIndex).toBeCloseTo(m[5]!.cpiIndex * (1 + m[6]!.inflation));
    expect(m[6]!.calendarYear).toBe(2033);
  });

  it('short horizons cut the replay; fixed follow-up uses the default margin', () => {
    const input = scenario((s) => {
      s.simulation.horizonYears = 4;
      s.exit.holdingPeriod = 4;
    });
    const m = historicalMarket('niedrigzinsphase-2012', input);
    expect(m).toHaveLength(4);
    expect(m[0]!.interestRate).toBeCloseTo(0.03 - GAME_ASSUMPTIONS.value.defaultBankMargin);
    expect(offeredRate(input, m, 2027, 10)).toBeCloseTo(0.03);
    expect(offeredRate(input, m, 2027, 15)).toBeCloseTo(0.033);
    expect(() => historicalMarket('nope', input)).toThrow(RangeError);
    expect(historicalScenario('zinsanstieg-2022').fromYear).toBe(2020);
  });
});
