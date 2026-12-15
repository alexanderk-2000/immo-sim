import { equityMultiple, irr } from './irr';

export interface ExitMatrixRow {
  year: number;
  irr: number | null;
  equityMultiple: number | null;
  terminalWealth: number;
}

/**
 * Result of selling at the end of each year t = 1..n.
 * Terminal wealth = sum of annual cashflows up to t + net proceeds_t (equity0 is not deducted);
 * IRR / multiple use the flows [-equity0, cf1, ..., cf_t + proceeds_t].
 */
export function exitMatrix(p: {
  equity0: number;
  annualCashFlowsAfterTax: number[];
  netSaleProceedsAfterTax: number[];
}): ExitMatrixRow[] {
  const n = Math.min(p.annualCashFlowsAfterTax.length, p.netSaleProceedsAfterTax.length);
  const rows: ExitMatrixRow[] = [];
  const flows = [-p.equity0];
  let cumulative = 0;
  for (let t = 1; t <= n; t++) {
    const cf = p.annualCashFlowsAfterTax[t - 1]!;
    cumulative += cf;
    flows.push(cf);
    const exitFlows = [...flows];
    exitFlows[t] = cf + p.netSaleProceedsAfterTax[t - 1]!;
    rows.push({
      year: t,
      irr: irr(exitFlows),
      equityMultiple: equityMultiple(exitFlows),
      terminalWealth: cumulative + p.netSaleProceedsAfterTax[t - 1]!,
    });
  }
  return rows;
}

/** Year with the highest IRR (null values ignored) or terminal wealth; earliest year wins ties; null if none. */
export function bestExitYear(matrix: ExitMatrixRow[], by: 'irr' | 'terminalWealth'): number | null {
  let bestYear: number | null = null;
  let bestValue = -Infinity;
  for (const row of matrix) {
    const value = by === 'irr' ? row.irr : row.terminalWealth;
    if (value !== null && value > bestValue) {
      bestValue = value;
      bestYear = row.year;
    }
  }
  return bestYear;
}

/**
 * VOFI terminal wealth (vollständiger Finanzplan): flows t = 0..n are booked on one account;
 * a positive balance earns `reinvestRate`, a negative balance costs `borrowRate` per year.
 * Returns the balance after the last flow.
 */
export function vofiTerminalWealth(
  flows: number[],
  reinvestRate: number,
  borrowRate: number,
): number {
  let balance = 0;
  flows.forEach((flow, t) => {
    if (t > 0) balance *= 1 + (balance >= 0 ? reinvestRate : borrowRate);
    balance += flow;
  });
  return balance;
}
