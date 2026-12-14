import { z } from 'zod';

const eur = z.number().finite();

/**
 * State of one simulation year (one path). Sign convention: income positive, expenses negative
 * in cash-flow fields; stock values (debt, market value) positive.
 */
export const yearStateSchema = z.object({
  /** 1-based simulation year. */
  year: z.number().int().positive(),
  calendarYear: z.number().int(),

  // Rent
  grossPotentialRent: eur,
  vacancyLoss: eur,
  rentLoss: eur,
  effectiveRent: eur,

  // Operations
  operatingCosts: eur,
  netOperatingIncome: eur,

  // Debt service
  interest: eur,
  scheduledRepayment: eur,
  specialRepayment: eur,
  commitmentFees: eur,
  repaymentGrant: eur,

  // CapEx by tax treatment
  capexImmediatelyDeductible: eur,
  capexCapitalized: eur,
  capexDistributed: eur,
  /** Deductible share of distributed CapEx (§ 82b EStDV) recognised this year. */
  capexDistributedDeduction: eur,

  // Tax
  depreciation: eur,
  /** Einkünfte aus Vermietung und Verpachtung (§ 21 EStG). */
  rentalIncomeTaxable: eur,
  /** Steuer(mit Immobilie) − Steuer(ohne); negative = refund effect. Includes Soli and church tax. */
  taxEffect: eur,
  saleTax: eur,

  // Cash flow
  cashFlowBeforeTax: eur,
  cashFlowAfterTax: eur,
  cumulativeLiquidity: eur,

  // Balance sheet
  outstandingDebt: z.number().finite().nonnegative(),
  marketValue: z.number().finite().nonnegative(),
  netWorth: eur,

  // Ratios (null if undefined, e. g. no debt service)
  dscr: z.number().finite().nullable(),
  ltv: z.number().finite().nonnegative().nullable(),
});

export type YearState = z.infer<typeof yearStateSchema>;
export const yearStatesSchema = z.array(yearStateSchema);
