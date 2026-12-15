import { DEGRESSIVE_SWITCH, INVENTORY_DEPRECIATION } from '../config/defaults/tax-simplifications';
import {
  DEGRESSIVE_AFA_5A,
  LINEAR_AFA_RULES,
  SPECIAL_AFA_7B,
  type LinearAfaRule,
} from '../config/tax/depreciation';
import type { ScenarioInput } from '../schema/input';
import type { AcquisitionCosts } from './acquisition';

export interface DepreciationYear {
  calendarYear: number;
  building: number;
  inventory: number;
  special7b: number;
  total: number;
  buildingBookValue: number;
}

export interface EligibilityResult {
  eligible: boolean;
  reasons: string[];
}

export interface DepreciationEligibility {
  linearRule: LinearAfaRule;
  /** Rate actually used for linear AfA (statutory or 1 / report years). */
  linearRate: number;
  usefulLifeYears: number;
  shortenedUsefulLife: boolean;
  degressive: EligibilityResult;
  special7b: EligibilityResult & { basis: number; costPerSqm: number };
  /** Method used by depreciationSchedule (falls back to linear if degressive is not eligible). */
  effectiveMethod: 'linear' | 'degressive_7_5a';
  warnings: string[];
}

const EPS = 1e-9;

function parseIsoDate(iso: string): { year: number; month: number } {
  return { year: Number(iso.slice(0, 4)), month: Number(iso.slice(5, 7)) };
}

function linearRuleFor(completionYear: number): LinearAfaRule {
  const rule = LINEAR_AFA_RULES.find(
    (r) =>
      (r.completedFrom === null || completionYear >= r.completedFrom) &&
      (r.completedTo === null || completionYear <= r.completedTo),
  );
  /* v8 ignore next */
  if (!rule) throw new Error(`No linear AfA rule for completion year ${completionYear}`);
  return rule;
}

export function depreciationEligibility(
  input: ScenarioInput,
  acq: AcquisitionCosts,
): DepreciationEligibility {
  const { property, purchase, investor } = input;
  const dep = investor.depreciation;
  const warnings: string[] = [];
  const handoverYear = parseIsoDate(purchase.handoverDate).year;

  const linearRule = linearRuleFor(property.completionYear);
  let linearRate = linearRule.rate;
  let usefulLifeYears = linearRule.usefulLifeYears;
  let shortenedUsefulLife = false;
  const report = dep.remainingUsefulLifeReportYears;
  if (report !== undefined) {
    // § 7 Abs. 4 Satz 2 EStG: only a shorter actual useful life replaces the statutory rate.
    if (report < linearRule.usefulLifeYears) {
      linearRate = 1 / report;
      usefulLifeYears = report;
      shortenedUsefulLife = true;
    } else {
      warnings.push(
        `Gutachten-Restnutzungsdauer (${report} J.) nicht kürzer als gesetzliche (${linearRule.usefulLifeYears} J.) – ignoriert.`,
      );
    }
  }

  // § 7 Abs. 5a EStG, acquisition case: obligatory contract within the window and acquisition by the end of the
  // completion year. Self-construction (Baubeginn) is not modelled.
  const deg = DEGRESSIVE_AFA_5A.value;
  const degReasons: string[] = [];
  if (
    purchase.contractDate < deg.constructionStartFrom ||
    purchase.contractDate > deg.constructionStartTo
  ) {
    degReasons.push(
      `Kaufvertrag ${purchase.contractDate} außerhalb ${deg.constructionStartFrom} – ${deg.constructionStartTo}`,
    );
  }
  if (handoverYear > property.completionYear) {
    degReasons.push('Anschaffung nicht bis Ende des Fertigstellungsjahres');
  }
  const degressive = { eligible: degReasons.length === 0, reasons: degReasons };

  // § 7b EStG. The building application date is not part of the input; constructionYear is used as proxy.
  const s7b = SPECIAL_AFA_7B.value;
  const s7bReasons: string[] = [];
  const applicationFromYear = Number(s7b.buildingApplicationFrom.slice(0, 4));
  const applicationToYear = Number(s7b.buildingApplicationTo.slice(0, 4));
  if (
    property.constructionYear < applicationFromYear ||
    property.constructionYear > applicationToYear
  ) {
    s7bReasons.push(
      `Baujahr ${property.constructionYear} (Näherung für Bauantrag) außerhalb ${applicationFromYear}–${applicationToYear}`,
    );
  }
  if (handoverYear > property.completionYear) {
    s7bReasons.push(
      'Anschaffung nicht bis Ende des Fertigstellungsjahres (§ 7b Abs. 1 Satz 1 EStG)',
    );
  }
  const costPerSqm = acq.buildingBasis / property.livingArea;
  if (costPerSqm > s7b.maxCostPerSqm) {
    s7bReasons.push(
      `Anschaffungskosten ${costPerSqm.toFixed(0)} €/m² > Baukostenobergrenze ${s7b.maxCostPerSqm} €/m²`,
    );
  }
  const special7b = {
    eligible: s7bReasons.length === 0,
    reasons: s7bReasons,
    basis: Math.min(acq.buildingBasis, s7b.maxBasisPerSqm * property.livingArea),
    costPerSqm,
  };
  if (dep.special7b && special7b.eligible) {
    warnings.push(
      '§ 7b: Effizienzhaus 40 / QNG-Siegel und 10-jährige Vermietung werden als erfüllt angenommen.',
    );
  }
  if (dep.special7b && !special7b.eligible) {
    warnings.push(`§ 7b nicht anwendbar: ${s7bReasons.join('; ')}`);
  }

  let effectiveMethod: DepreciationEligibility['effectiveMethod'] = 'linear';
  if (dep.method === 'degressive_7_5a') {
    if (degressive.eligible) effectiveMethod = 'degressive_7_5a';
    else
      warnings.push(`Degressive AfA nicht anwendbar, linear verwendet: ${degReasons.join('; ')}`);
  }

  return {
    linearRule,
    linearRate,
    usefulLifeYears,
    shortenedUsefulLife,
    degressive,
    special7b,
    effectiveMethod,
    warnings,
  };
}

/**
 * Building, § 7b and inventory depreciation per calendar year `startYear … startYear + years − 1`.
 *
 * Simplifications: additions (nachträgliche / anschaffungsnahe HK) increase the basis from the beginning of their
 * year (R 7.4 Abs. 9 Satz 3 EStR) and are depreciated with the same rate until the book value is used up.
 */
export function depreciationSchedule(
  input: ScenarioInput,
  acq: AcquisitionCosts,
  additions: { calendarYear: number; amount: number }[],
  years: number,
): DepreciationYear[] {
  const elig = depreciationEligibility(input, acq);
  const startYear = input.simulation.startYear;
  const endYear = startYear + years - 1;
  const handover = parseIsoDate(input.purchase.handoverDate);
  // § 7 Abs. 1 Satz 4 EStG: in the year of acquisition reduced by 1/12 for each full month before the month of
  // acquisition.
  const firstYearFraction = (13 - handover.month) / 12;
  const use7b = input.investor.depreciation.special7b && elig.special7b.eligible;
  const s7b = SPECIAL_AFA_7B.value;
  const degressiveRate = DEGRESSIVE_AFA_5A.value.rate;
  const switchAllowed =
    DEGRESSIVE_AFA_5A.value.switchToLinearAllowed &&
    DEGRESSIVE_SWITCH.value.criterion === 'remainingUsefulLife';

  const additionsByYear = new Map<number, number>();
  for (const a of additions) {
    if (a.amount <= 0) continue;
    const y = Math.max(a.calendarYear, handover.year);
    additionsByYear.set(y, (additionsByYear.get(y) ?? 0) + a.amount);
  }

  let linearBasis = acq.buildingBasis;
  let bookValue = acq.buildingBasis;
  let inventoryBook = acq.inventoryBasis;
  const inventoryAnnual = acq.inventoryBasis / INVENTORY_DEPRECIATION.value.usefulLifeYears;
  let mode: 'linear' | 'degressive' | 'remainingLife' =
    elig.effectiveMethod === 'degressive_7_5a' ? 'degressive' : 'linear';

  const rows: DepreciationYear[] = [];
  for (let y = Math.min(handover.year, startYear); y <= endYear; y++) {
    let building = 0;
    let special = 0;
    let inventory = 0;
    if (y >= handover.year) {
      const added = additionsByYear.get(y) ?? 0;
      linearBasis += added;
      bookValue += added;
      const fraction = y === handover.year ? firstYearFraction : 1;
      // Elapsed useful life at the beginning of year y.
      const elapsed = y === handover.year ? 0 : y - handover.year - 1 + firstYearFraction;
      const remainingLife = elig.usefulLifeYears - elapsed;
      const yearOf7b = y - handover.year;
      const in7bPeriod = use7b && yearOf7b < s7b.years;

      // § 7 Abs. 5a Satz 7 f. EStG: switch to AfA in gleichen Jahresbeträgen is allowed; afterwards the AfA is
      // "Restwert" × "nach Absatz 4 unter Berücksichtigung der Restnutzungsdauer maßgebender Prozentsatz",
      // i. e. Restwert / Restnutzungsdauer. Modelled as switch in the first year in which that yields more.
      if (
        mode === 'degressive' &&
        switchAllowed &&
        remainingLife > 0 &&
        1 / remainingLife > degressiveRate
      ) {
        mode = 'remainingLife';
      }
      if (mode === 'degressive') {
        building = bookValue * degressiveRate * fraction;
      } else if (mode === 'remainingLife') {
        building = remainingLife <= 1 ? bookValue : bookValue / remainingLife;
      } else {
        building = linearBasis * elig.linearRate * fraction;
      }
      building = Math.min(building, bookValue);
      bookValue -= building;

      if (in7bPeriod) {
        // § 7b Abs. 1 EStG: full 5 % also in the year of acquisition (no pro rata temporis).
        special = Math.min(elig.special7b.basis * s7b.rate, bookValue);
        bookValue -= special;
        // § 7a Abs. 9 EStG: after the special period linear AfA is based on the remaining value and the remaining
        // useful life.
        if (yearOf7b === s7b.years - 1 && mode === 'linear') mode = 'remainingLife';
      }
      if (bookValue < EPS) bookValue = 0;

      inventory = Math.min(inventoryAnnual * fraction, inventoryBook);
      inventoryBook -= inventory;
    }
    if (y >= startYear) {
      rows.push({
        calendarYear: y,
        building,
        inventory,
        special7b: special,
        total: building + special + inventory,
        buildingBookValue: y >= handover.year ? bookValue : 0,
      });
    }
  }
  return rows;
}
