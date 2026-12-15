import type { ScenarioInputRaw } from '@immo-sim/engine';

export type RawProperty = ScenarioInputRaw['property'];
export type RawFinancing = ScenarioInputRaw['financing'];
export type RawTranche = RawFinancing['tranches'][number];
export type ComponentType = RawProperty['components'][number]['type'];

export const COMPONENT_LABELS: Record<ComponentType, string> = {
  roof: 'Dach',
  heating: 'Heizung',
  windows: 'Fenster',
  facade: 'Fassade',
  pipes: 'Leitungen',
  bathrooms: 'Bäder',
};

export function newComponent(): RawProperty['components'][number] {
  return {
    type: 'roof',
    ageYears: 0,
    remainingLifeYears: 30,
    renewalCostPerSqm: 100,
    costShare: 1,
    paidFromWegReserve: false,
  };
}

export function newUnit(n: number): RawProperty['units'][number] {
  return {
    id: `we-${n}`,
    label: `Einheit ${n}`,
    livingArea: 50,
    lease: {
      currentMonthlyColdRent: 500,
      marketRentPerSqm: 10,
      localComparativeRentPerSqm: 10,
      contract: { type: 'standard' },
      tenancyStart: '2020-01-01',
      cappingLimit: 0.2,
      rentControlArea: false,
      rentControlExemptions: { newBuild: false, comprehensiveModernization: false },
      turnoverProbability: 0.08,
      vacancyMonthsOnTurnover: 2,
      rentLossRate: 0.02,
    },
  };
}

export function newTranche(n: number, type: RawTranche['type'] = 'annuity'): RawTranche {
  const base = {
    id: `tranche-${n}`,
    label: `Darlehen ${n}`,
    principal: 100_000,
    interestRate: 0.035,
    fixedRatePeriodYears: 10,
    specialRepaymentRightRate: 0,
    commitmentFeeRateMonthly: 0,
    commitmentFreeMonths: 0,
  };
  if (type === 'annuity') return { ...base, type, initialRepaymentRate: 0.02 };
  if (type === 'bullet') return { ...base, type, termYears: 10 };
  return {
    ...base,
    type,
    program: '',
    termYears: 25,
    repaymentFreeYears: 3,
    repaymentGrantRate: 0,
    repaymentGrantAfterMonths: 0,
  };
}
