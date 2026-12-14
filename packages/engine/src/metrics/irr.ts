/** Net present value of annual cashflows; index 0 = today (t = 0). */
export function npv(rate: number, cashflows: number[]): number {
  const v = 1 / (1 + rate);
  let acc = 0;
  for (let i = cashflows.length - 1; i >= 0; i--) acc = acc * v + cashflows[i]!;
  return acc;
}

function npvDerivative(rate: number, cashflows: number[]): number {
  let acc = 0;
  for (let t = 1; t < cashflows.length; t++) acc -= (t * cashflows[t]!) / (1 + rate) ** (t + 1);
  return acc;
}

const LOWER = -0.99;
const UPPER = 10;
const SCAN_STEP = 0.01;

/** Newton step safeguarded by the bracket [lo, hi]; falls back to bisection. */
function refine(cashflows: number[], lo: number, hi: number): number {
  let fLo = npv(lo, cashflows);
  let x = (lo + hi) / 2;
  for (let i = 0; i < 200; i++) {
    const f = npv(x, cashflows);
    if (Math.abs(f) < 1e-12 * (1 + Math.abs(cashflows[0] ?? 0)) || hi - lo < 1e-14) return x;
    if (Math.sign(f) === Math.sign(fLo)) {
      lo = x;
      fLo = f;
    } else {
      hi = x;
    }
    const d = npvDerivative(x, cashflows);
    const newton = x - f / d;
    x = Number.isFinite(newton) && newton > lo && newton < hi ? newton : (lo + hi) / 2;
  }
  return x;
}

/**
 * Internal rate of return of annual cashflows (t = 0..n).
 *
 * The NPV is scanned on a 1 %-grid over [-0.99, 10]; every sign change is a bracket that is
 * refined by Newton with bisection fallback. With several sign changes (non-conventional flows
 * have several roots) the root closest to 0 is returned. Two roots inside one grid cell are
 * not detected. Returns null without both a positive and a negative flow, or without a root in range.
 */
export function irr(cashflows: number[]): number | null {
  if (cashflows.length < 2 || cashflows.some((c) => !Number.isFinite(c))) return null;
  if (!cashflows.some((c) => c > 0) || !cashflows.some((c) => c < 0)) return null;
  const steps = Math.round((UPPER - LOWER) / SCAN_STEP);
  let best: number | null = null;
  let prevRate = LOWER;
  let prevF = npv(LOWER, cashflows);
  if (prevF === 0) best = LOWER;
  for (let k = 1; k <= steps; k++) {
    const rate = LOWER + k * SCAN_STEP;
    const f = npv(rate, cashflows);
    let root: number | null = null;
    if (f === 0) root = rate;
    else if (prevF !== 0 && Math.sign(f) !== Math.sign(prevF))
      root = refine(cashflows, prevRate, rate);
    if (root !== null && (best === null || Math.abs(root) < Math.abs(best))) best = root;
    prevRate = rate;
    prevF = f;
  }
  return best;
}

/** Sum of positive flows divided by the sum of negative flows (absolute); null without any outflow. */
export function equityMultiple(cashflows: number[]): number | null {
  let inflow = 0;
  let outflow = 0;
  for (const c of cashflows) {
    if (c > 0) inflow += c;
    else outflow -= c;
  }
  return outflow > 0 ? inflow / outflow : null;
}
