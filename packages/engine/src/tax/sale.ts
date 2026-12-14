import { PRIVATE_SALE_RULES } from '../config/tax/private-sale';

interface CivilDate {
  year: number;
  month: number; // 1–12
  day: number;
}

function parseIsoDate(iso: string): CivilDate {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (!m) throw new RangeError(`Invalid ISO date: ${iso}`);
  const d = { year: Number(m[1]), month: Number(m[2]), day: Number(m[3]) };
  const check = new Date(Date.UTC(d.year, d.month - 1, d.day));
  if (
    check.getUTCFullYear() !== d.year ||
    check.getUTCMonth() !== d.month - 1 ||
    check.getUTCDate() !== d.day
  ) {
    throw new RangeError(`Invalid calendar date: ${iso}`);
  }
  return d;
}

function dayNumber(d: CivilDate): number {
  return Date.UTC(d.year, d.month - 1, d.day) / 86_400_000;
}

function daysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

/**
 * Last day of the § 23 period. The purchase day is not counted (§ 187 Abs. 1 BGB); the period ends at the end
 * of the day in the final year that corresponds by date to the purchase day (§ 188 Abs. 2 BGB). If that day does
 * not exist (purchase on 29 Feb.), the period ends on the last day of the month (§ 188 Abs. 3 BGB).
 */
function speculationPeriodEnd(purchase: CivilDate, years: number): CivilDate {
  const year = purchase.year + years;
  return {
    year,
    month: purchase.month,
    day: Math.min(purchase.day, daysInMonth(year, purchase.month)),
  };
}

export interface PrivateSaleResult {
  /** Calendar days between purchase contract and sale contract. */
  daysHeld: number;
  withinSpeculationPeriod: boolean;
  gain: number;
  /**
   * Gain subject to tax under § 23 EStG. Negative = loss within the period, which may only be offset against
   * § 23 gains (§ 23 Abs. 3 Satz 7–8 EStG); the caller decides whether it can be used.
   */
  taxableGain: number;
}

/**
 * Privates Veräußerungsgeschäft, § 23 Abs. 1 Satz 1 Nr. 1 EStG (dates of the obligatory contracts).
 * gain = Veräußerungspreis − Werbungskosten − (Anschaffungskosten + nachträgliche HK − AfA), § 23 Abs. 3 Satz 1, 4.
 * Freigrenze § 23 Abs. 3 Satz 5: tax-free if the total gain of the calendar year is less than 1.000 €.
 * The Freigrenze is applied to this sale only (no other § 23 transactions modelled). The own-use exemption
 * (§ 23 Abs. 1 Satz 1 Nr. 1 Satz 3) is not applied here: the simulator models rented property only.
 */
export function privateSaleGain(p: {
  purchaseContractDate: string;
  saleContractDate: string;
  salePrice: number;
  saleCosts: number;
  acquisitionCostsRealEstate: number;
  depreciationTaken: number;
  capitalizedImprovements: number;
}): PrivateSaleResult {
  const rules = PRIVATE_SALE_RULES.value;
  const purchase = parseIsoDate(p.purchaseContractDate);
  const sale = parseIsoDate(p.saleContractDate);
  const daysHeld = dayNumber(sale) - dayNumber(purchase);
  if (daysHeld < 0) {
    throw new RangeError(
      `privateSaleGain: sale ${p.saleContractDate} before purchase ${p.purchaseContractDate}`,
    );
  }
  // "nicht mehr als zehn Jahre": a sale on the last day of the period is still taxable.
  const withinSpeculationPeriod =
    dayNumber(sale) <= dayNumber(speculationPeriodEnd(purchase, rules.speculationPeriodYears));

  const depreciation = rules.depreciationReducesBasis ? p.depreciationTaken : 0;
  const basis = p.acquisitionCostsRealEstate + p.capitalizedImprovements - depreciation;
  const gain = p.salePrice - p.saleCosts - basis;

  let taxableGain = 0;
  if (withinSpeculationPeriod) taxableGain = gain >= 0 && gain < rules.exemptionLimit ? 0 : gain;
  return { daysHeld, withinSpeculationPeriod, gain, taxableGain };
}
