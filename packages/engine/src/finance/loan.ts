import { LOAN_MODEL_ASSUMPTIONS } from '../config/finance/loan';
import type { ScenarioInput, Tranche } from '../schema/input';
import { absoluteMonth } from '../util/date';

export interface LoanYear {
  calendarYear: number;
  openingBalance: number;
  closingBalance: number;
  interest: number;
  scheduledRepayment: number;
  specialRepayment: number;
  commitmentFees: number;
  /** KfW-Tilgungszuschuss (reduces the balance, no cash flow). */
  repaymentGrant: number;
  disbursed: number;
  /** Contractual rate in effect at year end (0 if no balance is outstanding). */
  nominalRate: number;
  fixedRateEndedThisYear: boolean;
}

export interface LoanOptions {
  startYear: number;
  years: number;
  handoverDate: string;
  /** Nominal rate of a follow-up fixed-rate period starting in `calendarYear`. */
  followUpRate: (calendarYear: number, trancheId: string) => number;
  followUpFixedRatePeriodYears: number;
  /** Initial repayment rate of the follow-up period; otherwise the previous instalment is kept. */
  followUpRepaymentRate?: number;
  /** Requested special repayment per year; capped at the contractual right and the balance. */
  specialRepayment?: (calendarYear: number, trancheId: string) => number;
}

export type FinancingLoanOptions = Omit<
  LoanOptions,
  'followUpFixedRatePeriodYears' | 'followUpRepaymentRate'
>;

export interface FinancingSchedule {
  byTranche: Record<string, LoanYear[]>;
  total: LoanYear[];
}

function emptyYear(calendarYear: number): LoanYear {
  return {
    calendarYear,
    openingBalance: 0,
    closingBalance: 0,
    interest: 0,
    scheduledRepayment: 0,
    specialRepayment: 0,
    commitmentFees: 0,
    repaymentGrant: 0,
    disbursed: 0,
    nominalRate: 0,
    fixedRateEndedThisYear: false,
  };
}

/** Level monthly instalment that repays `balance` in `months` payments at `annualRate`. */
function levelPayment(balance: number, annualRate: number, months: number): number {
  if (months <= 0) return balance;
  const i = annualRate / 12;
  if (i === 0) return balance / months;
  return (balance * i) / (1 - (1 + i) ** -months);
}

/**
 * Month-by-month amortization of one tranche, aggregated to calendar years
 * `startYear … startYear + years − 1`.
 *
 * Timing conventions (all month-granular, day of month ignored):
 * - A disbursement dated in month M is available from the start of M; interest accrues for all of M.
 * - Instalments are paid in arrears at the end of each month (first instalment at the end of the
 *   disbursement month), so a handover on 2027-07-01 yields 6 instalments in 2027.
 * - Fixed-rate period, KfW term, repayment-free years and grant delay count from the month of the
 *   first disbursement. The follow-up rate applies from the month the fixed period ends
 *   (`fixedRateEndedThisYear` marks the calendar year in which the new rate takes effect).
 * - Special repayments are made at the end of December.
 * - Flows of months before `startYear` (e. g. early disbursements of a new build) are folded into year 1.
 */
export function amortizeTranche(tranche: Tranche, opts: LoanOptions): LoanYear[] {
  const years = Math.max(0, Math.floor(opts.years));
  const out: LoanYear[] = Array.from({ length: years }, (_, k) => emptyYear(opts.startYear + k));
  if (years === 0) return out;

  const windowStart = opts.startYear * 12;
  const windowEnd = (opts.startYear + years) * 12;
  const handoverMonth = absoluteMonth(opts.handoverDate);

  const disbursementByMonth = new Map<number, number>();
  const schedule =
    tranche.disbursements && tranche.disbursements.length > 0
      ? tranche.disbursements
      : [{ date: opts.handoverDate, amount: tranche.principal }];
  for (const d of schedule) {
    const m = absoluteMonth(d.date);
    disbursementByMonth.set(m, (disbursementByMonth.get(m) ?? 0) + d.amount);
  }
  const months = [...disbursementByMonth.keys()];
  const firstMonth = Math.min(...months);
  const lastDisbursementMonth = Math.max(...months);

  const termEnd = tranche.type === 'annuity' ? Infinity : firstMonth + 12 * tranche.termYears - 1;
  // Annuity / KfW repayment starts once the loan is fully disbursed (interest only during disbursement).
  const repaymentStart =
    tranche.type === 'annuity'
      ? lastDisbursementMonth
      : tranche.type === 'kfw'
        ? Math.max(lastDisbursementMonth, firstMonth + 12 * tranche.repaymentFreeYears)
        : Infinity;
  const grantMonth =
    tranche.type === 'kfw' && tranche.repaymentGrantRate > 0
      ? firstMonth + tranche.repaymentGrantAfterMonths
      : Infinity;
  // Bereitstellungszinsen: the free period is counted from the handover date because the loan
  // contract date is not part of the input (handover is the earliest date the bank must be ready to pay).
  const feeStart = handoverMonth + tranche.commitmentFreeMonths;
  const maxSpecial = tranche.specialRepaymentRightRate * tranche.principal;
  const minFollowUpRepayment = LOAN_MODEL_ASSUMPTIONS.value.minFollowUpRepaymentRate;

  let balance = 0;
  let cumulativeDisbursed = 0;
  let rate = tranche.interestRate;
  let nextRefix = firstMonth + 12 * tranche.fixedRatePeriodYears;
  /** Monthly instalment (interest + repayment); null = interest only. */
  let payment: number | null = null;

  const loopStart = Math.min(windowStart, firstMonth, handoverMonth);
  for (let m = loopStart; m < windowEnd; m++) {
    const calendarYear = Math.floor(m / 12);
    const y = out[Math.max(0, calendarYear - opts.startYear)]!;
    const monthsToTermEnd = termEnd - m + 1;

    // 1. End of fixed-rate period → follow-up rate (Anschlusszinsbindung).
    let refixed = false;
    if (m === nextRefix) {
      if (balance > 0) {
        rate = opts.followUpRate(calendarYear, tranche.id);
        y.fixedRateEndedThisYear = true;
        refixed = true;
        if (tranche.type === 'annuity' && payment !== null) {
          if (opts.followUpRepaymentRate !== undefined) {
            payment = (balance * (rate + opts.followUpRepaymentRate)) / 12;
          } else {
            payment = Math.max(payment, (balance * (rate + minFollowUpRepayment)) / 12);
          }
        }
      }
      nextRefix += 12 * opts.followUpFixedRatePeriodYears;
    }

    // 2. Disbursement at the start of the month.
    const disbursed = disbursementByMonth.get(m) ?? 0;
    if (disbursed > 0) {
      balance += disbursed;
      cumulativeDisbursed += disbursed;
      y.disbursed += disbursed;
    }

    // 3. KfW repayment grant: credited at the start of month `firstMonth + repaymentGrantAfterMonths`.
    let granted = false;
    if (m === grantMonth && tranche.type === 'kfw') {
      const grant = Math.min(tranche.repaymentGrantRate * tranche.principal, balance);
      balance -= grant;
      y.repaymentGrant += grant;
      granted = true;
    }

    // 4. Set / reset the instalment.
    if (tranche.type === 'annuity' && m === repaymentStart) {
      payment = (cumulativeDisbursed * (rate + tranche.initialRepaymentRate)) / 12;
    } else if (
      tranche.type === 'kfw' &&
      m <= termEnd &&
      (m === repaymentStart || (m > repaymentStart && (granted || refixed)))
    ) {
      // KfW: level instalment so that the loan is repaid exactly at the end of the term;
      // recomputed after the grant and after a rate reset (KfW shortens instalments, not the term).
      payment = levelPayment(balance, rate, monthsToTermEnd);
    }

    // 5. Commitment fee on the undisbursed amount while further disbursements are scheduled.
    if (m >= feeStart && m < lastDisbursementMonth) {
      y.commitmentFees +=
        Math.max(0, tranche.principal - cumulativeDisbursed) * tranche.commitmentFeeRateMonthly;
    }

    // 6. Interest and instalment at the end of the month.
    if (balance > 0) {
      const interest = (balance * rate) / 12;
      y.interest += interest;
      let repayment = 0;
      if (m === termEnd) {
        repayment = balance;
      } else if (payment !== null) {
        repayment = Math.min(Math.max(payment - interest, 0), balance);
      }
      balance -= repayment;
      y.scheduledRepayment += repayment;
    }

    // 7. Special repayment at year end (Sondertilgung), capped at the right and the balance.
    if (m % 12 === 11 && calendarYear >= opts.startYear && balance > 0 && opts.specialRepayment) {
      const requested = Math.max(0, opts.specialRepayment(calendarYear, tranche.id));
      const special = Math.min(requested, maxSpecial, balance);
      balance -= special;
      y.specialRepayment += special;
    }

    if (balance < 1e-9) balance = 0;
    if (m % 12 === 11 || m === windowEnd - 1) {
      y.closingBalance = balance;
      y.nominalRate = balance > 0 ? rate : 0;
    }
  }

  for (let k = 1; k < years; k++) out[k]!.openingBalance = out[k - 1]!.closingBalance;
  return out;
}

/** Amortizes all tranches with the financing's follow-up settings and sums them per year. */
export function amortizeFinancing(
  financing: ScenarioInput['financing'],
  opts: FinancingLoanOptions,
): FinancingSchedule {
  const loanOpts: LoanOptions = {
    ...opts,
    followUpFixedRatePeriodYears: financing.followUpFixedRatePeriodYears,
    ...(financing.followUpRepaymentRate !== undefined
      ? { followUpRepaymentRate: financing.followUpRepaymentRate }
      : {}),
  };
  const byTranche: Record<string, LoanYear[]> = {};
  for (const tranche of financing.tranches) {
    if (Object.hasOwn(byTranche, tranche.id)) {
      throw new Error(`Duplicate tranche id: ${tranche.id}`);
    }
    byTranche[tranche.id] = amortizeTranche(tranche, loanOpts);
  }

  const years = Math.max(0, Math.floor(opts.years));
  const total: LoanYear[] = Array.from({ length: years }, (_, k) => emptyYear(opts.startYear + k));
  for (const schedule of Object.values(byTranche)) {
    schedule.forEach((ly, k) => {
      const t = total[k]!;
      t.openingBalance += ly.openingBalance;
      t.closingBalance += ly.closingBalance;
      t.interest += ly.interest;
      t.scheduledRepayment += ly.scheduledRepayment;
      t.specialRepayment += ly.specialRepayment;
      t.commitmentFees += ly.commitmentFees;
      t.repaymentGrant += ly.repaymentGrant;
      t.disbursed += ly.disbursed;
      t.nominalRate += ly.nominalRate * ly.closingBalance;
      t.fixedRateEndedThisYear ||= ly.fixedRateEndedThisYear;
    });
  }
  for (const t of total)
    t.nominalRate = t.closingBalance > 0 ? t.nominalRate / t.closingBalance : 0;
  return { byTranche, total };
}
