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
   * 'bisection': plain midpoint steps. 'interpolation' (default): safeguarded regula falsi on the margin
   * (Illinois variant; every step stays inside the bracket at least tolerance/2 from its ends, with a midpoint
   * step whenever the bracket did not halve within two steps), so it never needs more than about twice the
   * bisection steps and usually far fewer.
   */
  method?: 'bisection' | 'interpolation';
  /**
   * Known points (e. g. from evaluations made for other criteria at the same CRN seed); used to tighten the
   * bracket without new evaluations. Called before every step.
   */
  known?: () => Iterable<[x: number, margin: number]>;
}

/**
 * Largest x (whole number) with margin(x) ≥ 0, assuming the margin is non-increasing in x (satisfied below, violated
 * above a threshold). In the result `lo` was evaluated (or known) as satisfied, `hi` as violated, hi − lo ≤ tolerance.
 */
export function bisectMax(margin: (x: number) => number, opts: BisectOptions): BracketOutcome {
  const tol = Math.max(1, opts.tolerance);
  const maxExp = opts.maxExpansions ?? 3;
  const interpolate = (opts.method ?? 'interpolation') === 'interpolation';
  let lo = Math.max(1, Math.round(opts.lo));
  let hi = Math.max(lo + 1, Math.round(opts.hi));

  let exp = 0;
  let flo = margin(lo);
  let fhi = Number.NaN;
  while (!(flo >= 0)) {
    if (exp++ >= maxExp || lo <= 1) return { kind: 'never' };
    hi = lo;
    fhi = flo;
    lo = Math.max(1, Math.round(lo / 2));
    flo = margin(lo);
  }
  exp = 0;
  if (Number.isNaN(fhi)) fhi = margin(hi);
  while (fhi >= 0) {
    if (exp++ >= maxExp) return { kind: 'unbounded' };
    lo = hi;
    flo = fhi;
    hi = Math.round(hi * 2);
    fhi = margin(hi);
  }

  let iterations = 0;
  // Illinois: scale of the stale end's margin; reset when that end moves.
  let wLo = 1;
  let wHi = 1;
  let lastSide = 0;
  let widthTwoStepsAgo = Infinity;
  let widthPrev = Infinity;
  const tighten = () => {
    if (!opts.known) return;
    for (const [x, f] of opts.known()) {
      if (x <= lo || x >= hi) continue;
      if (f >= 0) {
        lo = x;
        flo = f;
        wLo = 1;
      } else {
        hi = x;
        fhi = f;
        wHi = 1;
      }
    }
  };
  tighten();
  while (hi - lo > tol) {
    const width = hi - lo;
    let x = (lo + hi) / 2;
    const a = flo * wLo;
    const b = fhi * wHi;
    if (
      interpolate &&
      width <= widthTwoStepsAgo / 2 &&
      Number.isFinite(a) &&
      Number.isFinite(b) &&
      a > b
    ) {
      x = lo + (a / (a - b)) * width;
      const guard = Math.min(tol / 2, width / 2);
      x = Math.min(hi - guard, Math.max(lo + guard, x));
    }
    widthTwoStepsAgo = widthPrev;
    widthPrev = width;
    x = Math.round(x);
    if (x <= lo || x >= hi) x = Math.round((lo + hi) / 2);
    if (x <= lo || x >= hi) break;
    iterations++;
    const f = margin(x);
    if (f >= 0) {
      lo = x;
      flo = f;
      wLo = 1;
      if (lastSide === 1) wHi /= 2;
      lastSide = 1;
    } else {
      hi = x;
      fhi = f;
      wHi = 1;
      if (lastSide === -1) wLo /= 2;
      lastSide = -1;
    }
    tighten();
  }
  return { kind: 'found', lo, hi, iterations };
}
