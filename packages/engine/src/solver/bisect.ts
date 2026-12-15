export type BracketOutcome =
  | { kind: 'never' } // not satisfied even at the (expanded) lower end
  | { kind: 'unbounded' } // still satisfied at the (expanded) upper end
  | { kind: 'found'; lo: number; hi: number; iterations: number };

export interface BisectOptions {
  lo: number;
  hi: number;
  /** Stop when hi − lo ≤ tolerance. */
  tolerance: number;
  /** Bracket expansions per side (lo ← lo / 2, hi ← hi × 2). Default 3. */
  maxExpansions?: number;
  /**
   * Known points (e. g. from evaluations made for other criteria at the same CRN seed); used to tighten the
   * bracket without new evaluations. Called before every step.
   */
  known?: () => Iterable<[price: number, satisfied: boolean]>;
}

/**
 * Largest x in the bracket with `pred(x)` true, assuming `pred` is true below and false above a threshold
 * (monotone non-increasing). Prices are kept on whole euros. `lo` of the result was evaluated (or known) as
 * satisfied, `hi` as not satisfied, and hi − lo ≤ tolerance.
 */
export function bisectMax(pred: (x: number) => boolean, opts: BisectOptions): BracketOutcome {
  const tol = Math.max(1, opts.tolerance);
  const maxExp = opts.maxExpansions ?? 3;
  let lo = Math.max(1, Math.round(opts.lo));
  let hi = Math.max(lo + 1, Math.round(opts.hi));

  let exp = 0;
  while (!pred(lo)) {
    if (exp++ >= maxExp || lo <= 1) return { kind: 'never' };
    hi = lo;
    lo = Math.max(1, Math.round(lo / 2));
  }
  exp = 0;
  while (pred(hi)) {
    if (exp++ >= maxExp) return { kind: 'unbounded' };
    lo = hi;
    hi = Math.round(hi * 2);
  }

  let iterations = 0;
  const tighten = () => {
    if (!opts.known) return;
    for (const [x, ok] of opts.known()) {
      if (x <= lo || x >= hi) continue;
      if (ok) lo = x;
      else hi = x;
    }
  };
  tighten();
  while (hi - lo > tol) {
    const mid = Math.round((lo + hi) / 2);
    iterations++;
    if (pred(mid)) lo = mid;
    else hi = mid;
    tighten();
  }
  return { kind: 'found', lo, hi, iterations };
}
