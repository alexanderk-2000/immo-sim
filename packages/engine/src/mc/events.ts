import type { MarketYear, SpecialLevy } from '../engine/path';
import { streamRng } from '../random/rng';
import type { LeaseEvents } from '../rent/lease';
import type { ScenarioInput } from '../schema/input';
import { monthsFromDateInYear } from '../util/date';

/**
 * RNG substreams of the idiosyncratic events (market = 0, regime = 1, see RNG_STREAMS). Each consumer has its own
 * (seed, path, stream) substream and draws a fixed number of variates per unit / component / year, all up-front and
 * independent of decisions, so investor decisions never shift a random draw (Common Random Numbers).
 */
export const MC_STREAMS = { lease: 2, components: 3, specialLevy: 4, etf: 5 } as const;

/**
 * Log-sd of the vacancy duration and of the rent-loss rate around their input means. ASSUMPTION (modelling choice,
 * no source): mean-preserving lognormal factor exp(σz − σ²/2) with σ = 0.5, i.e. the 10–90 % range is roughly
 * ×0.47 … ×1.68 of the input value.
 */
export const IDIOSYNCRATIC_LOG_SD = 0.5;
/** Upper bound of a single vacancy (schema maximum of vacancyMonthsOnTurnover). */
export const MAX_VACANCY_MONTHS = 24;

export interface PathEvents {
  leaseEvents: Record<string, LeaseEvents[]>;
  componentCostFactors: Record<string, number>;
  renewalYearOverrides: Record<string, number>;
  specialLevies: SpecialLevy[];
  etfReturns: number[];
}

/** Parameters (m, s) of ln(1 + R) ~ N(m, s²) such that E[R] = mean and SD[R] = vol. */
export function lognormalReturnParams(mean: number, vol: number): { m: number; s: number } {
  const g = 1 + mean;
  const s2 = Math.log(1 + (vol * vol) / (g * g));
  return { m: Math.log(g) - s2 / 2, s: Math.sqrt(s2) };
}

/**
 * Idiosyncratic events of path `path`:
 * - Tenant turnover per unit and year ~ Bernoulli(turnoverProbability) (lease module: turnover on 1 July).
 * - Vacancy on turnover = vacancyMonthsOnTurnover × exp(0.5 z − 0.125), capped at 24 months.
 * - Rent-loss rate per unit and year = rentLossRate × exp(0.5 z − 0.125), capped at 1 — a right-skewed,
 *   mean-preserving "Beta-like" law on [0, 1] (exact for rates well below 1).
 * - Component cost factor ~ lognormal(0, componentCostLogSd) (median 1, mean e^{σ²/2}).
 * - Premature failure: failure time T ~ Weibull(shape, scale = remaining life); the first renewal happens in
 *   min(planned year, startYear + ⌊T⌋). Later renewals follow the typical lifetime. Components with the same type share
 *   the draws of the first one (the capex module keys factors by type).
 * - WEG special levy (ETW only) per owned year ~ Bernoulli(specialLevyProbability) × specialLevyPerSqm × living area ×
 *   CPI index at the start of the year. INTERPRETATION: specialLevyPerSqm refers to the owner's own living area,
 *   which already reflects the Miteigentumsanteil, so no further ownership share is applied. Deductible when paid.
 * - ETF gross return per year: ln(1 + R) ~ N(m, s²) matching benchmark.expectedReturn / volatility; independent of
 *   the market factors and of everything else (ASSUMPTION: no equity–rate/rent correlation is modelled).
 */
export function drawPathEvents(
  input: ScenarioInput,
  seed: number,
  path: number,
  market: MarketYear[],
): PathEvents {
  const { startYear, horizonYears: H } = input.simulation;
  const idio = input.simulation.idiosyncratic;
  const handover = input.purchase.handoverDate;
  const sd = IDIOSYNCRATIC_LOG_SD;
  const corr = -0.5 * sd * sd;

  const leaseRng = streamRng(seed, path, MC_STREAMS.lease);
  const leaseEvents: Record<string, LeaseEvents[]> = {};
  for (const unit of input.property.units) {
    const l = unit.lease;
    const ev: LeaseEvents[] = new Array<LeaseEvents>(H);
    for (let t = 0; t < H; t++) {
      const u = leaseRng.next();
      const zVac = leaseRng.normal();
      const zLoss = leaseRng.normal();
      ev[t] = {
        calendarYear: startYear + t,
        turnover: u < l.turnoverProbability,
        vacancyMonths: Math.min(
          MAX_VACANCY_MONTHS,
          l.vacancyMonthsOnTurnover * Math.exp(sd * zVac + corr),
        ),
        rentLossRate: Math.min(1, l.rentLossRate * Math.exp(sd * zLoss + corr)),
      };
    }
    leaseEvents[unit.id] = ev;
  }

  const compRng = streamRng(seed, path, MC_STREAMS.components);
  const componentCostFactors: Record<string, number> = {};
  const renewalYearOverrides: Record<string, number> = {};
  for (const c of input.property.components) {
    const z = compRng.normal();
    const u = compRng.next();
    if (Object.hasOwn(componentCostFactors, c.type)) continue;
    componentCostFactors[c.type] = Math.exp(idio.componentCostLogSd * z);
    const planned = startYear + Math.floor(c.remainingLifeYears);
    if (c.remainingLifeYears > 0) {
      const failure =
        c.remainingLifeYears * Math.pow(-Math.log(1 - u), 1 / idio.componentFailureWeibullShape);
      renewalYearOverrides[c.type] = Math.min(planned, startYear + Math.floor(failure));
    } else {
      renewalYearOverrides[c.type] = planned;
    }
  }

  const levyRng = streamRng(seed, path, MC_STREAMS.specialLevy);
  const specialLevies: SpecialLevy[] = [];
  const isEtw = input.property.kind === 'ETW';
  for (let t = 0; t < H; t++) {
    const u = levyRng.next();
    if (!isEtw || u >= idio.specialLevyProbability) continue;
    const cy = startYear + t;
    if (monthsFromDateInYear(handover, cy) <= 0) continue;
    const priceLevel = t === 0 ? 1 : market[t - 1]!.cpiIndex;
    const amount = idio.specialLevyPerSqm * input.property.livingArea * priceLevel;
    if (amount > 0) specialLevies.push({ calendarYear: cy, amount });
  }

  const etfRng = streamRng(seed, path, MC_STREAMS.etf);
  const { m, s } = lognormalReturnParams(
    input.benchmark.expectedReturn,
    input.benchmark.volatility,
  );
  const etfReturns = new Array<number>(H);
  for (let t = 0; t < H; t++) etfReturns[t] = Math.exp(m + s * etfRng.normal()) - 1;

  return { leaseEvents, componentCostFactors, renewalYearOverrides, specialLevies, etfReturns };
}
