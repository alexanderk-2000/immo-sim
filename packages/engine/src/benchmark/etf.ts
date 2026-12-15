import { CAPITAL_INCOME_TAX } from '../config/tax/capital-income';
import { CAPITAL_INCOME_SURCHARGES } from '../config/tax/capital-income-surcharges';

export interface EtfYear {
  calendarYear: number;
  contribution: number;
  withdrawal: number;
  /** Value at year end after return and TER, before taxes and flows. */
  valueBeforeTax: number;
  vorabpauschale: number;
  /** Tax on the Vorabpauschale plus tax on realised gains of the withdrawal. */
  taxPaid: number;
  /** Average-cost basis at year end (after flows and tax sales). */
  costBasis: number;
  /** Fund value at year end after taxes and flows. */
  closingValue: number;
}

export interface EtfParams {
  startYear: number;
  initialInvestment: number;
  flows: number[];
  returns: number[];
  ter: number;
  partialExemption: number;
  saverAllowance: number;
  baseRate: (calendarYear: number) => number;
  churchRate: number | null;
}

/**
 * Effective tax rate on capital income incl. Soli and church tax.
 * § 32d Abs. 1 EStG: church tax is deductible from its own base, hence
 * Abgeltungsteuer = 25 % / (1 + 0.25 × k); Soli = 5.5 % of it; church tax = k × it.
 */
export function capitalIncomeTaxRate(churchRate: number | null): number {
  const k = churchRate ?? 0;
  const incomeTax =
    CAPITAL_INCOME_TAX.value.flatTaxRate /
    (1 + CAPITAL_INCOME_SURCHARGES.value.churchTaxDeductionFactor * k);
  return incomeTax * (1 + CAPITAL_INCOME_SURCHARGES.value.soliRate + k);
}

interface Holding {
  value: number;
  costBasis: number;
  /** Vorabpauschalen already taxed on the units held (reduce the gain on sale, § 19 Abs. 1 InvStG). */
  taxedVp: number;
}

/** Sells units worth `amount` (capped at the value) pro rata; basis and taxed VP shrink proportionally. */
function sellUnits(h: Holding, amount: number): void {
  if (h.value <= 0) return;
  const keep = 1 - Math.min(1, amount / h.value);
  h.value *= keep;
  h.costBasis *= keep;
  h.taxedVp *= keep;
}

/**
 * ETF benchmark (accumulating equity fund, German fund taxation InvStG 2018).
 *
 * Choices: (1) Taxes are paid by selling fund units at year end (fund stays self-financed); the gain
 * realised on those tax-financing units is not taxed again (second-order simplification).
 * (2) The Vorabpauschale (§ 18 InvStG) is taxed at the end of its own year, not on the first
 * working day of the next year (§ 18 Abs. 3). Base return = value at start of year × base rate × 0.7,
 * capped at the actual increase of the year, floored at 0. End-of-year deposits earn no VP in their first
 * year (§ 18 Abs. 2 pro rata temporis). (3) The saver allowance is used first in each year, shared by
 * VP and withdrawal gains; it does not carry over. (4) Withdrawal losses are not carried forward.
 * (5) Withdrawals are capped at the fund value; the tax on realised gains is paid on top by selling further units.
 */
export function simulateEtf(p: EtfParams): {
  years: EtfYear[];
  liquidationValueAfterTax: number[];
} {
  const rate = capitalIncomeTaxRate(p.churchRate);
  const factor = CAPITAL_INCOME_TAX.value.baseYieldFactor;
  const h: Holding = { value: p.initialInvestment, costBasis: p.initialInvestment, taxedVp: 0 };
  const years: EtfYear[] = [];
  const liquidationValueAfterTax: number[] = [];

  p.returns.forEach((ret, i) => {
    const calendarYear = p.startYear + i;
    const startValue = h.value;
    const endValue = startValue * Math.max(0, (1 + ret) * (1 - p.ter));
    h.value = endValue;
    let allowance = p.saverAllowance;
    const taxOn = (taxableBeforeExemption: number): number => {
      const taxable = Math.max(0, taxableBeforeExemption) * (1 - p.partialExemption);
      const used = Math.min(allowance, taxable);
      allowance -= used;
      return (taxable - used) * rate;
    };

    const vp = Math.max(
      0,
      Math.min(startValue * p.baseRate(calendarYear) * factor, endValue - startValue),
    );
    h.taxedVp += vp;
    let taxPaid = taxOn(vp);
    sellUnits(h, taxPaid);

    const flow = p.flows[i] ?? 0;
    const contribution = Math.max(0, flow);
    let withdrawal = 0;
    if (contribution > 0) {
      h.value += contribution;
      h.costBasis += contribution;
    } else if (flow < 0 && h.value > 0) {
      withdrawal = Math.min(-flow, h.value);
      const sold = withdrawal / h.value;
      const gain = withdrawal - sold * (h.costBasis + h.taxedVp);
      const withdrawalTax = taxOn(gain);
      taxPaid += withdrawalTax;
      sellUnits(h, withdrawal);
      sellUnits(h, withdrawalTax);
    }

    years.push({
      calendarYear,
      contribution,
      withdrawal,
      valueBeforeTax: endValue,
      vorabpauschale: vp,
      taxPaid,
      costBasis: h.costBasis,
      closingValue: h.value,
    });

    const liquidationTax =
      Math.max(
        0,
        Math.max(0, h.value - h.costBasis - h.taxedVp) * (1 - p.partialExemption) - allowance,
      ) * rate;
    liquidationValueAfterTax.push(h.value - liquidationTax);
  });

  return { years, liquidationValueAfterTax };
}
