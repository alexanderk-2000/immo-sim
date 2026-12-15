import { simulateEtf, type EtfYear } from '../benchmark/etf';
import { classifyCapex, type CapexTaxYear } from '../capex/classify';
import { componentRenewals, type CapexEvent } from '../capex/components';
import { CAPITAL_INCOME_TAX, VORABPAUSCHALE_BASE_RATES } from '../config/tax/capital-income';
import { CHURCH_TAX_RATES } from '../config/tax/surcharges';
import { amortizeFinancing, amortizeTranche, type LoanOptions, type LoanYear } from '../finance/loan';
import type { MarketPaths } from '../market/paths';
import { equityMultiple, irr } from '../metrics/irr';
import { breakEvenYear, cashOnCash, dscr, ltv } from '../metrics/ratios';
import {
  projectLease,
  type LeaseEvents,
  type LeaseMarketYear,
  type LeaseYear,
} from '../rent/lease';
import type { ScenarioInput, Tranche } from '../schema/input';
import type { YearState } from '../schema/output';
import { computeAcquisitionCosts, type AcquisitionCosts } from '../tax/acquisition';
import { depreciationSchedule, type DepreciationYear } from '../tax/afa';
import { propertyTaxEffects, type PropertyTaxEffectYear } from '../tax/income';
import { privateSaleGain } from '../tax/sale';
import { monthsFromDateInYear } from '../util/date';

/** Market state of one simulation year on one path (one column of `MarketPaths`). */
export interface MarketYear {
  calendarYear: number;
  /** Market rate for new fixed-rate periods, before the bank margin (decimal). */
  interestRate: number;
  /** CPI inflation of the year. */
  inflation: number;
  /** Nominal market-rent growth during the year. */
  marketRentGrowth: number;
  /** Price-to-annual-rent multiple at year end. */
  priceMultiple: number;
  /** Π(1 + inflation) up to and including the year; 1.0 before year 1. */
  cpiIndex: number;
  /** Π(1 + marketRentGrowth) up to and including the year; 1.0 before year 1. */
  rentIndex: number;
}

/** Extracts path `p` of `MarketPaths` as `MarketYear[]`. */
export function marketYearsFromPaths(
  paths: MarketPaths,
  p: number,
  startYear: number,
): MarketYear[] {
  if (!Number.isInteger(p) || p < 0 || p >= paths.paths)
    throw new RangeError(`path ${p} out of range`);
  const out: MarketYear[] = [];
  const base = p * paths.years;
  for (let t = 0; t < paths.years; t++) {
    const i = base + t;
    out.push({
      calendarYear: startYear + t,
      interestRate: paths.interestRate[i]!,
      inflation: paths.inflation[i]!,
      marketRentGrowth: paths.marketRentGrowth[i]!,
      priceMultiple: paths.priceMultiple[i]!,
      cpiIndex: paths.cpiIndex[i]!,
      rentIndex: paths.rentIndex[i]!,
    });
  }
  return out;
}

/**
 * Investor decisions along a path (Phase 3 game / rule mode). Every hook is optional; the default is "no action".
 * New decision types are added here as optional members so existing callers stay valid.
 */
export interface Decisions {
  /** Requested Sondertilgung at the end of `calendarYear` (capped by the loan module at the contractual right). */
  specialRepayment?: (calendarYear: number, trancheId: string) => number;
  /** Discount on the permitted re-letting rent per unit ("schnell vermieten"), 0–1. */
  reletDiscount?: (unitId: string) => number;
  /** Modernizations per unit id: cash-out, capitalized (Herstellungsaufwand), § 559 BGB levy via the lease. */
  modernizations?: Record<string, { date: string; cost: number }[]>;
  /**
   * Refinancing: nominal rate of a follow-up fixed-rate period starting in `calendarYear` (e. g. Forward-Darlehen,
   * switching bank). `undefined` = use the scenario's follow-up rule.
   */
  followUpRate?: (calendarYear: number, trancheId: string) => number | undefined;
  /** Sell at the end of `calendarYear`; the first year returning true overrides `exit.holdingPeriod`. */
  sellAtEndOfYear?: (calendarYear: number) => boolean;
  /**
   * Cash-out refinancing (Nachbeleihung), asked at the end of every `calendarYear` except the last horizon year with
   * the year-end market value and outstanding debt (incl. earlier cash-outs). A non-null answer adds a new annuity
   * tranche disbursed on 1 January of the following year with principal max(0, targetLtv × marketValue −
   * outstandingDebt); the principal is paid out to the investor (positive cash flow before tax in that year), the
   * tranche's interest and repayments are cash out. Follow-up periods use the scenario's follow-up rule.
   */
  cashOutRefinance?: (
    calendarYear: number,
    state: { marketValue: number; outstandingDebt: number },
  ) => {
    targetLtv: number;
    interestRate: number;
    fixedRatePeriodYears: number;
    initialRepaymentRate: number;
  } | null;
  /**
   * Interest on cash-out tranches is a Werbungskosten (§ 9 Abs. 1 Satz 3 Nr. 1 EStG) only if the money is used for the
   * rented property (Veranlassungszusammenhang). ASSUMPTION: by default the payout is used privately, so the interest
   * is NOT deductible; set true if the cash-out finances the property (e. g. a modernization).
   */
  cashOutInterestDeductible?: boolean;
}

export interface SpecialLevy {
  calendarYear: number;
  /** Investor's share, positive EUR. */
  amount: number;
  /**
   * Deductible in the year paid (default true). Assumption: an idiosyncratic Sonderumlage finances maintenance the
   * WEG carries out in the same year, so it is Werbungskosten when spent (BFH v. 14.01.2025, IX R 19/24).
   */
  deductible?: boolean;
}

/**
 * Path-specific randomness and decisions. Everything is optional; the empty context is "no idiosyncratic events,
 * no decisions".
 */
export interface PathContext {
  /** Lease events per unit id (turnovers, vacancy, rent loss). Missing unit → no turnover, lease rent-loss rate. */
  leaseEvents?: Record<string, LeaseEvents[]>;
  /**
   * Add the expected vacancy loss Σ turnoverProbability × vacancyMonthsOnTurnover / 12 × gross potential rent
   * instead of simulating turnovers (deterministic base case). Default false.
   */
  expectedVacancy?: boolean;
  /** Stochastic cost multipliers per component type. */
  componentCostFactors?: Record<string, number>;
  /** First renewal year per component type (e. g. premature failure). */
  renewalYearOverrides?: Record<string, number>;
  /** Idiosyncratic WEG special levies (in addition to levies from an insufficient WEG reserve). */
  specialLevies?: SpecialLevy[];
  /**
   * Owner's share of the WEG maintenance reserve at handover. Default 0 (unknown in the input; conservative: early
   * reserve-financed renewals may trigger a special levy).
   */
  initialWegReserveBalance?: number;
  /**
   * Growth of operating costs and the construction cost index:
   * - 'fixed': (1 + costGrowthRate)^(t−1) (deterministic base case);
   * - 'inflationLinked' (default): Π (1 + inflation_s + costGrowthRate − inflation.longRunMean) over s < t, i.e.
   *   CPI-linked with the scenario's real cost drift; equals 'fixed' in expectation when inflation is at its mean.
   */
  costIndexMode?: 'fixed' | 'inflationLinked';
  /** Gross ETF returns per simulation year (before TER). Default: benchmark.expectedReturn every year. */
  etfReturns?: number[];
  /** Price multiple before year 1 (M_0 in the 'multiple' valuation). Default priceMultiple.longRunMean. */
  initialPriceMultiple?: number;
  /** Compute IRR / equity multiple for every exit-matrix row (default true; Monte Carlo may switch it off). */
  exitMatrixIrr?: boolean;
  /**
   * Compute the exit matrix for every year (default true). With false and a fixed `exit.holdingPeriod`, only the
   * row of the exit year is computed (Monte Carlo speed-up); `summary.exitMatrix` then holds that single row and
   * `bestExitYear` is null. Ignored for `holdingPeriod: 'optimal'`.
   */
  fullExitMatrix?: boolean;
  decisions?: Decisions;
}

export interface ExitMatrixEntry {
  /** Sale at the end of simulation year `year`. */
  year: number;
  calendarYear: number;
  salePrice: number;
  saleCosts: number;
  debtRepaid: number;
  /** § 23 EStG gain (before the 10-year test). */
  saleGain: number;
  withinSpeculationPeriod: boolean;
  /** Additional income tax incl. surcharges caused by the sale (≥ 0). */
  saleTax: number;
  /** salePrice − saleCosts − debtRepaid − saleTax. VOFI terminal wealth of the property investor. */
  netSaleProceedsAfterTax: number;
  /** After-tax liquidation value of the ETF investor with identical cash flows (VOFI benchmark). */
  terminalWealthEtf: number;
  /**
   * (property − ETF) terminal wealth at `year`, compounded to the horizon with the ETF's gross return net of TER
   * (after a sale the investor would hold the same ETF as the benchmark, so the difference grows at that rate).
   * Makes exits at different dates comparable; used to pick the optimal exit.
   */
  advantageAtHorizon: number;
  irr: number | null;
  equityMultiple: number | null;
}

export interface PathSummary {
  /** Total acquisition costs + immediate measures − loan principal (cash at t = 0). */
  equity0: number;
  /** Simulation year of the sale (end of that year). */
  exitYear: number;
  irrAfterTax: number | null;
  equityMultiple: number | null;
  /** Cash flow before tax of year 1 / equity0. */
  cashOnCashYear1: number | null;
  /** First year from which −equity0 + cumulative liquidity + net sale proceeds stays ≥ 0 (within the holding period). */
  breakEvenYear: number | null;
  terminalWealthProperty: number;
  terminalWealthEtf: number;
  netSaleProceedsAfterTax: number;
  saleTax: number;
  exitMatrix: ExitMatrixEntry[];
  bestExitYear: number | null;
  /** Minimum of cumulative liquidity over the holding period (≤ 0 if any year needs a top-up). */
  minCumulativeLiquidity: number;
  /** Largest single-year top-up = max(0, −cash flow after tax). */
  maxShortfall: number;
  dscrMin: number | null;
  /** Investor B could not withdraw everything investor A received because the ETF was exhausted (sum, EUR). */
  etfShortfall: number;
}

export interface PathResult {
  /** Years 1 … exitYear. The exit-year row carries `saleTax` and `netSaleProceedsAfterTax`. */
  years: YearState[];
  summary: PathSummary;
  /** ETF benchmark years 1 … exitYear. */
  etf: EtfYear[];
  /** Cash-out refinancings (`Decisions.cashOutRefinance`): disbursement year and principal paid out. */
  cashOuts: { calendarYear: number; principal: number }[];
}

/** § 558 Abs. 2 BGB: the Mietspiegel reflects rents agreed or changed in the last six years. */
const COMPARATIVE_RENT_LOOKBACK_YEARS = 6;

/** Sign flip for YearState expense fields without producing −0. */
function neg(x: number): number {
  return x === 0 ? 0 : -x;
}

/** Church tax rate of the investor, or null. */
export function churchRateOf(input: ScenarioInput): number | null {
  const c = input.investor.churchTax;
  if (!c.enabled) return null;
  if (c.rate !== undefined) return c.rate;
  const rates: Record<string, number> = CHURCH_TAX_RATES.value;
  return rates[input.property.federalState] ?? CHURCH_TAX_RATES.value.default;
}

/** zvE without the property per simulation year: start × growth, reset by jumps (then growing again); floored at 0. */
export function baseIncomePath(input: ScenarioInput): number[] {
  const { startYear, horizonYears } = input.simulation;
  const inc = input.investor.otherTaxableIncome;
  const out: number[] = [];
  let v = inc.start;
  for (let t = 0; t < horizonYears; t++) {
    const cy = startYear + t;
    if (t > 0) v *= 1 + inc.growthRate;
    for (const j of inc.jumps) if (j.year === cy) v = j.value;
    out.push(Math.max(0, v));
  }
  return out;
}

/** Cost index per simulation year (1.0 in year 1), see `PathContext.costIndexMode`. */
export function costIndexPath(
  input: ScenarioInput,
  market: MarketYear[],
  mode: 'fixed' | 'inflationLinked',
): number[] {
  const g = input.operatingCosts.costGrowthRate;
  const mu = input.simulation.processes.inflation.longRunMean;
  const out: number[] = [];
  let idx = 1;
  for (let t = 0; t < input.simulation.horizonYears; t++) {
    if (t > 0) idx *= mode === 'fixed' ? 1 + g : 1 + market[t - 1]!.inflation + g - mu;
    out.push(idx);
  }
  return out;
}

/**
 * Rent indices per simulation year t (index 0 = year 1):
 * - market: rentIndex at the end of year t − 1 (year 1 = 1, the input's market rent is today's);
 * - comparative (Mietspiegel): lags the market. Year 1 = input; afterwards it grows each year with the arithmetic
 *   mean of the market-rent growth of the previous (up to) six years, a simple proxy for the six-year
 *   Betrachtungszeitraum of § 558 Abs. 2 BGB.
 */
export function rentIndexPaths(
  market: MarketYear[],
  years: number,
): { market: number[]; comparative: number[] } {
  const m: number[] = [];
  const c: number[] = [];
  let comp = 1;
  for (let t = 0; t < years; t++) {
    m.push(t === 0 ? 1 : market[t - 1]!.rentIndex);
    if (t > 0) {
      const from = Math.max(0, t - COMPARATIVE_RENT_LOOKBACK_YEARS);
      let s = 0;
      for (let k = from; k < t; k++) s += market[k]!.marketRentGrowth;
      comp *= 1 + s / (t - from);
    }
    c.push(comp);
  }
  return { market: m, comparative: c };
}

function baseRateFor(input: ScenarioInput): (calendarYear: number) => number {
  const byYear = new Map(VORABPAUSCHALE_BASE_RATES.map((e) => [e.year, e.rate]));
  const assumption = input.benchmark.baseRateAssumption;
  return (cy) => byYear.get(cy) ?? assumption;
}

interface HoldYear {
  calendarYear: number;
  gross: number;
  vacancy: number;
  rentLoss: number;
  effectiveRent: number;
  /** Contractual annual cold rent at year end (all units, × 12). */
  annualRentEndOfYear: number;
  runningCosts: number;
  reserveContribution: number;
  interest: number;
  scheduledRepayment: number;
  specialRepayment: number;
  commitmentFees: number;
  repaymentGrant: number;
  closingDebt: number;
  capex: CapexTaxYear;
  capexCashOut: number;
  specialLevies: number;
  deductibleLevies: number;
  wegReserveBalance: number;
  depreciation: number;
  depreciationBuildingCum: number;
  capitalizedCum: number;
  rentalIncome: number;
  marketValue: number;
}

/**
 * One path of the simulation: deterministic given (input, market, ctx). Pipeline per year: acquisition →
 * leases → operating costs / WEG reserve → capex & classification → depreciation → loan → taxable income
 * (§ 21 EStG) → tax effect (Differenzmethode) → cash flows → valuation; then exit matrix, sale (§ 23 EStG) and
 * the ETF benchmark.
 *
 * Key definitions:
 * - equity0 = total acquisition costs + immediate measures − Σ tranche principals (paid at t = 0; the immediate
 *   measures are therefore not a cash flow of year 1, but are classified for tax in the handover year).
 * - Cash flow before tax = effective rent − running costs − reserve contribution − interest − commitment fees −
 *   scheduled and special repayment − capex paid directly − special levies.
 * - The WEG reserve contribution is cash out but not deductible when paid; measures financed by the reserve are
 *   deductible / capitalized when the WEG spends them (BFH v. 14.01.2025, IX R 19/24). The owner's share of the
 *   reserve is tracked notionally; if it cannot cover a reserve-financed measure, the shortfall is collected as a
 *   Sonderumlage (cash out, not deductible again: the measure itself is already deducted).
 * - Market value: 'growth' → (price − inventory) × (1 + g)^t; 'multiple' → multiple × (M_t / M_0) × annual
 *   contractual cold rent at year end, M_t from the market path (constant multiple if M_t = M_0). Inventory is
 *   assumed worthless at sale.
 * - netWorth = market value − outstanding debt (equity in the property); cumulative liquidity is reported separately.
 * - Sale at the end of the exit year; the § 23 gain (if positive) is added to that year's property income, so it is
 *   taxed at the marginal rate incl. loss carryforward. Prepayment penalties (§ 490 Abs. 2 BGB) are not modelled.
 * - VOFI benchmark: investor A buys the property; investor B invests equity0 in the ETF and deposits whatever A has
 *   to inject (negative cash flow after tax) and withdraws what A receives (positive cash flow). Both consume the
 *   same; terminal wealth A = net sale proceeds after tax, B = ETF liquidation value after tax at the exit year.
 */
export function simulatePath(
  input: ScenarioInput,
  market: MarketYear[],
  ctx: PathContext = {},
): PathResult {
  const { startYear, horizonYears: H } = input.simulation;
  if (market.length < H) throw new RangeError(`market has ${market.length} years, need ${H}`);
  const handoverDate = input.purchase.handoverDate;
  const handoverYear = Number(handoverDate.slice(0, 4));
  const decisions = ctx.decisions ?? {};
  const acq: AcquisitionCosts = computeAcquisitionCosts(input);
  const units = input.property.units;

  // ---- rents ----
  const idx = rentIndexPaths(market, H);
  const unitRents: LeaseYear[][] = units.map((unit) => {
    const lm: LeaseMarketYear[] = [];
    for (let t = 0; t < H; t++) {
      lm.push({
        calendarYear: startYear + t,
        marketRentPerSqm: unit.lease.marketRentPerSqm * idx.market[t]!,
        localComparativeRentPerSqm: unit.lease.localComparativeRentPerSqm * idx.comparative[t]!,
        cpiIndex: market[t]!.cpiIndex,
      });
    }
    const mods = decisions.modernizations?.[unit.id];
    const discount = decisions.reletDiscount?.(unit.id);
    return projectLease(unit, lm, ctx.leaseEvents?.[unit.id] ?? [], {
      startYear,
      handoverDate,
      ...(discount !== undefined ? { reletDiscount: discount } : {}),
      ...(mods !== undefined ? { modernizations: mods } : {}),
    });
  });

  // ---- costs, capex ----
  const costIdx = costIndexPath(input, market, ctx.costIndexMode ?? 'inflationLinked');
  const oc = input.operatingCosts;
  const runningAnnual =
    12 * (oc.nonRecoverableHousingFee + oc.wegManagementFee + oc.rentalManagementFee) +
    oc.ownMaintenancePerSqmYear * input.property.livingArea;
  const reserveAnnual = 12 * oc.maintenanceReserveContribution;

  const events: CapexEvent[] = componentRenewals(input, costIdx, {
    ...(ctx.componentCostFactors ? { costFactors: ctx.componentCostFactors } : {}),
    ...(ctx.renewalYearOverrides ? { renewalYearOverrides: ctx.renewalYearOverrides } : {}),
  });
  if (decisions.modernizations) {
    for (const [unitId, mods] of Object.entries(decisions.modernizations)) {
      for (const m of mods) {
        if (m.cost <= 0) continue;
        events.push({
          calendarYear: Number(m.date.slice(0, 4)),
          label: `Modernisierung ${unitId}`,
          amount: m.cost,
          kind: 'improvement',
          paidFromWegReserve: false,
          routine: false,
          date: m.date,
        });
      }
    }
  }
  const capex = classifyCapex(events, {
    startYear,
    years: H,
    handoverDate,
    buildingAcquisitionCost: acq.buildingBasis,
  });
  // Immediate measures are paid at t = 0 (part of equity0), not in year 1's cash flow.
  const immediateCash =
    handoverYear >= startYear && handoverYear < startYear + H
      ? input.purchase.immediateMeasures.reduce((s, m) => s + Math.max(0, m.amount), 0)
      : 0;
  const reservePaidByYear = new Float64Array(H);
  for (const e of events) {
    const i = e.calendarYear - startYear;
    if (e.paidFromWegReserve && i >= 0 && i < H) reservePaidByYear[i]! += e.amount;
  }
  const leviesByYear = new Float64Array(H);
  const deductibleLeviesByYear = new Float64Array(H);
  for (const l of ctx.specialLevies ?? []) {
    const i = l.calendarYear - startYear;
    if (i < 0 || i >= H || l.amount <= 0) continue;
    leviesByYear[i]! += l.amount;
    if (l.deductible !== false) deductibleLeviesByYear[i]! += l.amount;
  }

  // ---- depreciation ----
  const additions = capex.map((c) => ({ calendarYear: c.calendarYear, amount: c.capitalized }));
  const afa = depreciationSchedule(input, acq, additions, H);

  // ---- loan ----
  const fu = input.financing.followUp;
  const followUpRate = (cy: number, trancheId: string): number => {
    const override = decisions.followUpRate?.(cy, trancheId);
    if (override !== undefined) return override;
    if (fu.mode === 'fixed') return fu.interestRate;
    const t = Math.min(Math.max(cy - startYear, 0), H - 1);
    return market[t]!.interestRate + fu.bankMargin;
  };
  const loan = amortizeFinancing(input.financing, {
    startYear,
    years: H,
    handoverDate,
    followUpRate,
    ...(decisions.specialRepayment ? { specialRepayment: decisions.specialRepayment } : {}),
  }).total;
  const principal = input.financing.tranches.reduce((s, tr) => s + tr.principal, 0);
  const equity0 = acq.total + immediateCash - principal;

  // ---- valuation ----
  const val = input.exit.valuation;
  const m0 = ctx.initialPriceMultiple ?? input.simulation.processes.priceMultiple.longRunMean;

  // ---- hold case, year by year ----
  const hold: HoldYear[] = [];
  let reserve = ctx.initialWegReserveBalance ?? 0;
  let depCum = 0;
  let capCum = 0;
  for (let t = 0; t < H; t++) {
    const cy = startYear + t;
    let gross = 0;
    let vacancy = 0;
    let rentLoss = 0;
    let annualRent = 0;
    units.forEach((unit, u) => {
      const ly = unitRents[u]![t]!;
      gross += ly.grossPotentialRent;
      let vac = ly.vacancyLoss;
      let loss = ly.rentLoss;
      if (ctx.expectedVacancy) {
        // Expected vacancy instead of simulated turnovers; rent loss is re-based on the reduced rent.
        const lossRate =
          ly.grossPotentialRent - ly.vacancyLoss > 0
            ? ly.rentLoss / (ly.grossPotentialRent - ly.vacancyLoss)
            : 0;
        vac +=
          (unit.lease.turnoverProbability *
            unit.lease.vacancyMonthsOnTurnover *
            ly.grossPotentialRent) /
          12;
        vac = Math.min(vac, ly.grossPotentialRent);
        loss = lossRate * (ly.grossPotentialRent - vac);
      }
      vacancy += vac;
      rentLoss += loss;
      annualRent += 12 * ly.monthlyRentEndOfYear;
    });
    const effectiveRent = gross - vacancy - rentLoss;

    const share = monthsFromDateInYear(handoverDate, cy) / 12;
    const runningCosts = runningAnnual * costIdx[t]! * share;
    const reserveContribution = reserveAnnual * costIdx[t]! * share;
    reserve += reserveContribution - reservePaidByYear[t]!;
    let reserveLevy = 0;
    if (reserve < 0) {
      reserveLevy = -reserve;
      reserve = 0;
    }

    const c = capex[t]!;
    const capexCashOut = c.cashOut - (cy === handoverYear ? immediateCash : 0);
    const l = loan[t]!;
    const d = afa[t]!;
    depCum += d.building + d.special7b;
    capCum += c.capitalized;
    const specialLevies = leviesByYear[t]! + reserveLevy;
    const deductibleLevies = deductibleLeviesByYear[t]!;

    // § 21 EStG income: reserve contributions and repayments are not Werbungskosten; reserve-financed measures are
    // deducted via the capex classification when spent.
    const rentalIncome =
      effectiveRent -
      runningCosts -
      l.interest -
      l.commitmentFees -
      d.total -
      c.immediatelyDeductible -
      c.distributedDeduction -
      deductibleLevies;

    let marketValue: number;
    if (val.mode === 'growth') {
      marketValue = acq.realEstatePrice * (1 + val.annualAppreciation) ** (t + 1);
    } else {
      marketValue = val.multiple * (market[t]!.priceMultiple / m0) * annualRent;
    }

    hold.push({
      calendarYear: cy,
      gross,
      vacancy,
      rentLoss,
      effectiveRent,
      annualRentEndOfYear: annualRent,
      runningCosts,
      reserveContribution,
      interest: l.interest,
      scheduledRepayment: l.scheduledRepayment,
      specialRepayment: l.specialRepayment,
      commitmentFees: l.commitmentFees,
      repaymentGrant: l.repaymentGrant,
      closingDebt: l.closingBalance,
      capex: c,
      capexCashOut,
      specialLevies,
      deductibleLevies,
      wegReserveBalance: reserve,
      depreciation: d.total,
      depreciationBuildingCum: depCum,
      capitalizedCum: capCum,
      rentalIncome,
      marketValue: Math.max(0, marketValue),
    });
  }

  // ---- taxes (hold case) ----
  const baseZvE = baseIncomePath(input);
  const taxParams = { assessment: input.investor.assessment, churchRate: churchRateOf(input) };
  const taxes: PropertyTaxEffectYear[] = propertyTaxEffects(
    hold.map((h, t) => ({
      calendarYear: h.calendarYear,
      baseZvE: baseZvE[t]!,
      propertyIncome: h.rentalIncome,
    })),
    taxParams,
  );

  const cfBefore: number[] = [];
  const cfAfter: number[] = [];
  for (let t = 0; t < H; t++) {
    const h = hold[t]!;
    const before =
      h.effectiveRent -
      h.runningCosts -
      h.reserveContribution -
      h.interest -
      h.commitmentFees -
      h.scheduledRepayment -
      h.specialRepayment -
      h.capexCashOut -
      h.specialLevies;
    cfBefore.push(before);
    cfAfter.push(before - taxes[t]!.effect);
  }

  // ---- ETF benchmark (hold-case flows over the full horizon; a sale at t only affects A's proceeds) ----
  const returns = ctx.etfReturns ?? new Array<number>(H).fill(input.benchmark.expectedReturn);
  if (returns.length < H)
    throw new RangeError(`etfReturns has ${returns.length} entries, need ${H}`);
  const bm = input.benchmark;
  const etf = simulateEtf({
    startYear,
    // Over-financing (equity0 < 0): B cannot match A's cash at t = 0; it is reported via etfShortfall.
    initialInvestment: Math.max(0, equity0),
    flows: cfAfter.map((cf) => -cf),
    returns: returns.slice(0, H),
    ter: bm.ter,
    partialExemption: bm.partialExemption ?? CAPITAL_INCOME_TAX.value.partialExemptionEquityFund,
    saverAllowance:
      bm.saverAllowance ??
      CAPITAL_INCOME_TAX.value.saverAllowanceSingle *
        (input.investor.assessment === 'joint' ? 2 : 1),
    baseRate: baseRateFor(input),
    churchRate: taxParams.churchRate,
  });

  // ---- exit matrix ----
  const acquisitionCostsRealEstate = acq.total - acq.inventoryBasis;
  const growthToHorizon: number[] = new Array<number>(H).fill(1);
  for (let t = H - 2; t >= 0; t--)
    growthToHorizon[t] = growthToHorizon[t + 1]! * (1 + returns[t + 1]!) * (1 - bm.ter);
  const withIrr = ctx.exitMatrixIrr !== false;
  const exitMatrix: ExitMatrixEntry[] = [];
  const flows: number[] = [-equity0];
  for (let t = 0; t < H; t++) {
    const h = hold[t]!;
    const salePrice = h.marketValue;
    const saleCosts = salePrice * input.exit.saleCostRate;
    const sale = privateSaleGain({
      purchaseContractDate: input.purchase.contractDate,
      saleContractDate: `${h.calendarYear}-12-31`,
      salePrice,
      saleCosts,
      acquisitionCostsRealEstate,
      depreciationTaken: h.depreciationBuildingCum,
      capitalizedImprovements: h.capitalizedCum,
    });
    const saleTax = saleTaxFor(t, Math.max(0, sale.taxableGain), hold, baseZvE, taxes, taxParams);
    const net = salePrice - saleCosts - h.closingDebt - saleTax;
    const etfValue = etf.liquidationValueAfterTax[t]!;
    flows.push(cfAfter[t]!);
    const exitFlows = withIrr ? [...flows] : null;
    if (exitFlows) exitFlows[t + 1] = cfAfter[t]! + net;
    exitMatrix.push({
      year: t + 1,
      calendarYear: h.calendarYear,
      salePrice,
      saleCosts,
      debtRepaid: h.closingDebt,
      saleGain: sale.gain,
      withinSpeculationPeriod: sale.withinSpeculationPeriod,
      saleTax,
      netSaleProceedsAfterTax: net,
      terminalWealthEtf: etfValue,
      advantageAtHorizon: (net - etfValue) * growthToHorizon[t]!,
      irr: exitFlows ? irr(exitFlows) : null,
      equityMultiple: exitFlows ? equityMultiple(exitFlows) : null,
    });
  }
  let bestExitYear: number | null = null;
  let bestAdv = -Infinity;
  for (const row of exitMatrix) {
    if (row.advantageAtHorizon > bestAdv) {
      bestAdv = row.advantageAtHorizon;
      bestExitYear = row.year;
    }
  }

  // ---- exit year ----
  let exitYear =
    input.exit.holdingPeriod === 'optimal' ? (bestExitYear ?? H) : input.exit.holdingPeriod;
  if (decisions.sellAtEndOfYear) {
    for (let t = 0; t < exitYear; t++) {
      if (decisions.sellAtEndOfYear(startYear + t)) {
        exitYear = t + 1;
        break;
      }
    }
  }
  const exitRow = exitMatrix[exitYear - 1]!;

  // ---- YearStates ----
  const years: YearState[] = [];
  let cum = 0;
  let minCum = Infinity;
  let maxShortfall = 0;
  let dscrMin: number | null = null;
  const wealthIfSold: number[] = [];
  for (let t = 0; t < exitYear; t++) {
    const h = hold[t]!;
    const tax = taxes[t]!;
    cum += cfAfter[t]!;
    minCum = Math.min(minCum, cum);
    maxShortfall = Math.max(maxShortfall, -cfAfter[t]!);
    wealthIfSold.push(-equity0 + cum + exitMatrix[t]!.netSaleProceedsAfterTax);
    const operatingCosts = neg(h.runningCosts + h.reserveContribution);
    const noi = h.effectiveRent + operatingCosts;
    const ds = dscr(noi, h.interest + h.scheduledRepayment);
    if (ds !== null) dscrMin = dscrMin === null ? ds : Math.min(dscrMin, ds);
    const isExit = t === exitYear - 1;
    years.push({
      year: t + 1,
      calendarYear: h.calendarYear,
      grossPotentialRent: h.gross,
      vacancyLoss: neg(h.vacancy),
      rentLoss: neg(h.rentLoss),
      effectiveRent: h.effectiveRent,
      operatingCosts,
      maintenanceReserveContribution: neg(h.reserveContribution),
      netOperatingIncome: noi,
      interest: neg(h.interest),
      scheduledRepayment: neg(h.scheduledRepayment),
      specialRepayment: neg(h.specialRepayment),
      commitmentFees: neg(h.commitmentFees),
      repaymentGrant: h.repaymentGrant,
      capexImmediatelyDeductible: neg(h.capex.immediatelyDeductible),
      capexCapitalized: neg(h.capex.capitalized),
      capexDistributed: neg(h.capex.distributed),
      capexDistributedDeduction: neg(h.capex.distributedDeduction),
      capexCashOut: neg(h.capexCashOut),
      specialLevies: neg(h.specialLevies),
      wegReserveBalance: h.wegReserveBalance,
      depreciation: neg(h.depreciation),
      rentalIncomeTaxable: h.rentalIncome,
      taxEffect: neg(tax.effect),
      lossCarryforward: tax.lossCarryforward,
      saleTax: isExit ? neg(exitRow.saleTax) : 0,
      ...(isExit ? { netSaleProceedsAfterTax: exitRow.netSaleProceedsAfterTax } : {}),
      cashFlowBeforeTax: cfBefore[t]!,
      cashFlowAfterTax: cfAfter[t]!,
      cumulativeLiquidity: cum,
      outstandingDebt: h.closingDebt,
      marketValue: h.marketValue,
      netWorth: h.marketValue - h.closingDebt,
      dscr: ds,
      ltv: ltv(h.closingDebt, h.marketValue),
    });
  }

  const finalFlows = flows.slice(0, exitYear + 1);
  finalFlows[exitYear] = cfAfter[exitYear - 1]! + exitRow.netSaleProceedsAfterTax;
  let etfShortfall = Math.max(0, -equity0);
  for (let t = 0; t < exitYear; t++) {
    const requested = Math.max(0, cfAfter[t]!);
    etfShortfall += Math.max(0, requested - etf.years[t]!.withdrawal);
  }

  return {
    years,
    summary: {
      equity0,
      exitYear,
      irrAfterTax: withIrr ? exitRow.irr : irr(finalFlows),
      equityMultiple: withIrr ? exitRow.equityMultiple : equityMultiple(finalFlows),
      cashOnCashYear1: cashOnCash(cfBefore[0]!, equity0),
      breakEvenYear: breakEvenYear(wealthIfSold),
      terminalWealthProperty: exitRow.netSaleProceedsAfterTax,
      terminalWealthEtf: exitRow.terminalWealthEtf,
      netSaleProceedsAfterTax: exitRow.netSaleProceedsAfterTax,
      saleTax: exitRow.saleTax,
      exitMatrix,
      bestExitYear,
      minCumulativeLiquidity: minCum,
      maxShortfall,
      dscrMin,
      etfShortfall,
    },
    etf: etf.years.slice(0, exitYear),
  };
}

/**
 * Additional tax of a sale at the end of year index t: the taxable § 23 gain is added to that year's property income.
 * The loss carryforward entering year t is reproduced by a synthetic preceding year with income −carryforward
 * (which creates exactly that carryforward), so each exit year costs O(1) instead of re-running all years.
 * § 23 losses are not offset (they may only be set off against § 23 gains, § 23 Abs. 3 Satz 7 EStG).
 */
function saleTaxFor(
  t: number,
  taxableGain: number,
  hold: HoldYear[],
  baseZvE: number[],
  taxes: PropertyTaxEffectYear[],
  p: { assessment: 'single' | 'joint'; churchRate: number | null },
): number {
  if (taxableGain <= 0) return 0;
  const h = hold[t]!;
  const carry = t > 0 ? taxes[t - 1]!.lossCarryforward : 0;
  const rows = propertyTaxEffects(
    [
      { calendarYear: h.calendarYear - 1, baseZvE: 0, propertyIncome: -carry },
      {
        calendarYear: h.calendarYear,
        baseZvE: baseZvE[t]!,
        propertyIncome: h.rentalIncome + taxableGain,
      },
    ],
    p,
  );
  return Math.max(0, rows[1]!.effect - taxes[t]!.effect);
}
