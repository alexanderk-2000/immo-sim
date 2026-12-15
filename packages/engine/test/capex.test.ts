import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  acquisitionRelatedTest,
  classifyCapex,
  type ClassifyCapexOptions,
} from '../src/capex/classify';
import { componentRenewals, type CapexEvent } from '../src/capex/components';
import { berlinEtw2Zi } from '../src/fixtures/berlin-etw-2zi';
import { parseScenario } from '../src/schema/input';

const input = parseScenario(berlinEtw2Zi);
const ones = (n: number) => Array.from({ length: n }, () => 1);

describe('componentRenewals', () => {
  it('timing and repetition for the Berlin fixture', () => {
    const events = componentRenewals(input, ones(30));
    const years = (label: string) =>
      events.filter((e) => e.label === label).map((e) => e.calendarYear);
    // start 2027, horizon to 2056
    expect(years('Erneuerung Heizung')).toEqual([2031, 2051]); // remaining 4, lifetime 20
    expect(years('Erneuerung Bäder')).toEqual([2032]); // remaining 5, next 2057 outside
    expect(years('Erneuerung Fenster')).toEqual([2034]);
    expect(years('Erneuerung Leitungen')).toEqual([2035]);
    expect(years('Erneuerung Fassade')).toEqual([2037]);
    expect(years('Erneuerung Dach')).toEqual([2042]);
    const heating = events.find((e) => e.label === 'Erneuerung Heizung')!;
    // 120 €/m² × 62 m² × 0.028
    expect(heating.amount).toBeCloseTo(208.32, 9);
    expect(heating).toMatchObject({
      kind: 'maintenance',
      paidFromWegReserve: true,
      routine: false,
    });
    expect(events.find((e) => e.label === 'Erneuerung Bäder')!.paidFromWegReserve).toBe(false);
  });

  it('immediate measures in the handover year', () => {
    const events = componentRenewals(input, ones(30));
    expect(events[0]).toEqual({
      calendarYear: 2027,
      label: 'Malerarbeiten & Bodenbelag',
      amount: 6_000,
      kind: 'maintenance',
      paidFromWegReserve: false,
      routine: false,
      date: '2027-01-01',
    });
  });

  it('cost index, cost factors and overrides', () => {
    const index = Array.from({ length: 30 }, (_, t) => 1.03 ** t);
    const events = componentRenewals(input, index, {
      costFactors: { heating: 1.5 },
      renewalYearOverrides: { roof: 2028, windows: 2020 },
    });
    const heating = events.filter((e) => e.label === 'Erneuerung Heizung');
    expect(heating[0]!.amount).toBeCloseTo(208.32 * 1.03 ** 4 * 1.5, 9);
    expect(heating[1]!.amount).toBeCloseTo(208.32 * 1.03 ** 24 * 1.5, 9);
    expect(events.filter((e) => e.label === 'Erneuerung Dach').map((e) => e.calendarYear)).toEqual([
      2028,
    ]);
    // override before start: first in-horizon repetition 2020 + 30 = 2050
    expect(
      events.filter((e) => e.label === 'Erneuerung Fenster').map((e) => e.calendarYear),
    ).toEqual([2050]);
  });

  it('remaining life 0 → start year; zero costs and measures skipped; handover outside horizon', () => {
    const raw = structuredClone(berlinEtw2Zi);
    raw.property.components = [
      { type: 'heating', ageYears: 20, remainingLifeYears: 0.9, renewalCostPerSqm: 100 },
      { type: 'roof', ageYears: 20, remainingLifeYears: 0, renewalCostPerSqm: 0 },
    ];
    raw.purchase.immediateMeasures = [{ label: 'x', amount: 0, kind: 'improvement' }];
    const events = componentRenewals(parseScenario(raw), ones(30));
    expect(events.map((e) => e.calendarYear)).toEqual([2027, 2047]);
    raw.simulation.startYear = 2028;
    raw.purchase.immediateMeasures = [{ label: 'x', amount: 10, kind: 'improvement' }];
    expect(componentRenewals(parseScenario(raw), ones(30)).some((e) => e.label === 'x')).toBe(
      false,
    );
  });

  it('throws on a too-short cost index', () => {
    expect(() => componentRenewals(input, ones(5))).toThrow(RangeError);
  });
});

const opts: ClassifyCapexOptions = {
  startYear: 2027,
  years: 10,
  handoverDate: '2027-03-15',
  buildingAcquisitionCost: 100_000, // threshold 15,000 net
};
const ev = (e: Partial<CapexEvent> & { amount: number; calendarYear: number }): CapexEvent => ({
  label: 'x',
  kind: 'maintenance',
  paidFromWegReserve: false,
  ...e,
});

describe('§ 6 Abs. 1 Nr. 1a EStG – 15 % test', () => {
  it('net exactly at the limit is not exceeded; 1 € above is', () => {
    const atLimit = [ev({ calendarYear: 2027, amount: 15_000 * 1.19 })];
    expect(acquisitionRelatedTest(atLimit, opts).exceeded).toBe(false);
    expect(classifyCapex(atLimit, opts)[0]).toMatchObject({
      immediatelyDeductible: 17_850,
      capitalized: 0,
    });
    const above = [ev({ calendarYear: 2027, amount: 15_001 * 1.19 })];
    expect(acquisitionRelatedTest(above, opts).exceeded).toBe(true);
    expect(classifyCapex(above, opts)[0]!.capitalized).toBeCloseTo(15_001 * 1.19, 9);
  });

  it('uses net amounts: gross above 15 % but net below is not exceeded', () => {
    const events = [ev({ calendarYear: 2027, amount: 16_000 })];
    expect(acquisitionRelatedTest(events, opts).netTotal).toBeCloseTo(16_000 / 1.19, 9);
    expect(acquisitionRelatedTest(events, opts).exceeded).toBe(false);
    expect(acquisitionRelatedTest(events, { ...opts, vatRate: 0 }).exceeded).toBe(true);
  });

  it('month 36 after handover counts, month 37 does not', () => {
    const base = ev({ calendarYear: 2027, amount: 10_000 * 1.19, date: '2027-03-15' });
    const m36 = ev({ calendarYear: 2030, amount: 6_000 * 1.19, date: '2030-03-14' });
    const m37 = ev({ calendarYear: 2030, amount: 6_000 * 1.19, date: '2030-03-15' });
    const t36 = acquisitionRelatedTest([base, m36], opts);
    expect(t36.windowEnd).toBe('2030-03-14');
    expect(t36.exceeded).toBe(true);
    expect(acquisitionRelatedTest([base, m37], opts).exceeded).toBe(false);
    const rows = classifyCapex([base, m37], opts);
    expect(rows[0]!.immediatelyDeductible).toBeCloseTo(11_900, 9);
    expect(rows[3]!.immediatelyDeductible).toBeCloseTo(7_140, 9);
  });

  it('undated events: mid-year convention', () => {
    // window ends 2030-03-14; an undated 2030 event is assumed on 2030-07-01 → outside
    const events = [
      ev({ calendarYear: 2027, amount: 10_000 * 1.19 }),
      ev({ calendarYear: 2030, amount: 6_000 * 1.19 }),
    ];
    expect(acquisitionRelatedTest(events, opts).exceeded).toBe(false);
    expect(acquisitionRelatedTest(events, { ...opts, handoverDate: '2027-09-01' }).exceeded).toBe(
      true,
    );
  });

  it('retroactive reclassification of earlier years; improvements always capitalized; routine excluded', () => {
    const events = [
      ev({ calendarYear: 2027, amount: 8_000 * 1.19 }),
      ev({ calendarYear: 2029, amount: 8_000 * 1.19 }),
      ev({ calendarYear: 2028, amount: 50_000, routine: true }),
      ev({ calendarYear: 2032, amount: 3_000, kind: 'improvement' }),
      ev({ calendarYear: 2033, amount: 2_000 }),
    ];
    const rows = classifyCapex(events, opts);
    expect(rows[0]!.capitalized).toBeCloseTo(9_520, 9);
    expect(rows[0]!.immediatelyDeductible).toBe(0);
    expect(rows[1]!.immediatelyDeductible).toBe(50_000);
    expect(rows[2]!.capitalized).toBeCloseTo(9_520, 9);
    expect(rows[5]!.capitalized).toBe(3_000);
    expect(rows[6]!.immediatelyDeductible).toBe(2_000);
  });

  it('WEG reserve: deductible, no cash out, counts toward the test', () => {
    const events = [ev({ calendarYear: 2028, amount: 5_000, paidFromWegReserve: true })];
    expect(classifyCapex(events, opts)[1]).toMatchObject({
      immediatelyDeductible: 5_000,
      cashOut: 0,
    });
    const big = [...events, ev({ calendarYear: 2027, amount: 14_000 })];
    const rows = classifyCapex(big, opts);
    expect(rows[1]).toMatchObject({ capitalized: 5_000, cashOut: 0 });
    expect(rows[0]).toMatchObject({ capitalized: 14_000, cashOut: 14_000 });
  });
});

describe('§ 82b EStDV distribution', () => {
  it('spreads non-routine maintenance evenly; routine stays immediate; tail beyond horizon dropped', () => {
    const events = [
      ev({ calendarYear: 2030, amount: 9_000 }),
      ev({ calendarYear: 2031, amount: 500, routine: true }),
      ev({ calendarYear: 2035, amount: 3_000 }),
      ev({ calendarYear: 2050, amount: 1_000 }),
    ];
    const rows = classifyCapex(events, { ...opts, distributeLargeMaintenanceYears: 3 });
    expect(rows[3]).toMatchObject({
      distributed: 9_000,
      distributedDeduction: 3_000,
      cashOut: 9_000,
    });
    expect(rows[4]).toMatchObject({ distributedDeduction: 3_000, immediatelyDeductible: 500 });
    expect(rows[5]!.distributedDeduction).toBe(3_000);
    expect(rows[8]!.distributedDeduction).toBe(1_000);
    expect(rows[9]!.distributedDeduction).toBe(1_000);
    expect(rows.reduce((s, r) => s + r.cashOut, 0)).toBe(12_500);
  });

  it('rejects invalid distribution periods', () => {
    expect(() => classifyCapex([], { ...opts, distributeLargeMaintenanceYears: 6 as 5 })).toThrow(
      RangeError,
    );
  });
});

describe('classification properties', () => {
  it('conserves totals', () => {
    fc.assert(
      fc.property(
        fc.array(
          fc.record({
            calendarYear: fc.integer({ min: 2025, max: 2040 }),
            amount: fc.double({ min: 0, max: 100_000, noNaN: true }),
            kind: fc.constantFrom('maintenance' as const, 'improvement' as const),
            paidFromWegReserve: fc.boolean(),
            routine: fc.boolean(),
            label: fc.constant('x'),
          }),
          { maxLength: 12 },
        ),
        fc.constantFrom(1 as const, 2 as const, 3 as const, 4 as const, 5 as const),
        (events, n) => {
          const rows = classifyCapex(events, { ...opts, distributeLargeMaintenanceYears: n });
          const inWindow = events.filter((e) => e.calendarYear >= 2027 && e.calendarYear <= 2036);
          const total = inWindow.reduce((s, e) => s + e.amount, 0);
          const classified = rows.reduce(
            (s, r) => s + r.immediatelyDeductible + r.capitalized + r.distributed,
            0,
          );
          expect(classified).toBeCloseTo(total, 6);
          const direct = inWindow
            .filter((e) => !e.paidFromWegReserve)
            .reduce((s, e) => s + e.amount, 0);
          expect(rows.reduce((s, r) => s + r.cashOut, 0)).toBeCloseTo(direct, 6);
          const distributed = rows.reduce((s, r) => s + r.distributed, 0);
          expect(rows.reduce((s, r) => s + r.distributedDeduction, 0)).toBeLessThanOrEqual(
            distributed + 1e-6,
          );
        },
      ),
      { numRuns: 300 },
    );
  });
});
