import { pickByYear } from '../config/meta';
import { INCOME_TAX_TARIFFS, type IncomeTaxTariff } from '../config/tax/income-tax';
import { LOSS_CARRYFORWARD_PARAMS } from '../config/tax/loss-offset';
import { SOLI_PARAMS } from '../config/tax/surcharges';

export type Assessment = 'single' | 'joint';

/** Guards against binary floating-point results such as 1034.9999999 for an exact 1035. */
const EPS = 1e-7;

function floorEuro(x: number): number {
  return Math.floor(x + EPS);
}

function floorCent(x: number): number {
  return Math.floor(x * 100 + EPS) / 100;
}

/** § 32a Abs. 1 EStG, x already rounded down to full euros. */
function tariff(t: IncomeTaxTariff, x: number): number {
  if (x <= t.basicAllowance) return 0;
  if (x <= t.zone2Limit) {
    const y = (x - t.basicAllowance) / 10_000;
    return floorEuro((t.a1 * y + t.b1) * y);
  }
  if (x <= t.zone3Limit) {
    const z = (x - t.zone2Limit) / 10_000;
    return floorEuro((t.a2 * z + t.b2) * z + t.c2);
  }
  if (x <= t.zone4Limit) return floorEuro(0.42 * x - t.c3);
  return floorEuro(0.45 * x - t.c4);
}

/**
 * Tarifliche Einkommensteuer, § 32a EStG. Years after the last configured tariff use the latest one.
 * Joint assessment: Splittingverfahren § 32a Abs. 5 EStG = 2 × tariff(floor(zvE / 2)).
 */
export function incomeTax(zvE: number, calendarYear: number, assessment: Assessment): number {
  if (!Number.isFinite(zvE)) throw new RangeError(`incomeTax: zvE must be finite, got ${zvE}`);
  // § 32a Abs. 1 Satz 1: zvE is rounded down to full euros.
  const x = Math.floor(zvE);
  if (x <= 0) return 0;
  const t = pickByYear(INCOME_TAX_TARIFFS, calendarYear).entry;
  if (assessment === 'joint') return 2 * tariff(t, Math.floor(x / 2));
  return tariff(t, x);
}

/**
 * Solidaritätszuschlag, §§ 3, 4 SolZG, on the assessed income tax.
 * - No Soli while the income tax does not exceed the Freigrenze (§ 3 Abs. 3; doubled for joint assessment).
 * - Milderungszone (§ 4 Satz 2): at most 11.9 % of the income tax exceeding the Freigrenze.
 * - Fractions of a cent are dropped (§ 4 Satz 3).
 * Simplification: the statutory base is the income tax computed with Kinderfreibeträge (§ 3 Abs. 2);
 * children are not modelled, so the tariff income tax is used.
 */
export function solidaritySurcharge(
  incomeTaxAmount: number,
  calendarYear: number,
  assessment: Assessment,
): number {
  const p = pickByYear(SOLI_PARAMS, calendarYear).entry;
  const limit = p.exemptionLimitSingle * (assessment === 'joint' ? 2 : 1);
  if (incomeTaxAmount <= limit) return 0;
  const full = p.rate * incomeTaxAmount;
  const phaseIn = p.phaseInRate * (incomeTaxAmount - limit);
  return floorCent(Math.min(full, phaseIn));
}

/**
 * Income tax + Soli + church tax. Church tax = churchRate × income tax, cents dropped.
 * Not modelled (see CHURCH_TAX_RATES note): Kappung, Sonderausgabenabzug of church tax
 * (§ 10 Abs. 1 Nr. 4 EStG) and the § 51a EStG base with Kinderfreibeträge.
 */
export function totalTax(p: {
  zvE: number;
  calendarYear: number;
  assessment: Assessment;
  churchRate: number | null;
}): { incomeTax: number; soli: number; churchTax: number; total: number } {
  const est = incomeTax(p.zvE, p.calendarYear, p.assessment);
  const soli = solidaritySurcharge(est, p.calendarYear, p.assessment);
  const churchTax = p.churchRate === null ? 0 : floorCent(p.churchRate * est);
  return { incomeTax: est, soli, churchTax, total: est + soli + churchTax };
}

/** Maximum carryforward deductible in a year with a positive amount of income, § 10d Abs. 2 Satz 1 EStG. */
function maxCarryforwardDeduction(
  income: number,
  calendarYear: number,
  assessment: Assessment,
): number {
  const p = pickByYear(LOSS_CARRYFORWARD_PARAMS, calendarYear).entry;
  const limit = p.unrestrictedLimitSingle * (assessment === 'joint' ? 2 : 1);
  return Math.min(income, limit) + p.rateAboveLimit * Math.max(0, income - limit);
}

export interface PropertyTaxEffectYear {
  calendarYear: number;
  taxWith: number;
  taxWithout: number;
  /** taxWith − taxWithout; negative = tax saving from the property. */
  effect: number;
  /** Remaining loss carryforward at the end of the year (§ 10d Abs. 4 EStG). */
  lossCarryforward: number;
}

/**
 * Differenzmethode: tax with the property minus tax without it, year by year (years in chronological order).
 * - Verlustausgleich: a negative property income offsets the other income of the same year.
 * - A remaining negative total is carried forward (§ 10d Abs. 2 EStG) and deducted in later years,
 *   unrestricted up to 1 Mio. € (2 Mio. € joint), above that only at the configured rate (Mindestbesteuerung).
 * - Verlustrücktrag (§ 10d Abs. 1) is not modelled; losses are only carried forward.
 * - Simplification: § 10d applies to the Gesamtbetrag der Einkünfte; here it is applied to zvE
 *   (baseZvE + propertyIncome), i.e. Sonderausgaben/außergewöhnliche Belastungen are assumed to be in baseZvE.
 * The scenario without the property never has a carryforward (baseZvE must be ≥ 0).
 */
export function propertyTaxEffects(
  years: { calendarYear: number; baseZvE: number; propertyIncome: number }[],
  p: { assessment: Assessment; churchRate: number | null },
): PropertyTaxEffectYear[] {
  let carryforward = 0;
  return years.map(({ calendarYear, baseZvE, propertyIncome }) => {
    if (!(baseZvE >= 0) || !Number.isFinite(baseZvE)) {
      throw new RangeError(
        `propertyTaxEffects: baseZvE must be finite and ≥ 0, got ${baseZvE} (${calendarYear})`,
      );
    }
    if (!Number.isFinite(propertyIncome)) {
      throw new RangeError(`propertyTaxEffects: propertyIncome must be finite (${calendarYear})`);
    }
    const combined = baseZvE + propertyIncome;
    let zvEWith: number;
    if (combined < 0) {
      zvEWith = 0;
      carryforward += -combined;
    } else {
      const deduction = Math.min(
        carryforward,
        maxCarryforwardDeduction(combined, calendarYear, p.assessment),
      );
      carryforward -= deduction;
      zvEWith = combined - deduction;
    }
    const common = { calendarYear, assessment: p.assessment, churchRate: p.churchRate };
    const taxWith = totalTax({ ...common, zvE: zvEWith }).total;
    const taxWithout = totalTax({ ...common, zvE: baseZvE }).total;
    return {
      calendarYear,
      taxWith,
      taxWithout,
      effect: taxWith - taxWithout,
      lossCarryforward: carryforward,
    };
  });
}
