// `vitest` is a devDependency of the engine only and not resolvable from apps/web; import the
// engine's copy by path so both tsc and the runner resolve the same module.
import { describe, expect, it } from '../../../../packages/engine/node_modules/vitest';
import { berlinEtw2Zi, type ScenarioInputRaw } from '@immo-sim/engine';
import { applyProposals, coerceValue } from './apply';
import { currentValue, fieldLabel, findField, formatFieldValue } from './fields';
import { mockExtraction } from './mock';
import { normalizeExtraction, type Proposal } from './schema';

const p = (path: string, value: Proposal['value'], extra: Partial<Proposal> = {}): Proposal => ({
  path,
  value,
  confidence: 'hoch',
  source: { fileName: 'Expose.pdf', page: 1, quote: '…' },
  ...extra,
});

const mfh = (): ScenarioInputRaw => {
  const s = JSON.parse(JSON.stringify(berlinEtw2Zi)) as ScenarioInputRaw;
  s.property.kind = 'MFH';
  return s;
};

describe('applyProposals', () => {
  it('sets simple values and validates', () => {
    const { scenario, errors } = applyProposals(berlinEtw2Zi, [
      p('purchase.price', 239_000),
      p('operatingCosts.maintenanceReserveContribution', 62),
      p('property.units.0.lease.currentMonthlyColdRent', 640),
    ]);
    expect(errors).toEqual([]);
    expect(scenario.purchase.price).toBe(239_000);
    expect(scenario.operatingCosts.maintenanceReserveContribution).toBe(62);
    expect(scenario.property.units[0]!.lease.currentMonthlyColdRent).toBe(640);
  });

  it('does not mutate the base scenario', () => {
    const before = JSON.stringify(berlinEtw2Zi);
    applyProposals(berlinEtw2Zi, [p('purchase.price', 1)]);
    expect(JSON.stringify(berlinEtw2Zi)).toBe(before);
  });

  it('converts percent rates and de-DE number strings', () => {
    const { scenario, errors } = applyProposals(berlinEtw2Zi, [
      p('purchase.brokerRate', 3.57),
      p('purchase.price', '239.000,00 €'),
    ]);
    expect(errors).toEqual([]);
    expect(scenario.purchase.brokerRate).toBeCloseTo(0.0357, 10);
    expect(scenario.purchase.price).toBe(239_000);
  });

  it('converts German dates and rejects invalid values', () => {
    const { scenario, errors } = applyProposals(berlinEtw2Zi, [
      p('purchase.contractDate', '1.12.2026'),
      p('purchase.price', 'auf Anfrage'),
      p('property.kind', 'Villa'),
    ]);
    expect(scenario.purchase.contractDate).toBe('2026-12-01');
    expect(errors.map((e) => e.path)).toEqual(['purchase.price', 'property.kind']);
  });

  it('reports unknown paths without applying them', () => {
    const { scenario, errors } = applyProposals(berlinEtw2Zi, [p('purchase.foo', 1)]);
    expect(errors).toEqual([{ path: 'purchase.foo', message: expect.stringContaining('Unbekannt') }]);
    expect(scenario).toEqual(berlinEtw2Zi);
  });

  it('creates MFH units on demand and reports the area mismatch from validation', () => {
    const { scenario, errors } = applyProposals(mfh(), [
      p('property.units.1.livingArea', 70),
      p('property.units.1.lease.currentMonthlyColdRent', 700),
      p('property.units.1.label', 'WE 2, EG rechts'),
    ]);
    expect(scenario.property.units).toHaveLength(2);
    expect(scenario.property.units[1]).toMatchObject({
      id: 'we-2',
      label: 'WE 2, EG rechts',
      livingArea: 70,
    });
    expect(scenario.property.units[1]!.lease.currentMonthlyColdRent).toBe(700);
    expect(errors).toEqual([{ path: 'property.livingArea', message: expect.stringContaining('≠') }]);
  });

  it('builds a valid MFH when total area is accepted as well', () => {
    const { errors } = applyProposals(mfh(), [
      p('property.units.1.livingArea', 70),
      p('property.livingArea', 132),
    ]);
    expect(errors).toEqual([]);
  });

  it('flags a second unit on an ETW', () => {
    const { errors } = applyProposals(berlinEtw2Zi, [p('property.units.1.livingArea', 40)]);
    expect(errors.some((e) => e.message.includes('genau eine Einheit'))).toBe(true);
  });

  it('keeps ETW unit area and total area in sync', () => {
    const { scenario, errors } = applyProposals(berlinEtw2Zi, [p('property.livingArea', 62.4)]);
    expect(errors).toEqual([]);
    expect(scenario.property.units[0]!.livingArea).toBe(62.4);
  });

  it('addresses components by type and appends missing ones', () => {
    const base = JSON.parse(JSON.stringify(berlinEtw2Zi)) as ScenarioInputRaw;
    base.property.components = base.property.components.filter((c) => c.type !== 'roof');
    const { scenario, errors } = applyProposals(base, [
      p('property.components.heating.ageYears', 19),
      p('property.components.roof.ageYears', 12),
    ]);
    expect(errors).toEqual([]);
    expect(scenario.property.components.find((c) => c.type === 'heating')!.ageYears).toBe(19);
    const roof = scenario.property.components.find((c) => c.type === 'roof')!;
    expect(roof).toMatchObject({ ageYears: 12, costShare: 0.028, paidFromWegReserve: true });
  });

  it('switches land method only together with a Bodenrichtwert', () => {
    const base = JSON.parse(JSON.stringify(berlinEtw2Zi)) as ScenarioInputRaw;
    base.property.land = { mode: 'share', landValueShare: 0.2 };
    const alone = applyProposals(base, [p('property.land.ownershipShare', 0.03)]);
    expect(alone.errors).toHaveLength(1);
    expect(alone.scenario.property.land).toEqual({ mode: 'share', landValueShare: 0.2 });

    const both = applyProposals(base, [
      p('property.land.standardLandValuePerSqm', 3_500),
      p('property.land.ownershipShare', 0.03),
    ]);
    expect(both.scenario.property.land).toEqual({
      mode: 'standardLandValue',
      standardLandValuePerSqm: 3_500,
      ownershipShare: 0.03,
    });
    expect(both.errors.map((e) => e.path)).toEqual(['property.land.plotArea']);
  });

  it('replaces the lease contract type and rejects graduated rent', () => {
    const { scenario, errors } = applyProposals(berlinEtw2Zi, [
      p('property.units.0.lease.contract.type', 'index'),
    ]);
    expect(errors).toEqual([]);
    expect(scenario.property.units[0]!.lease.contract).toEqual({ type: 'index' });
    const g = applyProposals(berlinEtw2Zi, [p('property.units.0.lease.contract.type', 'graduated')]);
    expect(g.errors).toHaveLength(1);
  });

  it('creates loan tranches on demand', () => {
    const { scenario, errors } = applyProposals(berlinEtw2Zi, [
      p('financing.tranches.1.principal', 20_000),
      p('financing.tranches.1.interestRate', 0.039),
    ]);
    expect(errors).toEqual([]);
    expect(scenario.financing.tranches[1]).toMatchObject({
      id: 'tranche-2',
      principal: 20_000,
      interestRate: 0.039,
    });
  });

  it('applies the whole demo result to the Berlin fixture without errors', () => {
    const { proposals } = mockExtraction(['Expose.pdf']);
    const { errors } = applyProposals(berlinEtw2Zi, proposals);
    expect(errors).toEqual([]);
  });
});

describe('coerceValue', () => {
  it('handles booleans and integers', () => {
    expect(coerceValue(findField('property.units.0.lease.rentControlArea')!, 'ja')).toEqual({
      value: true,
    });
    expect(coerceValue(findField('property.constructionYear')!, 1910.5)).toEqual({
      error: 'Ganze Zahl erwartet',
    });
  });
});

describe('fields', () => {
  it('labels, resolves and formats paths', () => {
    expect(fieldLabel('property.units.0.lease.currentMonthlyColdRent')).toBe(
      'Einheit 1 · Nettokaltmiete aktuell',
    );
    expect(fieldLabel('property.components.heating.ageYears')).toBe('Bauteil Heizung · Alter');
    expect(currentValue(berlinEtw2Zi, 'property.components.heating.ageYears')).toBe(18);
    expect(currentValue(berlinEtw2Zi, 'property.units.3.livingArea')).toBeUndefined();
    expect(formatFieldValue('purchase.brokerRate', 0.0357)).toBe('3,57 %');
    expect(formatFieldValue('purchase.price', 239000)).toBe('239.000 €');
    expect(formatFieldValue('purchase.contractDate', '2026-12-01')).toBe('01.12.2026');
    expect(findField('property.components.garage.ageYears')).toBeUndefined();
  });
});

describe('normalizeExtraction', () => {
  it('maps sentinel values to undefined and drops malformed entries', () => {
    const r = normalizeExtraction({
      documents: [{ fileName: 'a.pdf', detectedType: 'unbekannt', summary: 'x' }],
      proposals: [
        {
          path: 'purchase.price',
          value: 1,
          unit: '',
          confidence: 'hoch',
          source: { fileName: 'a.pdf', page: 0, quote: 'q' },
          note: '',
        },
        { path: 'purchase.price', value: null },
      ],
      wegFigures: [{ key: 'foo', value: 1 }],
      missing: ['Bodenrichtwert', 3],
    });
    expect(r.documents[0]!.detectedType).toBe('sonstiges');
    expect(r.proposals).toHaveLength(1);
    expect(r.proposals[0]).toMatchObject({ unit: undefined, note: undefined });
    expect(r.proposals[0]!.source.page).toBeUndefined();
    expect(r.wegFigures).toEqual([]);
    expect(r.risks).toEqual([]);
    expect(r.missing).toEqual(['Bodenrichtwert']);
  });
});
