import type { ScenarioInput } from '../schema/input';
import { computeAcquisitionCosts } from '../tax/acquisition';

/**
 * How the financing follows a changed purchase price:
 * - 'keepLtv' (default): every tranche (and its disbursement schedule) is scaled by newPrice / oldPrice, so the
 *   loan-to-price ratio stays constant.
 * - 'keepEquity': the cash at t = 0 (acquisition costs + immediate measures − loans) stays constant; the tranches
 *   are scaled proportionally to absorb the change in acquisition costs (at least 1 € per tranche).
 * - 'keepLoan': the tranches stay unchanged; the equity absorbs the change.
 */
export type FinancingMode = 'keepLtv' | 'keepEquity' | 'keepLoan';

export interface WithPriceOptions {
  financing?: FinancingMode;
}

/** Smallest principal kept per tranche in 'keepEquity' mode (the schema requires positive principals). */
const MIN_PRINCIPAL = 1;

function totalPrincipal(input: ScenarioInput): number {
  return input.financing.tranches.reduce((s, t) => s + t.principal, 0);
}

function scaleTranches(
  tranches: ScenarioInput['financing']['tranches'],
  factor: number,
): ScenarioInput['financing']['tranches'] {
  return tranches.map((t) => ({
    ...t,
    principal: Math.max(MIN_PRINCIPAL, t.principal * factor),
    ...(t.disbursements
      ? { disbursements: t.disbursements.map((d) => ({ ...d, amount: d.amount * factor })) }
      : {}),
  }));
}

/**
 * The scenario with purchase price `price`. Scaling rules:
 * - Incidental costs (transfer tax, notary, broker) are rates and therefore scale automatically.
 * - Movable inventory stays absolute (capped at the price).
 * - Land: in 'share' mode the land share is kept, i. e. the land value scales with the price; in
 *   'standardLandValue' mode the land value (Bodenrichtwert × area × share) stays absolute, so the building share
 *   (and the AfA basis) absorbs the whole price change.
 * - Immediate measures, rents, operating costs and the valuation ('multiple' mode) are unchanged. In 'growth'
 *   valuation mode the market value starts from the new price.
 * - Financing per `opts.financing` (default 'keepLtv').
 * Pure: the input is not modified.
 */
export function withPrice(
  input: ScenarioInput,
  price: number,
  opts: WithPriceOptions = {},
): ScenarioInput {
  if (!(price > 0) || !Number.isFinite(price)) throw new RangeError('price must be positive');
  const mode = opts.financing ?? 'keepLtv';
  const oldPrice = input.purchase.price;
  const purchase = {
    ...input.purchase,
    price,
    inventoryValue: Math.min(input.purchase.inventoryValue, price),
  };
  const next: ScenarioInput = { ...input, purchase };
  // The property's market value does not depend on what the buyer pays: anchor the growth path at the
  // offer's value, so a lower price shows up as a gain at exit (not only as a higher rent yield).
  const val = input.exit.valuation;
  if (val.mode === 'growth' && val.initialMarketValue === undefined) {
    next.exit = {
      ...input.exit,
      valuation: { ...val, initialMarketValue: oldPrice - input.purchase.inventoryValue },
    };
  }

  let factor = 1;
  if (mode === 'keepLtv') {
    factor = price / oldPrice;
  } else if (mode === 'keepEquity') {
    const oldLoan = totalPrincipal(input);
    const delta = computeAcquisitionCosts(next).total - computeAcquisitionCosts(input).total;
    factor = Math.max(0, oldLoan + delta) / oldLoan;
  }
  if (factor !== 1) {
    next.financing = {
      ...input.financing,
      tranches: scaleTranches(input.financing.tranches, factor),
    };
  }
  return next;
}

/** Annual net cold rent at purchase (Σ current monthly cold rents × 12). */
export function annualNetColdRent(input: ScenarioInput): number {
  return 12 * input.property.units.reduce((s, u) => s + u.lease.currentMonthlyColdRent, 0);
}

/** Equity at t = 0 as in the path engine: acquisition costs + immediate measures − loans. */
export function initialEquity(input: ScenarioInput): number {
  const immediate = input.purchase.immediateMeasures.reduce((s, m) => s + Math.max(0, m.amount), 0);
  return computeAcquisitionCosts(input).total + immediate - totalPrincipal(input);
}
