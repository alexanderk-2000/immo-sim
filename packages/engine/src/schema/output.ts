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
  /** Running costs incl. the WEG reserve contribution (cash view). */
  operatingCosts: eur,
  /** Part of `operatingCosts`: WEG reserve contribution (not deductible when paid, BFH IX R 19/24). */
  maintenanceReserveContribution: eur.optional(),
  /** effectiveRent + operatingCosts. */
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
  /** CapEx paid directly by the investor this year (reserve-financed measures and t = 0 immediate measures excluded). */
  capexCashOut: eur.optional(),
  /** WEG special levies (idiosyncratic and from an insufficient reserve). */
  specialLevies: eur.optional(),
  /** Investor's notional share of the WEG maintenance reserve at year end (stock, positive). */
  wegReserveBalance: eur.optional(),

  // Tax
  depreciation: eur,
  /** Einkünfte aus Vermietung und Verpachtung (§ 21 EStG). */
  rentalIncomeTaxable: eur,
  /**
   * Cash view of the Differenzmethode: −(Steuer mit Immobilie − Steuer ohne), incl. Soli and church tax.
   * Positive = tax saving / refund, negative = additional tax. Operations only (sale in `saleTax`).
   */
  taxEffect: eur,
  /** Remaining loss carryforward (§ 10d EStG) at year end (stock, positive). */
  lossCarryforward: eur.optional(),
  /** Additional tax caused by the sale (§ 23 EStG), negative; only in the exit year, not part of cashFlowAfterTax. */
  saleTax: eur,
  /** Exit year only: sale price − sale costs − debt repaid − sale tax. */
  netSaleProceedsAfterTax: eur.optional(),

  // Cash flow (operations; the sale is reported in saleTax / netSaleProceedsAfterTax)
  /** NOI + interest + commitment fees + repayments + capexCashOut + specialLevies (all signed). */
  cashFlowBeforeTax: eur,
  /** cashFlowBeforeTax + taxEffect. */
  cashFlowAfterTax: eur,
  /** Σ cashFlowAfterTax up to this year (equity0 at t = 0 not included). */
  cumulativeLiquidity: eur,

  // Balance sheet
  outstandingDebt: z.number().finite().nonnegative(),
  marketValue: z.number().finite().nonnegative(),
  /** marketValue − outstandingDebt (equity in the property; cumulative liquidity is not included). */
  netWorth: eur,

  // Ratios (null if undefined, e. g. no debt service). DSCR = NOI / (interest + scheduled repayment); LTV = debt / value.
  dscr: z.number().finite().nullable(),
  ltv: z.number().finite().nonnegative().nullable(),
});

export type YearState = z.infer<typeof yearStateSchema>;
export const yearStatesSchema = z.array(yearStateSchema);
