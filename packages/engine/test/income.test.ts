import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { incomeTax, propertyTaxEffects, solidaritySurcharge, totalTax } from '../src/tax/income';

/*
 * 2026 tariff § 32a Abs. 1 EStG:
 *   x ≤ 12.348: 0
 *   ≤ 17.799:  (914,51·y + 1.400)·y,            y = (x − 12.348)/10.000
 *   ≤ 69.878:  (173,10·z + 2.397)·z + 1.034,87, z = (x − 17.799)/10.000
 *   ≤ 277.825: 0,42·x − 11.135,63
 *   else:      0,45·x − 19.470,38
 * Values computed by hand / with exact decimal arithmetic; not cross-checked against an official
 * BMF table (none available offline) — they follow the statutory formula only.
 */
describe('incomeTax § 32a EStG 2026, single', () => {
  const cases: [number, number, string][] = [
    [0, 0, 'zvE 0'],
    [12_348, 0, 'Grundfreibetrag'],
    [12_349, 0, 'y = 0,0001 → (0,0914 + 1.400)·0,0001 = 0,14 → 0'],
    [17_799, 1_034, 'y = 0,5451 → (498,4994 + 1.400)·0,5451 = 1.034,872 → 1.034'],
    [17_800, 1_035, 'z = 0,0001 → 0,2397 + 1.034,87 = 1.035,1097 → 1.035'],
    [
      50_000,
      10_548,
      'z = 3,2201 → (557,3993 + 2.397)·3,2201 = 9.513,4612; + 1.034,87 = 10.548,33 → 10.548',
    ],
    [
      69_878,
      18_213,
      'z = 5,2079 → (901,4875 + 2.397)·5,2079 = 17.178,193; + 1.034,87 = 18.213,063 → 18.213',
    ],
    [69_879, 18_213, '0,42·69.879 = 29.349,18 − 11.135,63 = 18.213,55 → 18.213'],
    [100_000, 30_864, '42.000 − 11.135,63 = 30.864,37 → 30.864'],
    [277_825, 105_550, '116.686,50 − 11.135,63 = 105.550,87 → 105.550'],
    [277_826, 105_551, '0,45·277.826 = 125.021,70 − 19.470,38 = 105.551,32 → 105.551'],
    [300_000, 115_529, '135.000 − 19.470,38 = 115.529,62 → 115.529'],
  ];
  it.each(cases)('zvE %d → %d (%s)', (zvE, expected) => {
    expect(incomeTax(zvE, 2026, 'single')).toBe(expected);
  });

  it('rounds zvE down to full euros and treats negative zvE as 0', () => {
    expect(incomeTax(50_000.99, 2026, 'single')).toBe(10_548);
    expect(incomeTax(-5_000, 2026, 'single')).toBe(0);
    expect(() => incomeTax(Number.NaN, 2026, 'single')).toThrow(RangeError);
  });

  it('uses the 2025 tariff for 2025 and the latest tariff for later years', () => {
    // 2025: 0,42·100.000 − 10.911,92 = 31.088,08 → 31.088
    expect(incomeTax(100_000, 2025, 'single')).toBe(31_088);
    expect(incomeTax(100_000, 2035, 'single')).toBe(30_864);
  });
});

describe('incomeTax splitting § 32a Abs. 5 EStG 2026', () => {
  const cases: [number, number, string][] = [
    [24_696, 0, '2 × tax(12.348) = 0'],
    [24_698, 0, '2 × tax(12.349) = 2 × 0'],
    [35_598, 2_068, '2 × tax(17.799) = 2 × 1.034'],
    [35_601, 2_070, '2 × tax(floor(17.800,5)) = 2 × 1.035'],
    [100_000, 21_096, '2 × tax(50.000) = 2 × 10.548'],
    [200_000, 61_728, '2 × tax(100.000) = 2 × 30.864'],
    [555_652, 211_102, '2 × tax(277.826) = 2 × 105.551'],
    [600_000, 231_058, '2 × tax(300.000) = 2 × 115.529'],
  ];
  it.each(cases)('zvE %d → %d (%s)', (zvE, expected) => {
    expect(incomeTax(zvE, 2026, 'joint')).toBe(expected);
  });
});

describe('solidaritySurcharge §§ 3, 4 SolZG 2026', () => {
  it('is 0 up to and including the Freigrenze of 20.350 € (single) / 40.700 € (joint)', () => {
    expect(solidaritySurcharge(20_350, 2026, 'single')).toBe(0);
    expect(solidaritySurcharge(40_700, 2026, 'joint')).toBe(0);
    expect(solidaritySurcharge(0, 2026, 'single')).toBe(0);
  });
  it('Milderungszone: 11,9 % of the excess, cents dropped', () => {
    // 1 € above: min(5,5 % · 20.351 = 1.119,30; 11,9 % · 1 = 0,119) → 0,11
    expect(solidaritySurcharge(20_351, 2026, 'single')).toBe(0.11);
    // min(1.650; 0,119 · 9.650 = 1.148,35) → 1.148,35
    expect(solidaritySurcharge(30_000, 2026, 'single')).toBeCloseTo(1_148.35, 10);
    // joint: min(1.650; 0,119 · (30.000 − 40.700) < 0) → 0, and 50.000: 0,119 · 9.300 = 1.106,70
    expect(solidaritySurcharge(30_000, 2026, 'joint')).toBe(0);
    expect(solidaritySurcharge(50_000, 2026, 'joint')).toBeCloseTo(1_106.7, 10);
  });
  it('full 5,5 % above the end of the Milderungszone (≈ 37.838 € income tax)', () => {
    // min(2.200; 0,119 · 19.650 = 2.338,35) → 2.200
    expect(solidaritySurcharge(40_000, 2026, 'single')).toBeCloseTo(2_200, 10);
    // 5,5 % · 105.551 = 5.805,305 → 5.805,30
    expect(solidaritySurcharge(105_551, 2026, 'single')).toBeCloseTo(5_805.3, 10);
  });
});

describe('totalTax', () => {
  it('adds Soli and church tax on income tax (zvE 100.000 single, 9 %)', () => {
    // ESt 30.864; Soli min(1.697,52; 0,119 · 10.514 = 1.251,166) = 1.251,16; KiSt 0,09 · 30.864 = 2.777,76
    const r = totalTax({
      zvE: 100_000,
      calendarYear: 2026,
      assessment: 'single',
      churchRate: 0.09,
    });
    expect(r.incomeTax).toBe(30_864);
    expect(r.soli).toBeCloseTo(1_251.16, 10);
    expect(r.churchTax).toBeCloseTo(2_777.76, 10);
    expect(r.total).toBeCloseTo(34_892.92, 8);
  });
  it('no church tax when churchRate is null', () => {
    const r = totalTax({ zvE: 50_000, calendarYear: 2026, assessment: 'single', churchRate: null });
    expect(r).toEqual({ incomeTax: 10_548, soli: 0, churchTax: 0, total: 10_548 });
  });
});

describe('properties', () => {
  const zvE = fc.integer({ min: -10_000, max: 2_000_000 });
  const year = fc.constantFrom(2025, 2026, 2030);
  const assessment = fc.constantFrom<'single' | 'joint'>('single', 'joint');
  const church = fc.constantFrom<number | null>(null, 0.08, 0.09);

  it('total tax is monotonic non-decreasing in zvE', () => {
    fc.assert(
      fc.property(
        zvE,
        fc.integer({ min: 0, max: 50_000 }),
        year,
        assessment,
        church,
        (x, d, calendarYear, a, c) => {
          const lo = totalTax({ zvE: x, calendarYear, assessment: a, churchRate: c }).total;
          const hi = totalTax({ zvE: x + d, calendarYear, assessment: a, churchRate: c }).total;
          expect(hi).toBeGreaterThanOrEqual(lo);
        },
      ),
    );
  });

  it('marginal rate ≤ 45 % income tax and ≤ 45 % · (1 + 11,9 % + 9 %) in total', () => {
    fc.assert(
      fc.property(zvE, year, assessment, (x, calendarYear, a) => {
        const step = 1_000;
        const est = incomeTax(x + step, calendarYear, a) - incomeTax(x, calendarYear, a);
        expect(est).toBeLessThanOrEqual(0.45 * step + 2);
        const t = (v: number) =>
          totalTax({ zvE: v, calendarYear, assessment: a, churchRate: 0.09 }).total;
        expect(t(x + step) - t(x)).toBeLessThanOrEqual(0.45 * (1 + 0.119 + 0.09) * step + 3);
      }),
    );
  });

  it('splitting: joint(zvE) = 2 × single(floor(zvE/2)) ≤ single(zvE)', () => {
    fc.assert(
      fc.property(zvE, year, (x, calendarYear) => {
        const joint = incomeTax(x, calendarYear, 'joint');
        expect(joint).toBe(2 * incomeTax(Math.floor(Math.max(0, x) / 2), calendarYear, 'single'));
        expect(joint).toBeLessThanOrEqual(incomeTax(x, calendarYear, 'single'));
      }),
    );
  });

  it('is deterministic', () => {
    fc.assert(
      fc.property(zvE, year, assessment, church, (x, calendarYear, a, c) => {
        const p = { zvE: x, calendarYear, assessment: a, churchRate: c };
        expect(totalTax(p)).toEqual(totalTax(p));
      }),
    );
  });
});

describe('propertyTaxEffects (Differenzmethode, § 10d EStG)', () => {
  const single = { assessment: 'single' as const, churchRate: null };

  it('positive property income raises tax; effect = taxWith − taxWithout', () => {
    const [r] = propertyTaxEffects(
      [{ calendarYear: 2026, baseZvE: 50_000, propertyIncome: 50_000 }],
      single,
    );
    // tax(100.000) = 30.864 + Soli 1.251,16; tax(50.000) = 10.548
    expect(r!.taxWith).toBeCloseTo(32_115.16, 8);
    expect(r!.taxWithout).toBe(10_548);
    expect(r!.effect).toBeCloseTo(21_567.16, 8);
    expect(r!.lossCarryforward).toBe(0);
  });

  it('Verlustausgleich in the same year, then carryforward of the negative remainder', () => {
    const r = propertyTaxEffects(
      [
        { calendarYear: 2026, baseZvE: 50_000, propertyIncome: -20_000 }, // zvE 30.000, no carryforward
        { calendarYear: 2027, baseZvE: 50_000, propertyIncome: -80_000 }, // −30.000 → carryforward 30.000
        { calendarYear: 2028, baseZvE: 50_000, propertyIncome: 10_000 }, // 60.000 − 30.000 = 30.000
        { calendarYear: 2029, baseZvE: 50_000, propertyIncome: 0 },
      ],
      single,
    );
    const t = (zvE: number, y: number) => totalTax({ zvE, calendarYear: y, ...single }).total;
    expect(r[0]).toMatchObject({ taxWith: t(30_000, 2026), lossCarryforward: 0 });
    expect(r[1]).toMatchObject({
      taxWith: 0,
      taxWithout: 10_548,
      effect: -10_548,
      lossCarryforward: 30_000,
    });
    expect(r[2]).toMatchObject({ taxWith: t(30_000, 2028), lossCarryforward: 0 });
    expect(r[3]).toMatchObject({ effect: 0, lossCarryforward: 0 });
  });

  it('Mindestbesteuerung: 70 % above 1 Mio. € in 2024–2027, 60 % from 2028', () => {
    const r = propertyTaxEffects(
      [
        { calendarYear: 2026, baseZvE: 0, propertyIncome: -3_000_000 },
        // 1.000.000 + 70 % · 500.000 = 1.350.000 deductible → zvE 150.000, rest 1.650.000
        { calendarYear: 2027, baseZvE: 1_500_000, propertyIncome: 0 },
        // 1.000.000 + 60 % · 1.000.000 = 1.600.000 → zvE 400.000, rest 50.000
        { calendarYear: 2028, baseZvE: 2_000_000, propertyIncome: 0 },
        // 60.000 − 50.000 = 10.000 → no tax
        { calendarYear: 2029, baseZvE: 40_000, propertyIncome: 20_000 },
      ],
      single,
    );
    const t = (zvE: number, y: number) => totalTax({ zvE, calendarYear: y, ...single }).total;
    expect(r.map((x) => x.lossCarryforward)).toEqual([3_000_000, 1_650_000, 50_000, 0]);
    expect(r[1]!.taxWith).toBe(t(150_000, 2027));
    expect(r[2]!.taxWith).toBe(t(400_000, 2028));
    expect(r[3]!.taxWith).toBe(0);
    expect(r[3]!.taxWithout).toBe(t(40_000, 2029));
  });

  it('joint assessment doubles the unrestricted amount to 2 Mio. €', () => {
    const r = propertyTaxEffects(
      [
        { calendarYear: 2026, baseZvE: 0, propertyIncome: -3_000_000 },
        // 2.000.000 + 70 % · 1.000.000 = 2.700.000 → zvE 300.000
        { calendarYear: 2027, baseZvE: 3_000_000, propertyIncome: 0 },
      ],
      { assessment: 'joint', churchRate: 0.09 },
    );
    expect(r[1]!.lossCarryforward).toBe(300_000);
    expect(r[1]!.taxWith).toBe(
      totalTax({ zvE: 300_000, calendarYear: 2027, assessment: 'joint', churchRate: 0.09 }).total,
    );
  });

  it('rejects invalid input', () => {
    expect(() =>
      propertyTaxEffects([{ calendarYear: 2026, baseZvE: -1, propertyIncome: 0 }], single),
    ).toThrow(RangeError);
    expect(() =>
      propertyTaxEffects(
        [{ calendarYear: 2026, baseZvE: 0, propertyIncome: Number.POSITIVE_INFINITY }],
        single,
      ),
    ).toThrow(RangeError);
  });

  it('property: carryforward bounded by property losses, losses never raise tax, deterministic', () => {
    fc.assert(
      fc.property(
        fc.array(
          fc.record({
            baseZvE: fc.integer({ min: 0, max: 300_000 }),
            propertyIncome: fc.integer({ min: -100_000, max: 100_000 }),
          }),
          { minLength: 1, maxLength: 10 },
        ),
        (rows) => {
          const years = rows.map((r, i) => ({ calendarYear: 2026 + i, ...r }));
          const res = propertyTaxEffects(years, single);
          expect(propertyTaxEffects(years, single)).toEqual(res);
          let cum = 0;
          res.forEach((r, i) => {
            expect(r.lossCarryforward).toBeGreaterThanOrEqual(0);
            expect(r.taxWithout).toBe(
              totalTax({ zvE: years[i]!.baseZvE, calendarYear: r.calendarYear, ...single }).total,
            );
            cum += Math.max(0, -years[i]!.propertyIncome);
            expect(r.lossCarryforward).toBeLessThanOrEqual(cum + 1e-6);
            if (years[i]!.propertyIncome <= 0) expect(r.effect).toBeLessThanOrEqual(0);
          });
        },
      ),
    );
  });
});
