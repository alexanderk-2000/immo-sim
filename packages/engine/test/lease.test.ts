import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { RENT_LAW } from '../src/config/rent-law';
import { berlinEtw2Zi } from '../src/fixtures/berlin-etw-2zi';
import { firstOfMonthIso, monthOf, parseIsoDate } from '../src/rent/dates';
import {
  projectLease,
  type LeaseEvents,
  type LeaseMarketYear,
  type LeaseOptions,
  type LeaseYear,
} from '../src/rent/lease';
import { unitSchema, type Unit } from '../src/schema/input';

type LeaseRaw = Partial<Unit['lease']>;

function mkUnit(lease: LeaseRaw = {}, area = 50): Unit {
  return unitSchema.parse({
    id: 'u1',
    label: 'Test',
    livingArea: area,
    lease: {
      currentMonthlyColdRent: 400,
      marketRentPerSqm: 15,
      localComparativeRentPerSqm: 10,
      contract: { type: 'standard' },
      tenancyStart: '2020-01-01',
      cappingLimit: 0.15,
      rentControlArea: false,
      turnoverProbability: 0,
      vacancyMonthsOnTurnover: 0,
      rentLossRate: 0,
      ...lease,
    },
  });
}

function mkMarket(
  years: number,
  p: { market?: number; ovm?: number | ((i: number) => number); cpi?: (i: number) => number } = {},
  startYear = 2027,
): LeaseMarketYear[] {
  return Array.from({ length: years }, (_, i) => ({
    calendarYear: startYear + i,
    marketRentPerSqm: p.market ?? 15,
    localComparativeRentPerSqm: typeof p.ovm === 'function' ? p.ovm(i) : (p.ovm ?? 10),
    cpiIndex: p.cpi ? p.cpi(i) : 1,
  }));
}

const opts = (o: Partial<LeaseOptions> = {}): LeaseOptions => ({
  startYear: 2027,
  handoverDate: '2027-01-01',
  ...o,
});

const turnover = (calendarYear: number, vacancyMonths = 0, rentLossRate = 0): LeaseEvents => ({
  calendarYear,
  turnover: true,
  vacancyMonths,
  rentLossRate,
});

const r6 = (x: number) => Math.round(x * 1e6) / 1e6;
const allIncreases = (ys: LeaseYear[]) =>
  ys.flatMap((y) => y.increases).map((i) => ({ ...i, from: r6(i.from), to: r6(i.to) }));
const byReason = (ys: LeaseYear[], reason: string) =>
  allIncreases(ys).filter((i) => i.reason === reason);

describe('dates helpers', () => {
  it('parses and formats', () => {
    expect(parseIsoDate('2024-02-29')).toEqual({ year: 2024, month: 2, day: 29 });
    expect(() => parseIsoDate('2023-02-29')).toThrow();
    expect(() => parseIsoDate('2023-13-01')).toThrow();
    expect(() => parseIsoDate('20230101')).toThrow();
    expect(firstOfMonthIso(monthOf('2027-12-15'))).toBe('2027-12-01');
  });
});

describe('projectLease – § 558 BGB', () => {
  it('caps at 15 % and waits exactly 36 months for the next capped step', () => {
    const ys = projectLease(mkUnit(), mkMarket(5), [], opts());
    expect(byReason(ys, 'mietspiegel')).toEqual([
      { date: '2027-01-01', from: 400, to: 460, reason: 'mietspiegel' },
      { date: '2030-01-01', from: 460, to: 500, reason: 'mietspiegel' },
    ]);
    // Dec 2029 (35 months) still uses the base of Dec 2026 → no increase.
    expect(ys[2]!.monthlyRentEndOfYear).toBeCloseTo(460);
    expect(ys[3]!.monthlyRentEndOfYear).toBe(500);
    expect(ys[0]!.grossPotentialRent).toBeCloseTo(460 * 12);
  });

  it('uses the 20 % cap where applicable', () => {
    const ys = projectLease(mkUnit({ cappingLimit: 0.2 }), mkMarket(1), [], opts());
    expect(ys[0]!.monthlyRentEndOfYear).toBeCloseTo(480);
  });

  it('15-month waiting period: month 14 no increase, month 15 increase', () => {
    const ys = projectLease(mkUnit({ tenancyStart: '2025-11-01' }), mkMarket(1), [], opts());
    expect(byReason(ys, 'mietspiegel')).toEqual([
      { date: '2027-02-01', from: 400, to: 460, reason: 'mietspiegel' },
    ]);
    // mid-month tenancy start: receipt one year later, effective 3rd month after → same month count
    const mid = projectLease(mkUnit({ tenancyStart: '2025-11-20' }), mkMarket(1), [], opts());
    expect(byReason(mid, 'mietspiegel')[0]!.date).toBe('2027-02-01');
  });

  it('assumes the last increase before the simulation exhausted the cap', () => {
    const ys = projectLease(
      mkUnit({ tenancyStart: '2015-01-01', lastIncreaseDate: '2025-10-01' }),
      mkMarket(3),
      [],
      opts(),
    );
    // 15 months would allow 2027-01, but the cap base before 2025-10 is 400 / 1.15.
    expect(byReason(ys, 'mietspiegel')).toEqual([
      { date: '2028-10-01', from: 400, to: 460, reason: 'mietspiegel' },
    ]);
  });

  it('no increase when the comparative rent is below the current rent', () => {
    const ys = projectLease(mkUnit(), mkMarket(10, { ovm: 7 }), [], opts());
    expect(allIncreases(ys)).toEqual([]);
    expect(ys.every((y) => y.monthlyRentEndOfYear === 400)).toBe(true);
  });

  it('excludes modernization levies from the cap base', () => {
    const ys = projectLease(
      mkUnit(),
      mkMarket(4, { ovm: 12 }),
      [],
      opts({ modernizations: [{ date: '2027-03-01', cost: 1500 }] }),
    );
    expect(allIncreases(ys).map((i) => [i.date, i.reason, i.to])).toEqual([
      ['2027-01-01', 'mietspiegel', 460],
      ['2027-06-01', 'modernization', 470],
      ['2030-01-01', 'mietspiegel', expect.closeTo(460 * 1.15 + 10, 9)],
    ]);
  });
});

describe('projectLease – § 557b index lease', () => {
  const cpi = [1.02, 1.04, 1.0612, 1.0612, 1.05, 1.08];
  it('adjusts to CPI at most every 12 months, never via § 558, never downwards', () => {
    const ys = projectLease(
      mkUnit({
        contract: { type: 'index' },
        currentMonthlyColdRent: 500,
        lastIncreaseDate: '2026-06-01',
        localComparativeRentPerSqm: 20,
      }),
      mkMarket(6, { ovm: 20, cpi: (i) => cpi[i]! }),
      [],
      opts({ modernizations: [{ date: '2027-01-01', cost: 10000 }] }),
    );
    const inc = allIncreases(ys);
    expect(inc.every((i) => i.reason === 'index')).toBe(true);
    expect(inc.map((i) => i.date)).toEqual([
      '2027-06-01',
      '2028-06-01',
      '2029-06-01',
      '2032-01-01',
    ]);
    expect(inc[0]!.to).toBeCloseTo(510);
    expect(inc[1]!.to).toBeCloseTo(520);
    expect(inc[2]!.to).toBeCloseTo(530.6);
    // 2030 flat, 2031 lower → no change; 2032 above the last base 1.0612
    expect(inc[3]!.to).toBeCloseTo((530.6 * 1.08) / 1.0612);
  });
});

describe('projectLease – § 557a graduated lease', () => {
  it('applies steps, blocks § 558 while steps remain, then falls back to § 558', () => {
    const ys = projectLease(
      mkUnit({
        currentMonthlyColdRent: 500,
        tenancyStart: '2025-07-01',
        localComparativeRentPerSqm: 12,
        contract: {
          type: 'graduated',
          steps: [
            { from: '2026-07-01', monthlyColdRent: 500 },
            { from: '2027-07-01', monthlyColdRent: 520 },
            { from: '2028-07-01', monthlyColdRent: 540 },
          ],
        },
      }),
      mkMarket(4, { ovm: 12 }),
      [],
      opts({ modernizations: [{ date: '2027-02-01', cost: 6000 }] }),
    );
    expect(allIncreases(ys).map((i) => [i.date, i.reason, i.to])).toEqual([
      ['2027-07-01', 'staffel', 520],
      ['2028-07-01', 'staffel', 540],
      ['2029-10-01', 'mietspiegel', 575],
    ]);
  });

  it('a step with an unchanged rent restarts the clock without recording an increase', () => {
    const ys = projectLease(
      mkUnit({
        currentMonthlyColdRent: 400,
        contract: { type: 'graduated', steps: [{ from: '2027-03-15', monthlyColdRent: 400 }] },
      }),
      mkMarket(2),
      [],
      opts(),
    );
    // step applies from 2027-04; § 558 then possible from 2028-07
    expect(allIncreases(ys)).toEqual([
      { date: '2028-07-01', from: 400, to: 460, reason: 'mietspiegel' },
    ]);
  });
});

describe('projectLease – § 559 modernization levy', () => {
  it('caps at 3 €/m² within 6 years', () => {
    const ys = projectLease(
      mkUnit({ currentMonthlyColdRent: 600, localComparativeRentPerSqm: 12 }),
      mkMarket(8, { ovm: 12 }),
      [],
      opts({
        modernizations: [
          { date: '2027-01-15', cost: 30000 },
          { date: '2029-01-01', cost: 6000 },
          { date: '2033-02-01', cost: 6000 },
        ],
      }),
    );
    expect(byReason(ys, 'modernization')).toEqual([
      { date: '2027-04-01', from: 600, to: 750, reason: 'modernization' },
      { date: '2033-05-01', from: 750, to: 790, reason: 'modernization' },
    ]);
    expect(byReason(ys, 'mietspiegel')).toEqual([]);
  });

  it('caps at 2 €/m² when the rent before the levy is below 7 €/m²', () => {
    const ys = projectLease(
      mkUnit({ currentMonthlyColdRent: 300 }),
      mkMarket(2, { ovm: 6 }),
      [],
      opts({ modernizations: [{ date: '2027-01-01', cost: 30000 }] }),
    );
    expect(byReason(ys, 'modernization')).toEqual([
      { date: '2027-04-01', from: 300, to: 400, reason: 'modernization' },
    ]);
    expect(ys[0]!.grossPotentialRent).toBeCloseTo(3 * 300 + 9 * 400);
  });
});

describe('projectLease – handover', () => {
  it('pro-rates a mid-year handover and has no rent before it', () => {
    const ys = projectLease(
      mkUnit({ currentMonthlyColdRent: 500 }),
      mkMarket(2),
      [turnover(2027)],
      opts({ handoverDate: '2027-04-16' }),
    );
    expect(ys[0]!.grossPotentialRent).toBeCloseTo(250 + 2 * 500 + 6 * 750);
    expect(ys[0]!.turnover).toBe(true);
  });

  it('ignores turnovers before the handover and yields zeros for years before it', () => {
    const ys = projectLease(
      mkUnit({ currentMonthlyColdRent: 500 }),
      mkMarket(2),
      [turnover(2027, 2)],
      opts({ handoverDate: '2028-01-01' }),
    );
    expect(ys[0]).toMatchObject({
      grossPotentialRent: 0,
      effectiveRent: 0,
      monthlyRentEndOfYear: 0,
      turnover: false,
    });
    expect(ys[1]!.grossPotentialRent).toBe(6000);
  });

  it('handover before the start year counts the full first year', () => {
    const ys = projectLease(
      mkUnit({ currentMonthlyColdRent: 500 }),
      mkMarket(1),
      [],
      opts({ handoverDate: '2026-06-15' }),
    );
    expect(ys[0]!.grossPotentialRent).toBe(6000);
  });

  it('validates the market calendar', () => {
    expect(() => projectLease(mkUnit(), mkMarket(2, {}, 2028), [], opts())).toThrow();
    expect(projectLease(mkUnit(), [], [], opts())).toEqual([]);
  });
});

describe('projectLease – turnover and rent control', () => {
  const rc = { rentControlArea: true };

  it('re-lets with vacancy, rent loss and the § 556d cap (OVM + 10 %)', () => {
    const ys = projectLease(mkUnit(rc), mkMarket(3), [turnover(2028, 2, 0.02)], opts());
    const y = ys[1]!;
    expect(y.turnover).toBe(true);
    expect(y.grossPotentialRent).toBeCloseTo(460 * 6 + 550 * 6);
    expect(y.vacancyLoss).toBeCloseTo(1100);
    expect(y.rentLoss).toBeCloseTo(0.02 * (6060 - 1100));
    expect(y.effectiveRent).toBeCloseTo(6060 - 1100 - y.rentLoss);
    expect(byReason(ys, 'relet')).toEqual([
      { date: '2028-09-01', from: expect.closeTo(460, 9), to: 550, reason: 'relet' },
    ]);
    // new tenancy restarts the 15-month clock: earliest § 558 effective 2029-12 (OVM 500 < 550 → none)
    expect(byReason(ys, 'mietspiegel')).toHaveLength(1);
  });

  it('new tenancy gets § 558 increases 15 months after move-in', () => {
    const ys = projectLease(
      mkUnit(rc),
      mkMarket(4, { ovm: (i) => (i < 2 ? 10 : 14) }),
      [turnover(2028, 2)],
      opts(),
    );
    expect(byReason(ys, 'mietspiegel').map((i) => i.date)).toEqual(['2027-01-01', '2029-12-01']);
    expect(byReason(ys, 'mietspiegel')[1]!.to).toBeCloseTo(550 * 1.15);
  });

  it('§ 556e: a higher previous rent may be kept', () => {
    const ys = projectLease(
      mkUnit({ ...rc, currentMonthlyColdRent: 700 }),
      mkMarket(2),
      [turnover(2028)],
      opts(),
    );
    expect(byReason(ys, 'relet')[0]!.to).toBe(700);
  });

  it('§ 556e: previousRentPerSqm from the input raises the Vormiete (first turnover)', () => {
    const ys = projectLease(
      mkUnit({
        ...rc,
        currentMonthlyColdRent: 700,
        rentControlExemptions: {
          previousRentPerSqm: 14.5,
          newBuild: false,
          comprehensiveModernization: false,
        },
      }),
      mkMarket(2),
      [turnover(2028)],
      opts(),
    );
    expect(byReason(ys, 'relet')[0]!.to).toBeCloseTo(725);
  });

  it('§ 556e Abs. 1 Satz 2: increases in the last year before the end are disregarded', () => {
    const run = (tenancyStart: string) =>
      byReason(
        projectLease(
          mkUnit({ ...rc, tenancyStart }),
          mkMarket(2, { ovm: (i) => (i === 0 ? 10 : 8) }),
          [turnover(2028)],
          opts(),
        ),
        'relet',
      )[0]!.to;
    expect(run('2026-06-01')).toBeCloseTo(440); // increase 2027-09 disregarded → cap 8 × 1.1 × 50
    expect(run('2026-01-01')).toBeCloseTo(460); // increase 2027-04 counts
  });

  it('§ 556e Abs. 2: recent modernization raises the cap', () => {
    const ys = projectLease(
      mkUnit(rc),
      mkMarket(2),
      [turnover(2028)],
      opts({ modernizations: [{ date: '2027-03-01', cost: 3000 }] }),
    );
    expect(byReason(ys, 'modernization')[0]!.to).toBeCloseTo(480);
    expect(byReason(ys, 'relet')[0]!.to).toBeCloseTo(570);
  });

  it('newBuild exemption (§ 556f) removes the cap; no rent control area → market rent', () => {
    const nb = projectLease(
      mkUnit({
        ...rc,
        rentControlExemptions: { newBuild: true, comprehensiveModernization: false },
      }),
      mkMarket(2),
      [turnover(2028)],
      opts(),
    );
    expect(byReason(nb, 'relet')[0]!.to).toBe(750);
    const free = projectLease(mkUnit(), mkMarket(2), [turnover(2028)], opts());
    expect(byReason(free, 'relet')[0]!.to).toBe(750);
  });

  it('comprehensive modernization exempts only the first letting; discount applies', () => {
    const ys = projectLease(
      mkUnit({
        ...rc,
        rentControlExemptions: { newBuild: false, comprehensiveModernization: true },
      }),
      mkMarket(3),
      [turnover(2027), turnover(2029)],
      opts({ reletDiscount: 0.1 }),
    );
    expect(byReason(ys, 'relet').map((i) => i.to)).toEqual([675, expect.closeTo(607.5, 9)]);
  });

  it('rent control after the sunset only if it continues', () => {
    const run = (rentControlContinues?: boolean) =>
      byReason(
        projectLease(mkUnit(rc), mkMarket(5), [turnover(2030)], opts({ rentControlContinues })),
        'relet',
      )[0]!.to;
    expect(run()).toBeCloseTo(550);
    expect(run(false)).toBe(750);
    // before the sunset the flag is irrelevant
    expect(
      byReason(
        projectLease(
          mkUnit(rc),
          mkMarket(2),
          [turnover(2028)],
          opts({ rentControlContinues: false }),
        ),
        'relet',
      )[0]!.to,
    ).toBeCloseTo(550);
  });

  it('fractional vacancy, turnover during vacancy ignored, relet beyond horizon', () => {
    const ys = projectLease(
      mkUnit(),
      mkMarket(3),
      [turnover(2027, 1.5), turnover(2028, 18), turnover(2029, 2)],
      opts(),
    );
    expect(ys[0]!.vacancyLoss).toBeCloseTo(750 * 1.5);
    expect(ys[1]!.turnover).toBe(true);
    expect(ys[2]!.turnover).toBe(false); // still vacant in July 2029
    expect(ys[2]!.vacancyLoss).toBeCloseTo(750 * 12);
    const late = projectLease(mkUnit(), mkMarket(1), [turnover(2027, 8)], opts());
    expect(byReason(late, 'relet')).toEqual([]);
    expect(late[0]!.vacancyLoss).toBeCloseTo(750 * 6);
  });

  it('modernization during vacancy is priced into the relet, not levied on the new tenant', () => {
    const ys = projectLease(
      mkUnit({ ...rc, currentMonthlyColdRent: 500 }),
      mkMarket(3),
      [turnover(2027, 3)],
      opts({ modernizations: [{ date: '2027-08-01', cost: 3000 }] }),
    );
    expect(byReason(ys, 'modernization')).toEqual([]);
  });
});

describe('projectLease – fixture', () => {
  it('Berlin ETW: conservative history blocks increases until 36 months after the last one', () => {
    const unit = unitSchema.parse(berlinEtw2Zi.property.units[0]);
    const ys = projectLease(unit, mkMarket(5, { market: 15.5, ovm: 10.8 }), [], opts());
    const inc = byReason(ys, 'mietspiegel');
    expect(inc[0]!.date).toBe('2027-06-01');
    expect(inc[0]!.to).toBeCloseTo(Math.min(620 * 1.15, 10.8 * 62));
  });
});

// ---------- property tests ----------

const leaseArb = fc.record({
  current: fc.integer({ min: 200, max: 1500 }),
  area: fc.integer({ min: 30, max: 120 }),
  cap: fc.constantFrom(0.15 as const, 0.2 as const),
  type: fc.constantFrom('standard', 'index', 'graduated'),
  tenancyYear: fc.integer({ min: 2010, max: 2026 }),
  lastIncreaseOffset: fc.option(fc.integer({ min: 0, max: 60 })),
  stepIncrements: fc.array(fc.integer({ min: 0, max: 50 }), { minLength: 1, maxLength: 4 }),
  years: fc.integer({ min: 1, max: 15 }),
  ovm: fc.array(fc.double({ min: 5, max: 25, noNaN: true }), { minLength: 15, maxLength: 15 }),
  cpiGrowth: fc.array(fc.double({ min: -0.02, max: 0.08, noNaN: true }), {
    minLength: 15,
    maxLength: 15,
  }),
  mods: fc.array(
    fc.record({
      year: fc.integer({ min: 2027, max: 2040 }),
      month: fc.integer({ min: 1, max: 12 }),
      cost: fc.integer({ min: 0, max: 60000 }),
    }),
    { maxLength: 3 },
  ),
  handoverMonth: fc.integer({ min: 1, max: 12 }),
});

type LeaseCase = typeof leaseArb extends fc.Arbitrary<infer T> ? T : never;
const pad = (n: number) => String(n).padStart(2, '0');

function build(c: LeaseCase) {
  const tenancyStart = `${c.tenancyYear}-03-01`;
  const lastIncrease =
    c.lastIncreaseOffset === null
      ? undefined
      : firstOfMonthIso(
          Math.min(monthOf(tenancyStart) + c.lastIncreaseOffset, monthOf('2026-12-01')),
        );
  let rent = c.current;
  const contract =
    c.type === 'graduated'
      ? {
          type: 'graduated' as const,
          steps: c.stepIncrements.map((inc, i) => ({
            from: `${2027 + i}-07-01`,
            monthlyColdRent: (rent += inc),
          })),
        }
      : { type: c.type as 'standard' | 'index' };
  const unit = mkUnit(
    {
      currentMonthlyColdRent: c.current,
      cappingLimit: c.cap,
      contract,
      tenancyStart,
      lastIncreaseDate: lastIncrease,
    },
    c.area,
  );
  let cpi = 1;
  const market = mkMarket(c.years, {
    ovm: (i) => c.ovm[i]!,
    cpi: (i) => (cpi *= 1 + c.cpiGrowth[i]!),
  });
  const o = opts({
    handoverDate: `2027-${pad(c.handoverMonth)}-01`,
    modernizations: c.mods.map((m) => ({ date: `${m.year}-${pad(m.month)}-01`, cost: m.cost })),
  });
  return { unit, market, o };
}

describe('projectLease – properties', () => {
  it('rent never decreases for a sitting tenant', () => {
    fc.assert(
      fc.property(leaseArb, (c) => {
        const { unit, market, o } = build(c);
        const ys = projectLease(unit, market, [], o);
        for (const i of allIncreases(ys)) expect(i.to).toBeGreaterThanOrEqual(i.from - 1e-9);
        const ends = ys.map((y) => y.monthlyRentEndOfYear);
        for (let k = 1; k < ends.length; k++)
          expect(ends[k]!).toBeGreaterThanOrEqual(ends[k - 1]! - 1e-9);
      }),
      { numRuns: 300 },
    );
  });

  it('§ 558 increases never exceed the cap within any 36-month window', () => {
    fc.assert(
      fc.property(leaseArb, (c) => {
        const { unit, market, o } = build({ ...c, type: 'standard' });
        const inc = allIncreases(projectLease(unit, market, [], o)).map((i) => ({
          ...i,
          g: monthOf(i.date),
        }));
        const rentAt = (g: number) => inc.filter((i) => i.g <= g).at(-1)?.to ?? c.current;
        for (const i of inc.filter((x) => x.reason === 'mietspiegel')) {
          const start = i.g - RENT_LAW.value.cappingPeriodMonths;
          const sum = inc
            .filter((x) => x.reason === 'mietspiegel' && x.g > start && x.g <= i.g)
            .reduce((s, x) => s + x.to - x.from, 0);
          expect(sum).toBeLessThanOrEqual(c.cap * rentAt(start) + 1e-4); // Rundungstoleranz < 0,01 Cent
        }
      }),
      { numRuns: 300 },
    );
  });

  it('is deterministic', () => {
    fc.assert(
      fc.property(leaseArb, fc.integer({ min: 2027, max: 2041 }), (c, ty) => {
        const { unit, market, o } = build(c);
        const ev = [turnover(ty, 2, 0.03)];
        expect(projectLease(unit, market, ev, o)).toEqual(projectLease(unit, market, ev, o));
      }),
      { numRuns: 100 },
    );
  });
});
