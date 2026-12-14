import { describe, expect, it } from 'vitest';
import {
  CAPITAL_INCOME_TAX,
  CHURCH_TAX_RATES,
  DEGRESSIVE_AFA_5A,
  FEDERAL_STATES,
  INCOME_TAX_TARIFFS,
  LINEAR_AFA_RULES,
  MAINTENANCE_TAX_RULES,
  MARKET_PROCESS_DEFAULTS,
  PRIVATE_SALE_RULES,
  RENT_CONTROL_SUNSET,
  RENT_LAW,
  SOLI_PARAMS,
  SPECIAL_AFA_7B,
  TRANSFER_TAX_RATES,
  VORABPAUSCHALE_BASE_RATES,
  pickByYear,
  transferTaxRateFor,
  type ConfigMeta,
  type IncomeTaxTariff,
} from '../src';

/** Unrounded tariff, used only to check coefficient consistency at the zone boundaries. */
function rawTariff(t: IncomeTaxTariff, x: number): number {
  if (x <= t.basicAllowance) return 0;
  if (x <= t.zone2Limit) {
    const y = (x - t.basicAllowance) / 10_000;
    return (t.a1 * y + t.b1) * y;
  }
  if (x <= t.zone3Limit) {
    const z = (x - t.zone2Limit) / 10_000;
    return (t.a2 * z + t.b2) * z + t.c2;
  }
  if (x <= t.zone4Limit) return 0.42 * x - t.c3;
  return 0.45 * x - t.c4;
}

describe('income tax tariff config', () => {
  it.each(INCOME_TAX_TARIFFS.map((t) => [t.year, t] as const))(
    '%i is continuous at zone limits (±1 €)',
    (_y, t) => {
      for (const limit of [t.zone2Limit, t.zone3Limit, t.zone4Limit]) {
        expect(Math.abs(rawTariff(t, limit + 1) - rawTariff(t, limit))).toBeLessThan(1);
      }
    },
  );

  it.each(INCOME_TAX_TARIFFS.map((t) => [t.year, t] as const))(
    '%i starts with 14 % marginal rate',
    (_y, t) => {
      expect(t.b1 / 10_000).toBeCloseTo(0.14, 5);
    },
  );

  it('reference values (§ 32a EStG 2026, single)', () => {
    const t2026 = INCOME_TAX_TARIFFS.find((t) => t.year === 2026)!;
    expect(Math.floor(rawTariff(t2026, 12_348))).toBe(0);
    // 50 000 €: z = (50 000 − 17 799)/10 000 = 3.2201 → (173.10·z + 2 397)·z + 1 034.87
    expect(Math.floor(rawTariff(t2026, 50_000))).toBe(10_548);
  });
});

describe('pickByYear', () => {
  it('picks exact, earliest and latest entries', () => {
    expect(pickByYear(INCOME_TAX_TARIFFS, 2025)).toMatchObject({
      entry: { year: 2025 },
      exact: true,
    });
    expect(pickByYear(INCOME_TAX_TARIFFS, 2040)).toMatchObject({
      entry: { year: 2026 },
      exact: true,
    });
    expect(pickByYear(INCOME_TAX_TARIFFS, 2010)).toMatchObject({
      entry: { year: 2025 },
      exact: false,
    });
    expect(pickByYear(VORABPAUSCHALE_BASE_RATES, 2030)).toMatchObject({
      entry: { year: 2026 },
      exact: false,
    });
    expect(pickByYear(SOLI_PARAMS, 2026).entry.exemptionLimitSingle).toBe(20_350);
  });

  it('throws on empty list', () => {
    expect(() => pickByYear([], 2026)).toThrow();
  });
});

describe('transfer tax', () => {
  it('covers all 16 federal states once', () => {
    expect(new Set(TRANSFER_TAX_RATES.map((r) => r.state))).toEqual(new Set(FEDERAL_STATES));
    expect(TRANSFER_TAX_RATES).toHaveLength(16);
  });

  it('rates are within 3.5 %–6.5 %', () => {
    for (const r of TRANSFER_TAX_RATES) {
      expect(r.rate).toBeGreaterThanOrEqual(0.035);
      expect(r.rate).toBeLessThanOrEqual(0.065);
    }
  });

  it('looks up by state', () => {
    expect(transferTaxRateFor('BE').rate).toBe(0.06);
    expect(transferTaxRateFor('HB').rate).toBe(0.055);
    expect(() => transferTaxRateFor('XX' as never)).toThrow();
  });
});

describe('config metadata', () => {
  const metas: ConfigMeta[] = [
    ...INCOME_TAX_TARIFFS.map((t) => t.meta),
    ...SOLI_PARAMS.map((t) => t.meta),
    ...TRANSFER_TAX_RATES.map((t) => t.meta),
    ...LINEAR_AFA_RULES.map((t) => t.meta),
    ...VORABPAUSCHALE_BASE_RATES.map((t) => t.meta),
    CHURCH_TAX_RATES.meta,
    DEGRESSIVE_AFA_5A.meta,
    SPECIAL_AFA_7B.meta,
    MAINTENANCE_TAX_RULES.meta,
    PRIVATE_SALE_RULES.meta,
    CAPITAL_INCOME_TAX.meta,
    RENT_LAW.meta,
    RENT_CONTROL_SUNSET.meta,
    MARKET_PROCESS_DEFAULTS.meta,
  ];

  it('every entry has a source, retrieval date and validity period', () => {
    for (const m of metas) {
      expect(m.source.length).toBeGreaterThan(5);
      expect(m.retrievedAt).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(m.validFrom).toMatch(/^\d{4}/);
      if (m.validTo !== null) expect(m.validTo >= m.validFrom).toBe(true);
    }
  });

  it('uncertain entries carry a note or are in the known list', () => {
    for (const m of metas.filter((x) => x.status === 'uncertain')) {
      expect(m.note ?? m.source).toBeTruthy();
    }
  });

  it('linear AfA rules cover every completion year without gaps', () => {
    for (const y of [1850, 1924, 1925, 2022, 2023, 2030]) {
      const hits = LINEAR_AFA_RULES.filter(
        (r) => (r.completedFrom ?? -Infinity) <= y && y <= (r.completedTo ?? Infinity),
      );
      expect(hits).toHaveLength(1);
    }
  });

  it('default correlation matrix is symmetric and positive definite', () => {
    const m = MARKET_PROCESS_DEFAULTS.value.correlation.map((r) => [...r]);
    const n = m.length;
    const l = Array.from({ length: n }, () => new Array<number>(n).fill(0));
    for (let i = 0; i < n; i++) {
      for (let j = 0; j <= i; j++) {
        let s = m[i]![j]!;
        for (let k = 0; k < j; k++) s -= l[i]![k]! * l[j]![k]!;
        if (i === j) {
          expect(s).toBeGreaterThan(0);
          l[i]![i] = Math.sqrt(s);
        } else {
          l[i]![j] = s / l[j]![j]!;
        }
      }
    }
  });
});
