import { describe, expect, it } from 'vitest';
import { berlinEtw2Zi } from '../src/fixtures/berlin-etw-2zi';
import { parseScenario, type ScenarioInputRaw } from '../src/schema/input';
import { computeAcquisitionCosts, landShareOf } from '../src/tax/acquisition';

function scenario(mutate: (s: ScenarioInputRaw) => void = () => {}) {
  const raw = structuredClone(berlinEtw2Zi);
  mutate(raw);
  return parseScenario(raw);
}

describe('computeAcquisitionCosts', () => {
  it('Berlin fixture, land mode standardLandValue (golden)', () => {
    const acq = computeAcquisitionCosts(scenario());
    // realEstatePrice = 245,000 − 3,000 inventory = 242,000
    // transferTax     = 6 % (BE) × 242,000      = 14,520
    // notary          = 2 % × 245,000           = 4,900
    // broker          = 3.57 % × 245,000        = 8,746.50
    // total           = 245,000 + 14,520 + 4,900 + 8,746.50 = 273,166.50
    // inventoryBasis  = 3,000 + 13,646.50 × 3,000 / 245,000 = 3,167.10
    // realEstateBasis = 273,166.50 − 3,167.10 = 269,999.40
    // landValue       = 4,000 €/m² × 780 m² × 0.028 = 87,360 → landShare = 87,360 / 242,000
    // buildingBasis   = 269,999.40 × 154,640 / 242,000 = 172,531.848
    expect(acq.realEstatePrice).toBe(242_000);
    expect(acq.transferTax).toBeCloseTo(14_520, 6);
    expect(acq.notary).toBeCloseTo(4_900, 6);
    expect(acq.broker).toBeCloseTo(8_746.5, 6);
    expect(acq.total).toBeCloseTo(273_166.5, 6);
    expect(acq.inventoryBasis).toBeCloseTo(3_167.1, 6);
    expect(acq.landShare).toBeCloseTo(87_360 / 242_000, 12);
    expect(acq.landBasis).toBeCloseTo(97_467.552, 6);
    expect(acq.buildingBasis).toBeCloseTo(172_531.848, 6);
    expect(acq.landBasis + acq.buildingBasis + acq.inventoryBasis).toBeCloseTo(acq.total, 6);
  });

  it('land mode share, transfer tax override, no inventory', () => {
    const acq = computeAcquisitionCosts(
      scenario((s) => {
        s.property.land = { mode: 'share', landValueShare: 0.25 };
        s.purchase.transferTaxRate = 0.035;
        s.purchase.inventoryValue = 0;
        s.purchase.brokerRate = 0;
      }),
    );
    // 245,000 × (1 + 0.035 + 0.02) = 258,475; building 75 % = 193,856.25
    expect(acq.transferTax).toBeCloseTo(8_575, 6);
    expect(acq.inventoryBasis).toBe(0);
    expect(acq.landShare).toBe(0.25);
    expect(acq.buildingBasis).toBeCloseTo(193_856.25, 6);
  });

  it('caps the land share at 1 when the land value exceeds the price', () => {
    const acq = computeAcquisitionCosts(
      scenario((s) => {
        s.property.land = {
          mode: 'standardLandValue',
          standardLandValuePerSqm: 50_000,
          plotArea: 780,
          ownershipShare: 0.028,
        };
      }),
    );
    expect(acq.landShare).toBe(1);
    expect(acq.buildingBasis).toBeCloseTo(0, 6);
  });

  it('landShareOf handles a zero real-estate price', () => {
    const land = {
      mode: 'standardLandValue' as const,
      standardLandValuePerSqm: 100,
      plotArea: 10,
      ownershipShare: 1,
    };
    expect(landShareOf(land, 0)).toBe(1);
    expect(landShareOf({ ...land, standardLandValuePerSqm: 0 }, 0)).toBe(0);
  });
});
