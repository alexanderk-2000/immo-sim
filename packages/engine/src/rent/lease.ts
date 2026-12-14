import { RENT_HISTORY_ASSUMPTIONS } from '../config/rent-history';
import { RENT_CONTROL_SUNSET, RENT_LAW } from '../config/rent-law';
import type { Unit } from '../schema/input';
import {
  daysInMonth,
  firstOfMonthIso,
  monthIndex,
  monthOf,
  monthOnOrAfter,
  parseIsoDate,
  yearOfMonth,
} from './dates';

export interface LeaseMarketYear {
  calendarYear: number;
  /** Neuvermietungsmiete in diesem Jahr, €/m² per month. */
  marketRentPerSqm: number;
  /** Ortsübliche Vergleichsmiete in diesem Jahr, €/m² per month. */
  localComparativeRentPerSqm: number;
  /** VPI-Index, 1.0 = Jahr vor Simulationsstart (für Indexmiete § 557b). */
  cpiIndex: number;
}

export interface LeaseEvents {
  calendarYear: number;
  /** Mieterwechsel zum 1.7. dieses Jahres. */
  turnover: boolean;
  /** Leerstand bei Wechsel. */
  vacancyMonths: number;
  /** Mietausfall-Quote auf Soll-Miete. */
  rentLossRate: number;
}

export type LeaseIncreaseReason = 'mietspiegel' | 'index' | 'staffel' | 'relet' | 'modernization';

export interface LeaseIncrease {
  date: string;
  from: number;
  to: number;
  reason: LeaseIncreaseReason;
}

export interface LeaseYear {
  calendarYear: number;
  /** Soll-Jahresmiete ohne Leerstand. */
  grossPotentialRent: number;
  vacancyLoss: number;
  rentLoss: number;
  effectiveRent: number;
  monthlyRentEndOfYear: number;
  increases: LeaseIncrease[];
  turnover: boolean;
}

export interface LeaseOptions {
  startYear: number;
  handoverDate: string;
  /** Neuvermietung: Abschlag auf die zulässige Miete (Spielmodus „schnell vermieten“). */
  reletDiscount?: number;
  /** Modernisierungen mit Umlage § 559 BGB: Kosten je Einheit und Datum. */
  modernizations?: { date: string; cost: number }[];
  /** Fortgeltung der Mietpreisbremse nach Ablauf der Ermächtigung (Default true). */
  rentControlContinues?: boolean;
}

const EPS = 1e-9;
const TURNOVER_MONTH = 7;

interface Tenancy {
  original: boolean;
  /** First month in which the tenant owes rent. */
  startG: number;
  initialRent: number;
  rent: number;
  /** Graduated steps not yet applied (sorted). After the last step the lease follows the standard rules. */
  steps: { g: number; rent: number }[];
  index: boolean;
  /** Last change that restarts the waiting periods of § 558 Abs. 1 / § 557b Abs. 2 (levies excluded). */
  lastChangeG: number;
  indexBase: { rent: number; cpi: number };
  levies: { g: number; amount: number }[];
  comparativeIncreases: { g: number; amount: number }[];
  /** Vacancy before the tenancy starts (re-letting only). */
  vacancy: { fromG: number; months: number } | null;
}

/**
 * Projects one unit's lease month by month and aggregates per calendar year. The landlord
 * exhausts every legal increase at the earliest possible date.
 *
 * Modelling decisions:
 * - Landlord actions start with the handover month; the handover month is pro-rated by days.
 * - Rent history before the simulation is unknown, see RENT_HISTORY_ASSUMPTIONS.
 * - New tenants after a turnover always get a standard lease (§ 558).
 * - Graduated leases follow § 558 after the last step (§ 557a Abs. 2 only blocks § 558 / § 559
 *   while steps remain); staffel steps count towards the Kappungsgrenze.
 * - Index and running graduated leases receive no § 559 levies (§ 557a Abs. 2, § 557b Abs. 2;
 *   the exception for measures not attributable to the landlord is ignored). The landlord never
 *   lowers an index rent (the tenant's right to a reduction on falling CPI is ignored).
 * - Turnover events before the handover or during a vacancy are ignored. The new rent is fixed at
 *   the turnover date with that year's market data; vacancy months are valued at the new rent.
 */
export function projectLease(
  unit: Unit,
  market: LeaseMarketYear[],
  events: LeaseEvents[],
  opts: LeaseOptions,
): LeaseYear[] {
  const law = RENT_LAW.value;
  const lease = unit.lease;
  const area = unit.livingArea;
  const years = market.length;
  market.forEach((m, i) => {
    if (m.calendarYear !== opts.startYear + i) {
      throw new Error(`market[${i}].calendarYear must be ${opts.startYear + i}`);
    }
  });

  const simStartG = monthIndex(opts.startYear, 1);
  const simEndG = simStartG + years * 12;
  const handover = parseIsoDate(opts.handoverDate);
  const handoverG = monthIndex(handover.year, handover.month);
  const firstG = Math.max(handoverG, simStartG);
  const handoverFraction =
    handoverG >= simStartG
      ? (daysInMonth(handover.year, handover.month) - handover.day + 1) /
        daysInMonth(handover.year, handover.month)
      : 1;

  const eventByYear = new Map(events.map((e) => [e.calendarYear, e]));
  const marketAt = (g: number): LeaseMarketYear =>
    market[Math.min(yearOfMonth(g) - opts.startYear, years - 1)]!;
  const cpiAt = (g: number): number =>
    g < simStartG ? RENT_HISTORY_ASSUMPTIONS.value.priorCpiIndex : marketAt(g).cpiIndex;

  const modernizations = (opts.modernizations ?? []).map((m) => ({
    dateG: monthOf(m.date),
    // § 559b Abs. 2 BGB: levy owed from the start of the 3rd month after the declaration (approximated by the modernization date).
    effectiveG: monthOf(m.date) + 3,
    monthlyLevy: (law.modernizationLevyRate * m.cost) / 12,
  }));

  // ---- initial tenancy ----
  const current = lease.currentMonthlyColdRent;
  const tenancyStartG = monthOf(lease.tenancyStart);
  const lastIncreaseG =
    lease.lastIncreaseDate !== undefined ? monthOf(lease.lastIncreaseDate) : null;
  const allSteps =
    lease.contract.type === 'graduated'
      ? lease.contract.steps
          .map((s) => ({ g: monthOnOrAfter(s.from), rent: s.monthlyColdRent }))
          .sort((a, b) => a.g - b.g)
      : [];
  const pastStepG = allSteps.filter((s) => s.g < firstG).map((s) => s.g);
  const lastChangeG = Math.max(tenancyStartG, lastIncreaseG ?? -Infinity, ...pastStepG);
  const priorRentBeforeLastIncrease =
    current / (1 + lease.cappingLimit * RENT_HISTORY_ASSUMPTIONS.value.priorIncreaseCapUsage);
  const priorRent = (g: number): number =>
    lastIncreaseG !== null && g < lastIncreaseG ? priorRentBeforeLastIncrease : current;

  let tenancy: Tenancy = {
    original: true,
    startG: tenancyStartG,
    initialRent: priorRent(tenancyStartG),
    rent: current,
    steps: allSteps.filter((s) => s.g >= firstG),
    index: lease.contract.type === 'index',
    lastChangeG,
    indexBase: { rent: current, cpi: cpiAt(lastChangeG) },
    levies: [],
    comparativeIncreases: [],
    vacancy: null,
  };
  let turnoverCount = 0;

  /** Contractual rent in force per simulated month (index g − simStartG). */
  const history: number[] = [];
  const rentAt = (g: number): number => {
    if (tenancy.original && g < firstG) return priorRent(g);
    if (g < tenancy.startG) return tenancy.initialRent;
    return history[g - simStartG]!;
  };

  const result: LeaseYear[] = market.map((m) => ({
    calendarYear: m.calendarYear,
    grossPotentialRent: 0,
    vacancyLoss: 0,
    rentLoss: 0,
    effectiveRent: 0,
    monthlyRentEndOfYear: 0,
    increases: [],
    turnover: false,
  }));

  const change = (g: number, to: number, reason: LeaseIncreaseReason): void => {
    result[yearOfMonth(g) - opts.startYear]!.increases.push({
      date: firstOfMonthIso(g),
      from: tenancy.rent,
      to,
      reason,
    });
    tenancy.rent = to;
  };

  const rentControlInForce = (g: number): boolean =>
    lease.rentControlArea &&
    (firstOfMonthIso(g) <= RENT_CONTROL_SUNSET.value.federalAuthorizationUntil ||
      opts.rentControlContinues !== false);

  const reletRent = (g: number): number => {
    const m = marketAt(g);
    const marketRent = m.marketRentPerSqm * area;
    const exemptions = lease.rentControlExemptions;
    // § 556f Satz 1: new builds are permanently exempt; Satz 2: only the first letting after a comprehensive modernization.
    const exempt =
      exemptions.newBuild || (exemptions.comprehensiveModernization && turnoverCount === 0);
    let permitted = marketRent;
    if (rentControlInForce(g) && !exempt) {
      // § 556e Abs. 2: modernizations in the last 3 years before the new tenancy may be added as if levied under § 559.
      const lowRent = tenancy.rent / area < law.modernizationLowRentThreshold;
      const capPerSqm = lowRent ? law.modernizationCapPerSqmLowRent : law.modernizationCapPerSqm;
      const modernizationAllowance = Math.min(
        capPerSqm * area,
        modernizations
          .filter((x) => x.dateG < g && x.dateG >= g - law.cappingPeriodMonths)
          .reduce((s, x) => s + x.monthlyLevy, 0),
      );
      const cap556d =
        m.localComparativeRentPerSqm * area * (1 + law.rentControlMarkup) + modernizationAllowance;
      // § 556e Abs. 1: previous tenant's rent may be kept; increases agreed in the last year before the end are disregarded.
      let previousRent =
        tenancy.rent -
        tenancy.comparativeIncreases.filter((x) => x.g > g - 12).reduce((s, x) => s + x.amount, 0);
      if (turnoverCount === 0 && exemptions.previousRentPerSqm !== undefined) {
        previousRent = Math.max(previousRent, exemptions.previousRentPerSqm * area);
      }
      permitted = Math.min(marketRent, Math.max(cap556d, previousRent));
    }
    return permitted * (1 - (opts.reletDiscount ?? 0));
  };

  for (let g = firstG; g < simEndG; g++) {
    const year = yearOfMonth(g);
    const yi = year - opts.startYear;
    const out = result[yi]!;
    const event = eventByYear.get(year);
    const occupied = g >= tenancy.startG;

    // ---- turnover on July 1 ----
    const isTurnoverMonth = g - year * 12 + 1 === TURNOVER_MONTH;
    if (isTurnoverMonth && event?.turnover === true && (tenancy.original || g > tenancy.startG)) {
      const newRent = reletRent(g);
      const months = Math.max(0, event.vacancyMonths);
      const startG = g + Math.floor(months);
      const from = tenancy.rent;
      tenancy = {
        original: false,
        startG,
        initialRent: newRent,
        rent: newRent,
        steps: [],
        index: false,
        lastChangeG: startG,
        indexBase: { rent: newRent, cpi: cpiAt(startG) },
        levies: [],
        comparativeIncreases: [],
        vacancy: months > 0 ? { fromG: g, months } : null,
      };
      turnoverCount++;
      out.turnover = true;
      const reletYear = yearOfMonth(startG) - opts.startYear;
      if (reletYear < years) {
        result[reletYear]!.increases.push({
          date: firstOfMonthIso(startG),
          from,
          to: newRent,
          reason: 'relet',
        });
      }
    } else if (occupied) {
      applyLandlordActions(g);
    }

    history[g - simStartG] = tenancy.rent;

    const fraction = g === handoverG ? handoverFraction : 1;
    const vacancyFraction = tenancy.vacancy
      ? Math.min(1, Math.max(0, tenancy.vacancy.months - (g - tenancy.vacancy.fromG)))
      : 0;
    out.grossPotentialRent += tenancy.rent * fraction;
    out.vacancyLoss += tenancy.rent * vacancyFraction * fraction;
    out.monthlyRentEndOfYear = tenancy.rent;
  }

  for (const out of result) {
    const lossRate = eventByYear.get(out.calendarYear)?.rentLossRate ?? lease.rentLossRate;
    out.rentLoss = lossRate * (out.grossPotentialRent - out.vacancyLoss);
    out.effectiveRent = out.grossPotentialRent - out.vacancyLoss - out.rentLoss;
  }
  return result;

  function applyLandlordActions(g: number): void {
    // § 557a: graduated steps at their dates.
    while (tenancy.steps.length > 0 && tenancy.steps[0]!.g <= g) {
      const step = tenancy.steps.shift()!;
      if (Math.abs(step.rent - tenancy.rent) > EPS) change(g, step.rent, 'staffel');
      tenancy.lastChangeG = g;
    }
    const graduatedRunning = tenancy.steps.length > 0;

    if (tenancy.index) {
      // § 557b Abs. 2: rent unchanged for at least one year (levies aside); adjustment follows the CPI ratio.
      if (g >= tenancy.lastChangeG + law.indexMinMonthsBetweenAdjustments) {
        const target = (tenancy.indexBase.rent * cpiAt(g)) / tenancy.indexBase.cpi;
        if (target > tenancy.rent + EPS) {
          change(g, target, 'index');
          tenancy.lastChangeG = g;
          tenancy.indexBase = { rent: target, cpi: cpiAt(g) };
        }
      }
      return;
    }
    if (graduatedRunning) return;

    // § 559 modernization levy, capped by § 559 Abs. 3a within 6 years.
    for (const mod of modernizations) {
      // Measures before a re-letting are priced into the new rent instead (§ 556e Abs. 2).
      if (mod.effectiveG !== g || (!tenancy.original && mod.dateG < tenancy.startG)) continue;
      const lowRent = tenancy.rent / area < law.modernizationLowRentThreshold;
      const capPerSqm = lowRent ? law.modernizationCapPerSqmLowRent : law.modernizationCapPerSqm;
      const windowStart = g - law.modernizationCapPeriodYears * 12;
      const used = tenancy.levies
        .filter((l) => l.g > windowStart)
        .reduce((s, l) => s + l.amount, 0);
      const amount = Math.min(mod.monthlyLevy, capPerSqm * area - used);
      if (amount > EPS) {
        tenancy.levies.push({ g, amount });
        change(g, tenancy.rent + amount, 'modernization');
      }
    }

    // § 558: Zustimmung wirkt ab dem 3. Kalendermonat nach Zugang, Verlangen frühestens 1 Jahr nach der letzten Erhöhung → 15 months.
    if (g < tenancy.lastChangeG + law.minMonthsSinceLastIncrease) return;
    const windowStart = g - law.cappingPeriodMonths;
    // § 558 Abs. 3: Kappungsgrenze relative to the rent 3 years before the effective date; §§ 559–560 increases excluded.
    const leviesInWindow = tenancy.levies
      .filter((l) => l.g > windowStart)
      .reduce((s, l) => s + l.amount, 0);
    const capLimit = rentAt(windowStart) * (1 + lease.cappingLimit) + leviesInWindow;
    const comparative = marketAt(g).localComparativeRentPerSqm * area;
    const target = Math.min(comparative, capLimit);
    if (target > tenancy.rent + EPS) {
      tenancy.comparativeIncreases.push({ g, amount: target - tenancy.rent });
      change(g, target, 'mietspiegel');
      tenancy.lastChangeG = g;
    }
  }
}
