import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { privateSaleGain } from '../src/tax/sale';

const base = {
  salePrice: 400_000,
  saleCosts: 10_000,
  acquisitionCostsRealEstate: 330_000,
  depreciationTaken: 60_000,
  capitalizedImprovements: 20_000,
};
// gain = 400.000 − 10.000 − (330.000 + 20.000 − 60.000) = 100.000
const sale = (
  purchaseContractDate: string,
  saleContractDate: string,
  over: Partial<typeof base> = {},
) => privateSaleGain({ ...base, ...over, purchaseContractDate, saleContractDate });

describe('privateSaleGain § 23 EStG', () => {
  it('GOLDEN: sale in year 9 is taxed, sale in year 11 is tax-free', () => {
    const y9 = sale('2017-06-15', '2026-06-15');
    expect(y9).toEqual({
      daysHeld: 3_287,
      withinSpeculationPeriod: true,
      gain: 100_000,
      taxableGain: 100_000,
    });
    const y11 = sale('2015-06-15', '2026-06-15');
    expect(y11).toEqual({
      daysHeld: 4_018,
      withinSpeculationPeriod: false,
      gain: 100_000,
      taxableGain: 0,
    });
  });

  it('GOLDEN boundary §§ 187 Abs. 1, 188 Abs. 2 BGB: same calendar date 10 years later is still within', () => {
    // 2016-12-01 → 2026-12-01 spans the leap days 29.02.2020 and 29.02.2024: 3.650 + 2 = 3.652 days.
    const last = sale('2016-12-01', '2026-12-01');
    expect(last.daysHeld).toBe(3_652);
    expect(last.withinSpeculationPeriod).toBe(true);
    expect(last.taxableGain).toBe(100_000);
    const free = sale('2016-12-01', '2026-12-02');
    expect(free.daysHeld).toBe(3_653);
    expect(free.withinSpeculationPeriod).toBe(false);
    expect(free.taxableGain).toBe(0);
  });

  it('a "day 3.650 vs. 3.651" rule would be wrong: every 10-year period has ≥ 3.652 days', () => {
    // Day 3.650 and 3.651 after purchase are still inside the period.
    expect(sale('2016-12-01', '2026-11-29')).toMatchObject({
      daysHeld: 3_650,
      withinSpeculationPeriod: true,
    });
    expect(sale('2016-12-01', '2026-11-30')).toMatchObject({
      daysHeld: 3_651,
      withinSpeculationPeriod: true,
    });
    // Three leap days (2000, 2004, 2008): period ends on day 3.653.
    expect(sale('1999-03-01', '2009-03-01')).toMatchObject({
      daysHeld: 3_653,
      withinSpeculationPeriod: true,
    });
    expect(sale('1999-03-01', '2009-03-02')).toMatchObject({
      daysHeld: 3_654,
      withinSpeculationPeriod: false,
    });
  });

  it('purchase on 29 Feb.: period ends on 28 Feb. of the 10th year (§ 188 Abs. 3 BGB)', () => {
    expect(sale('2016-02-29', '2026-02-28')).toMatchObject({
      daysHeld: 3_652,
      withinSpeculationPeriod: true,
    });
    expect(sale('2016-02-29', '2026-03-01')).toMatchObject({
      daysHeld: 3_653,
      withinSpeculationPeriod: false,
    });
    // Leap end year: 2020-02-29 → 2030 is not a leap year; 2012-02-29 → 2022-02-28.
    expect(sale('2012-02-29', '2022-02-28').withinSpeculationPeriod).toBe(true);
    expect(sale('2012-02-29', '2022-03-01').withinSpeculationPeriod).toBe(false);
  });

  it('Freigrenze § 23 Abs. 3 Satz 5: total gain "weniger als 1.000 €" is tax-free, 1.000 € fully taxable', () => {
    // gain = salePrice − 10.000 − 290.000
    expect(sale('2020-01-01', '2026-01-01', { salePrice: 300_999.99 }).taxableGain).toBe(0);
    expect(sale('2020-01-01', '2026-01-01', { salePrice: 301_000 }).taxableGain).toBe(1_000);
    expect(sale('2020-01-01', '2026-01-01', { salePrice: 300_000 }).taxableGain).toBe(0);
  });

  it('losses within the period are returned negative; outside the period 0', () => {
    const loss = sale('2020-01-01', '2026-01-01', { salePrice: 250_000 });
    expect(loss.gain).toBe(-50_000);
    expect(loss.taxableGain).toBe(-50_000);
    expect(sale('2010-01-01', '2026-01-01', { salePrice: 250_000 }).taxableGain).toBe(0);
  });

  it('same-day sale and invalid input', () => {
    expect(sale('2026-01-01', '2026-01-01').daysHeld).toBe(0);
    expect(() => sale('2026-01-02', '2026-01-01')).toThrow(RangeError);
    expect(() => sale('2026-02-30', '2027-01-01')).toThrow(RangeError);
    expect(() => sale('01.01.2026', '2027-01-01')).toThrow(RangeError);
  });

  it('property: taxable iff sale ≤ purchase + 10 years; deterministic', () => {
    const date = fc.date({
      min: new Date('1990-01-01T00:00:00Z'),
      max: new Date('2040-12-31T00:00:00Z'),
      noInvalidDate: true,
    });
    const iso = (d: Date) => d.toISOString().slice(0, 10);
    fc.assert(
      fc.property(date, fc.integer({ min: 0, max: 6_000 }), (d, days) => {
        const p = iso(d);
        const s = iso(
          new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() + days)),
        );
        const r = sale(p, s);
        expect(r.daysHeld).toBe(days);
        if (days <= 3_652 - 1) expect(r.withinSpeculationPeriod).toBe(true);
        if (days >= 3_654) expect(r.withinSpeculationPeriod).toBe(false);
        expect(sale(p, s)).toEqual(r);
      }),
    );
  });
});
