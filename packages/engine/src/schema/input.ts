import { z } from 'zod';
import { MARKET_FACTORS } from '../config/defaults/market';
import {
  federalState,
  isoDate,
  money,
  nonNegMoney,
  positive,
  rate,
  unitRate,
  year,
} from './common';

// ---------- Object ----------

export const componentTypes = [
  'roof',
  'heating',
  'windows',
  'facade',
  'pipes',
  'bathrooms',
] as const;

export const buildingComponentSchema = z.object({
  type: z.enum(componentTypes),
  ageYears: z.number().nonnegative(),
  remainingLifeYears: z.number().nonnegative(),
  renewalCostPerSqm: nonNegMoney,
  /** Share of the cost borne by the investor (ETW: Miteigentumsanteil for common property, 1 for Sondereigentum). */
  costShare: unitRate.default(1),
  /** Paid from the WEG maintenance reserve instead of directly (ETW only). */
  paidFromWegReserve: z.boolean().default(false),
});

const indexLease = z.object({ type: z.literal('index') });
const standardLease = z.object({ type: z.literal('standard') });
const graduatedLease = z.object({
  type: z.literal('graduated'),
  /** § 557a BGB: rent steps as absolute monthly cold rent from the given date. */
  steps: z.array(z.object({ from: isoDate, monthlyColdRent: nonNegMoney })).min(1),
});

export const leaseSchema = z.object({
  currentMonthlyColdRent: nonNegMoney,
  /** Achievable market rent on re-letting, €/m² per month. */
  marketRentPerSqm: nonNegMoney,
  /** Ortsübliche Vergleichsmiete (Mietspiegel), €/m² per month. */
  localComparativeRentPerSqm: nonNegMoney,
  contract: z.discriminatedUnion('type', [standardLease, indexLease, graduatedLease]),
  tenancyStart: isoDate,
  lastIncreaseDate: isoDate.optional(),
  /** § 558 Abs. 3 BGB */
  cappingLimit: z.union([z.literal(0.15), z.literal(0.2)]),
  /** § 556d BGB */
  rentControlArea: z.boolean(),
  rentControlExemptions: z
    .object({
      /** § 556e Abs. 1 BGB: higher previous rent may be kept. */
      previousRentPerSqm: nonNegMoney.optional(),
      /** § 556f Satz 1 BGB */
      newBuild: z.boolean().default(false),
      /** § 556f Satz 2 BGB */
      comprehensiveModernization: z.boolean().default(false),
    })
    .default({ newBuild: false, comprehensiveModernization: false }),
  turnoverProbability: unitRate,
  vacancyMonthsOnTurnover: z.number().nonnegative().max(24),
  rentLossRate: unitRate,
});

export const unitSchema = z.object({
  id: z.string().min(1),
  label: z.string().min(1),
  livingArea: positive,
  lease: leaseSchema,
});

const landShare = z.object({ mode: z.literal('share'), landValueShare: unitRate });
const landStandardValue = z.object({
  mode: z.literal('standardLandValue'),
  standardLandValuePerSqm: nonNegMoney,
  plotArea: positive,
  /** ETW: Miteigentumsanteil (e. g. 0.025 = 25/1000); MFH: 1. */
  ownershipShare: unitRate,
});

export const propertySchema = z
  .object({
    kind: z.enum(['ETW', 'MFH']),
    federalState,
    municipality: z.string().optional(),
    constructionYear: year,
    completionYear: year,
    livingArea: positive,
    units: z.array(unitSchema).min(1),
    land: z.discriminatedUnion('mode', [landShare, landStandardValue]),
    condition: z.enum(['new', 'good', 'average', 'poor']),
    components: z.array(buildingComponentSchema),
  })
  .superRefine((p, ctx) => {
    if (p.kind === 'ETW' && p.units.length !== 1) {
      ctx.addIssue({
        code: 'custom',
        path: ['units'],
        message: 'ETW muss genau eine Einheit haben',
      });
    }
    if (p.completionYear < p.constructionYear) {
      ctx.addIssue({
        code: 'custom',
        path: ['completionYear'],
        message: 'Fertigstellung vor Baubeginn',
      });
    }
    const unitArea = p.units.reduce((s, u) => s + u.livingArea, 0);
    if (Math.abs(unitArea - p.livingArea) > 0.5) {
      ctx.addIssue({
        code: 'custom',
        path: ['livingArea'],
        message: `Summe der Einheitenflächen (${unitArea}) ≠ Wohnfläche (${p.livingArea})`,
      });
    }
    const ids = new Set(p.units.map((u) => u.id));
    if (ids.size !== p.units.length) {
      ctx.addIssue({ code: 'custom', path: ['units'], message: 'Einheiten-IDs nicht eindeutig' });
    }
  });

// ---------- Purchase ----------

export const purchaseSchema = z.object({
  /** Date of the notarised purchase contract (relevant for § 23 EStG and § 6 Abs. 1 Nr. 1a EStG). */
  contractDate: isoDate,
  /** Transfer of benefits and burdens (Nutzen-Lasten-Wechsel). */
  handoverDate: isoDate,
  price: positive,
  /** Override; default from config by federal state. */
  transferTaxRate: unitRate.optional(),
  notaryAndLandRegistryRate: unitRate,
  brokerRate: unitRate,
  /** Movable inventory (e. g. fitted kitchen), not subject to GrESt (§ 2 Abs. 1 Nr. 1 GrEStG). Part of price. */
  inventoryValue: nonNegMoney.default(0),
  immediateMeasures: z
    .array(
      z.object({
        label: z.string(),
        amount: nonNegMoney,
        /** Erhaltungsaufwand vs. Herstellungsaufwand – final classification incl. 15 % test happens in the engine. */
        kind: z.enum(['maintenance', 'improvement']),
      }),
    )
    .default([]),
});

// ---------- Operating costs ----------

export const operatingCostsSchema = z.object({
  /** Non-recoverable part of the Hausgeld excl. reserve and management, € per month. */
  nonRecoverableHousingFee: nonNegMoney,
  /** Contribution to the WEG maintenance reserve, € per month (Werbungskosten erst bei Verausgabung durch die WEG, BFH v. 14.01.2025, IX R 19/24). */
  maintenanceReserveContribution: nonNegMoney,
  /** WEG administration fee, € per month. */
  wegManagementFee: nonNegMoney,
  /** Rental management (SE-Verwaltung), € per month. */
  rentalManagementFee: nonNegMoney,
  /** Own maintenance budget for Sondereigentum/MFH, € per m² and year. */
  ownMaintenancePerSqmYear: nonNegMoney.default(0),
  costGrowthRate: rate,
});

// ---------- Financing ----------

const trancheBase = {
  id: z.string().min(1),
  label: z.string().optional(),
  principal: positive,
  interestRate: z.number().min(0).max(0.2),
  fixedRatePeriodYears: z.number().int().min(1).max(40),
  /** Sondertilgungsrecht, share of original principal per year. */
  specialRepaymentRightRate: unitRate.default(0),
  /** Bereitstellungszins per month on undisbursed amounts. */
  commitmentFeeRateMonthly: unitRate.default(0),
  commitmentFreeMonths: z.number().int().nonnegative().default(0),
  /** Disbursement schedule; default: full disbursement at handover. */
  disbursements: z.array(z.object({ date: isoDate, amount: positive })).optional(),
};

const annuityTranche = z.object({
  type: z.literal('annuity'),
  ...trancheBase,
  initialRepaymentRate: z.number().min(0).max(0.2),
});
const bulletTranche = z.object({
  type: z.literal('bullet'),
  ...trancheBase,
  termYears: z.number().int().min(1).max(40),
});
const kfwTranche = z.object({
  type: z.literal('kfw'),
  ...trancheBase,
  program: z.string().optional(),
  termYears: z.number().int().min(4).max(35),
  repaymentFreeYears: z.number().int().min(0).max(5),
  /** Tilgungszuschuss as share of principal, credited after proof of use. */
  repaymentGrantRate: unitRate.default(0),
  repaymentGrantAfterMonths: z.number().int().nonnegative().default(0),
});

export const trancheSchema = z.discriminatedUnion('type', [
  annuityTranche,
  bulletTranche,
  kfwTranche,
]);

export const followUpFinancingSchema = z.discriminatedUnion('mode', [
  z.object({ mode: z.literal('fixed'), interestRate: z.number().min(0).max(0.2) }),
  /** Market model rate (Phase 2) plus bank margin. */
  z.object({ mode: z.literal('model'), bankMargin: z.number().min(0).max(0.05) }),
]);

export const financingSchema = z.object({
  tranches: z.array(trancheSchema).min(1),
  followUp: followUpFinancingSchema,
  followUpFixedRatePeriodYears: z.number().int().min(1).max(30).default(10),
  /** Repayment rate for the follow-up loan; default: keep the previous instalment. */
  followUpRepaymentRate: z.number().min(0).max(0.2).optional(),
});

// ---------- Investor / tax ----------

export const investorSchema = z.object({
  otherTaxableIncome: z.object({
    /** zvE without the property in the first simulation year. */
    start: money,
    growthRate: rate,
    /** Jumps, e. g. career start: from `year` onward the base is reset to `value` (then grows again). */
    jumps: z.array(z.object({ year, value: money })).default([]),
  }),
  assessment: z.enum(['single', 'joint']),
  churchTax: z.object({ enabled: z.boolean(), rate: unitRate.optional() }),
  depreciation: z.object({
    method: z.enum(['linear', 'degressive_7_5a']),
    special7b: z.boolean().default(false),
    /** Shortened remaining useful life per expert report (§ 7 Abs. 4 Satz 2 EStG). */
    remainingUsefulLifeReportYears: z.number().int().positive().optional(),
  }),
});

// ---------- Exit ----------

export const exitSchema = z.object({
  holdingPeriod: z.union([z.number().int().min(1).max(40), z.literal('optimal')]),
  saleCostRate: unitRate,
  valuation: z.discriminatedUnion('mode', [
    /** Price = multiple × annual net cold rent. */
    z.object({ mode: z.literal('multiple'), multiple: positive }),
    z.object({
      mode: z.literal('growth'),
      annualAppreciation: rate,
      /** Market value of the property (excl. inventory) at purchase; default = purchase price − inventory. */
      initialMarketValue: positive.optional(),
    }),
  ]),
});

// ---------- Benchmark ----------

export const benchmarkSchema = z.object({
  expectedReturn: rate,
  volatility: unitRate,
  ter: unitRate,
  /** Override config (§ 20 Abs. 1 InvStG: 30 % for equity funds). */
  partialExemption: unitRate.optional(),
  /** Override config Basiszins (§ 18 Abs. 4 InvStG); used for years without official value. */
  baseRateAssumption: unitRate,
  /** Override config Sparer-Pauschbetrag. */
  saverAllowance: nonNegMoney.optional(),
});

// ---------- Simulation ----------

export const simulationSchema = z
  .object({
    horizonYears: z.number().int().min(1).max(40),
    /** Calendar year of simulation year 1. */
    startYear: year,
    paths: z.number().int().min(1).max(100_000),
    seed: z.number().int().nonnegative(),
    /** Correlation of the market shocks, order = MARKET_FACTORS (interestRate, inflation, marketRent, priceMultiple). */
    correlation: z.array(z.array(z.number().min(-1).max(1))),
    processes: z.object({
      interestRate: z.object({
        model: z.enum(['vasicek', 'ar1']),
        initial: z.number(),
        longRunMean: z.number(),
        meanReversion: z.number().min(0).max(1),
        volatility: z.number().nonnegative(),
        floor: z.number().default(0),
      }),
      inflation: z.object({
        initial: z.number(),
        longRunMean: z.number(),
        persistence: z.number().min(-1).max(1),
        volatility: z.number().nonnegative(),
      }),
      marketRent: z.object({
        realSpread: z.number(),
        persistence: z.number().min(-1).max(1),
        volatility: z.number().nonnegative(),
      }),
      priceMultiple: z.object({
        longRunMean: positive,
        meanReversion: z.number().min(0).max(1),
        volatility: z.number().nonnegative(),
        /** Change in multiple points per 1.0 (=100 pp) rate change, at the long-run multiple; −200 ≈ −8 % per +1 pp at M = 25. */
        rateSensitivity: z.number(),
      }),
      regimeSwitching: z
        .object({
          enabled: z.boolean(),
          pNormalToCrisis: unitRate,
          pCrisisToNormal: unitRate,
          crisisVolatilityMultiplier: z.number().positive(),
          crisisMultipleShock: rate,
        })
        .optional(),
    }),
    idiosyncratic: z
      .object({
        componentCostLogSd: z.number().nonnegative().default(0.2),
        /** Weibull shape for premature component failure. */
        componentFailureWeibullShape: z.number().positive().default(3),
        specialLevyProbability: unitRate.default(0.02),
        specialLevyPerSqm: nonNegMoney.default(50),
      })
      .default({
        componentCostLogSd: 0.2,
        componentFailureWeibullShape: 3,
        specialLevyProbability: 0.02,
        specialLevyPerSqm: 50,
      }),
  })
  .superRefine((s, ctx) => {
    const n = MARKET_FACTORS.length;
    const m = s.correlation;
    if (m.length !== n || m.some((row) => row.length !== n)) {
      ctx.addIssue({
        code: 'custom',
        path: ['correlation'],
        message: `Korrelationsmatrix muss ${n}×${n} sein`,
      });
      return;
    }
    for (let i = 0; i < n; i++) {
      if (m[i]![i] !== 1)
        ctx.addIssue({
          code: 'custom',
          path: ['correlation', i, i],
          message: 'Diagonale muss 1 sein',
        });
      for (let j = 0; j < i; j++) {
        if (m[i]![j] !== m[j]![i]) {
          ctx.addIssue({
            code: 'custom',
            path: ['correlation', i, j],
            message: 'Matrix nicht symmetrisch',
          });
        }
      }
    }
  });

// ---------- Scenario ----------

export const scenarioInputSchema = z
  .object({
    schemaVersion: z.literal(1),
    name: z.string().min(1),
    description: z.string().optional(),
    property: propertySchema,
    purchase: purchaseSchema,
    operatingCosts: operatingCostsSchema,
    financing: financingSchema,
    investor: investorSchema,
    exit: exitSchema,
    benchmark: benchmarkSchema,
    simulation: simulationSchema,
  })
  .superRefine((s, ctx) => {
    if (s.purchase.handoverDate < s.purchase.contractDate) {
      ctx.addIssue({
        code: 'custom',
        path: ['purchase', 'handoverDate'],
        message: 'Übergabe vor Kaufvertrag',
      });
    }
    if (
      typeof s.exit.holdingPeriod === 'number' &&
      s.exit.holdingPeriod > s.simulation.horizonYears
    ) {
      ctx.addIssue({
        code: 'custom',
        path: ['exit', 'holdingPeriod'],
        message: 'Haltedauer > Simulationshorizont',
      });
    }
    if (s.purchase.inventoryValue > s.purchase.price) {
      ctx.addIssue({
        code: 'custom',
        path: ['purchase', 'inventoryValue'],
        message: 'Inventar > Kaufpreis',
      });
    }
  });

export type ScenarioInput = z.output<typeof scenarioInputSchema>;
export type ScenarioInputRaw = z.input<typeof scenarioInputSchema>;
export type Tranche = z.output<typeof trancheSchema>;
export type Unit = z.output<typeof unitSchema>;
export type BuildingComponent = z.output<typeof buildingComponentSchema>;

export function parseScenario(raw: unknown): ScenarioInput {
  return scenarioInputSchema.parse(raw);
}
