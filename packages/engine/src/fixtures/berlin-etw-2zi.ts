import { MARKET_PROCESS_DEFAULTS } from '../config/defaults/market';
import type { ScenarioInputRaw } from '../schema/input';

/**
 * Example: 2-room condominium in Berlin (Altbau, Mietpreisbremse area), bought Dec 2026.
 * Values are plausible illustrations, not market data.
 */
export const berlinEtw2Zi: ScenarioInputRaw = {
  schemaVersion: 1,
  name: 'Berlin-ETW 2-Zimmer',
  description: 'Vermietete Altbau-ETW, 62 m², Berlin-Neukölln, Bestandsmieter seit 2019',
  property: {
    kind: 'ETW',
    federalState: 'BE',
    municipality: 'Berlin',
    constructionYear: 1910,
    completionYear: 1911,
    livingArea: 62,
    units: [
      {
        id: 'we-1',
        label: 'WE 12, 2. OG links',
        livingArea: 62,
        lease: {
          currentMonthlyColdRent: 620,
          marketRentPerSqm: 15.5,
          localComparativeRentPerSqm: 10.8,
          contract: { type: 'standard' },
          tenancyStart: '2019-04-01',
          lastIncreaseDate: '2024-06-01',
          cappingLimit: 0.15,
          rentControlArea: true,
          rentControlExemptions: { newBuild: false, comprehensiveModernization: false },
          turnoverProbability: 0.08,
          vacancyMonthsOnTurnover: 2,
          rentLossRate: 0.02,
        },
      },
    ],
    land: {
      mode: 'standardLandValue',
      standardLandValuePerSqm: 4_000,
      plotArea: 780,
      ownershipShare: 0.028,
    },
    condition: 'average',
    components: [
      {
        type: 'roof',
        ageYears: 25,
        remainingLifeYears: 15,
        renewalCostPerSqm: 180,
        costShare: 0.028,
        paidFromWegReserve: true,
      },
      {
        type: 'heating',
        ageYears: 18,
        remainingLifeYears: 4,
        renewalCostPerSqm: 120,
        costShare: 0.028,
        paidFromWegReserve: true,
      },
      {
        type: 'windows',
        ageYears: 28,
        remainingLifeYears: 7,
        renewalCostPerSqm: 90,
        costShare: 1,
        paidFromWegReserve: false,
      },
      {
        type: 'facade',
        ageYears: 30,
        remainingLifeYears: 10,
        renewalCostPerSqm: 150,
        costShare: 0.028,
        paidFromWegReserve: true,
      },
      {
        type: 'pipes',
        ageYears: 40,
        remainingLifeYears: 8,
        renewalCostPerSqm: 110,
        costShare: 0.028,
        paidFromWegReserve: true,
      },
      {
        type: 'bathrooms',
        ageYears: 20,
        remainingLifeYears: 5,
        renewalCostPerSqm: 250,
        costShare: 1,
        paidFromWegReserve: false,
      },
    ],
  },
  purchase: {
    contractDate: '2026-12-01',
    handoverDate: '2027-01-01',
    price: 245_000,
    notaryAndLandRegistryRate: 0.02,
    brokerRate: 0.0357,
    inventoryValue: 3_000,
    immediateMeasures: [
      { label: 'Malerarbeiten & Bodenbelag', amount: 6_000, kind: 'maintenance' },
    ],
  },
  operatingCosts: {
    nonRecoverableHousingFee: 35,
    maintenanceReserveContribution: 55,
    wegManagementFee: 30,
    rentalManagementFee: 0,
    ownMaintenancePerSqmYear: 5,
    costGrowthRate: 0.025,
  },
  financing: {
    tranches: [
      {
        type: 'annuity',
        id: 'bank-1',
        label: 'Hausbank 10 J.',
        principal: 230_000,
        interestRate: 0.0365,
        fixedRatePeriodYears: 10,
        initialRepaymentRate: 0.02,
        specialRepaymentRightRate: 0.05,
      },
    ],
    followUp: { mode: 'fixed', interestRate: 0.04 },
    followUpFixedRatePeriodYears: 10,
  },
  investor: {
    otherTaxableIncome: { start: 72_000, growthRate: 0.025, jumps: [] },
    assessment: 'single',
    churchTax: { enabled: false },
    depreciation: { method: 'linear', special7b: false },
  },
  exit: {
    holdingPeriod: 15,
    saleCostRate: 0.01,
    valuation: { mode: 'growth', annualAppreciation: 0.02 },
  },
  benchmark: {
    expectedReturn: 0.07,
    volatility: 0.16,
    ter: 0.002,
    baseRateAssumption: 0.025,
  },
  simulation: {
    horizonYears: 30,
    startYear: 2027,
    paths: 10_000,
    seed: 42,
    correlation: MARKET_PROCESS_DEFAULTS.value.correlation.map((row) => [...row]),
    processes: {
      interestRate: { ...MARKET_PROCESS_DEFAULTS.value.interestRate },
      inflation: { ...MARKET_PROCESS_DEFAULTS.value.inflation },
      marketRent: { ...MARKET_PROCESS_DEFAULTS.value.marketRent },
      priceMultiple: { ...MARKET_PROCESS_DEFAULTS.value.priceMultiple },
    },
  },
};
