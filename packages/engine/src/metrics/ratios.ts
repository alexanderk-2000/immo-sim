/** Debt service coverage ratio = NOI / debt service; null without debt service. */
export function dscr(noi: number, debtService: number): number | null {
  return debtService > 0 ? noi / debtService : null;
}

/** Loan-to-value = debt / market value; null without a positive value. */
export function ltv(debt: number, value: number): number | null {
  return value > 0 ? debt / value : null;
}

/** First 1-based year from which the cumulative cashflow stays >= 0 until the end; null if never. */
export function breakEvenYear(cumulative: number[]): number | null {
  if (cumulative.length === 0) return null;
  let i = cumulative.length - 1;
  while (i >= 0 && cumulative[i]! >= 0) i--;
  return i === cumulative.length - 1 ? null : i + 2;
}

/** Annual cash flow in relation to the equity invested; null without positive equity. */
export function cashOnCash(annualCashFlow: number, equity: number): number | null {
  return equity > 0 ? annualCashFlow / equity : null;
}
