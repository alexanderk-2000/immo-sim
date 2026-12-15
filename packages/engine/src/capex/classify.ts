import { CAPEX_TIMING, WEG_RESERVE_TREATMENT } from '../config/defaults/tax-simplifications';
import { MAINTENANCE_TAX_RULES } from '../config/tax/depreciation';
import { VAT_RATE } from '../config/tax/vat';
import type { CapexEvent } from './components';

export interface CapexTaxYear {
  calendarYear: number;
  /** Maintenance deducted in full in this year. */
  immediatelyDeductible: number;
  /** Added to the building basis (improvements, anschaffungsnahe HK). */
  capitalized: number;
  /** Maintenance incurred in this year whose deduction is spread (§ 82b EStDV). */
  distributed: number;
  /** Deduction in this year from distributed maintenance of this and earlier years. */
  distributedDeduction: number;
  /** Investor cash outflow (0 for measures paid from the WEG reserve). */
  cashOut: number;
}

export interface ClassifyCapexOptions {
  startYear: number;
  years: number;
  handoverDate: string;
  /** Gebäude-Anschaffungskosten (incl. incidental costs) for the 15 % test. */
  buildingAcquisitionCost: number;
  distributeLargeMaintenanceYears?: 1 | 2 | 3 | 4 | 5;
  vatRate?: number;
}

export interface AcquisitionRelatedTest {
  /** Last day of the 3-year window (inclusive). */
  windowEnd: string;
  netTotal: number;
  threshold: number;
  exceeded: boolean;
}

function addYearsIso(iso: string, years: number): string {
  return `${String(Number(iso.slice(0, 4)) + years).padStart(4, '0')}${iso.slice(4)}`;
}

function eventDate(e: CapexEvent, handoverDate: string): string {
  if (e.date) return e.date;
  const assumed = `${e.calendarYear}-${CAPEX_TIMING.value.undatedEventMonthDay}`;
  return assumed > handoverDate ? assumed : handoverDate;
}

function countsTowardTest(
  e: CapexEvent,
  handoverDate: string,
  windowEndExclusive: string,
): boolean {
  if (e.kind !== 'maintenance' || e.routine) return false;
  if (e.paidFromWegReserve && !WEG_RESERVE_TREATMENT.value.countsTowardAcquisitionRelatedTest)
    return false;
  const d = eventDate(e, handoverDate);
  return d >= handoverDate && d < windowEndExclusive;
}

/**
 * § 6 Abs. 1 Nr. 1a EStG: Instandsetzungs- und Modernisierungsaufwand within 3 years after acquisition whose net
 * amount (without VAT) exceeds 15 % of the building acquisition cost is anschaffungsnahe Herstellungskosten.
 * Routine annual maintenance is excluded (Satz 2). The window ends the day before the 3rd anniversary of the
 * handover; "exceeds" means strictly greater.
 */
export function acquisitionRelatedTest(
  events: CapexEvent[],
  opts: Pick<ClassifyCapexOptions, 'handoverDate' | 'buildingAcquisitionCost' | 'vatRate'>,
): AcquisitionRelatedTest {
  const rules = MAINTENANCE_TAX_RULES.value;
  const vat = opts.vatRate ?? VAT_RATE.value.standard;
  const windowEndExclusive = addYearsIso(opts.handoverDate, rules.acquisitionRelatedWindowYears);
  const netTotal = events
    .filter((e) => countsTowardTest(e, opts.handoverDate, windowEndExclusive))
    .reduce((s, e) => s + e.amount / (1 + vat), 0);
  const threshold = rules.acquisitionRelatedThreshold * opts.buildingAcquisitionCost;
  const tolerance = 1e-9 * Math.max(1, threshold);
  const endDate = new Date(`${windowEndExclusive}T00:00:00Z`);
  endDate.setUTCDate(endDate.getUTCDate() - 1);
  return {
    windowEnd: endDate.toISOString().slice(0, 10),
    netTotal,
    threshold,
    exceeded: netTotal - threshold > tolerance,
  };
}

/**
 * Tax classification of capex per simulation year. Classification uses all events (incl. later ones), so the
 * retroactive reclassification of § 6 Abs. 1 Nr. 1a EStG is reflected in the earlier years. Distributed amounts
 * not yet deducted at the end of the horizon (or on sale, § 82b Abs. 2 EStDV) are out of scope.
 */
export function classifyCapex(events: CapexEvent[], opts: ClassifyCapexOptions): CapexTaxYear[] {
  const { startYear, years, handoverDate } = opts;
  const rules = MAINTENANCE_TAX_RULES.value;
  const distributionYears = opts.distributeLargeMaintenanceYears ?? 1;
  if (distributionYears < 1 || distributionYears > rules.distributionMaxYears) {
    throw new RangeError(`distributeLargeMaintenanceYears must be 1–${rules.distributionMaxYears}`);
  }
  const test = acquisitionRelatedTest(events, opts);
  const windowEndExclusive = addYearsIso(handoverDate, rules.acquisitionRelatedWindowYears);

  const rows: CapexTaxYear[] = Array.from({ length: years }, (_, i) => ({
    calendarYear: startYear + i,
    immediatelyDeductible: 0,
    capitalized: 0,
    distributed: 0,
    distributedDeduction: 0,
    cashOut: 0,
  }));

  for (const e of events) {
    const i = e.calendarYear - startYear;
    const row = rows[i];
    if (!row) continue;
    // WEG reserve: cash already flowed with the monthly contributions; deductible when spent (BFH IX R 19/24).
    if (!e.paidFromWegReserve) row.cashOut += e.amount;

    const acquisitionRelated =
      test.exceeded && countsTowardTest(e, handoverDate, windowEndExclusive);
    if (e.kind === 'improvement' || acquisitionRelated) {
      row.capitalized += e.amount;
    } else if (e.routine || distributionYears === 1) {
      row.immediatelyDeductible += e.amount;
    } else {
      // § 82b Abs. 1 EStDV: equal parts over 2–5 years starting with the year of the expense.
      row.distributed += e.amount;
      for (let k = 0; k < distributionYears; k++) {
        const target = rows[i + k];
        if (target) target.distributedDeduction += e.amount / distributionYears;
      }
    }
  }
  return rows;
}
