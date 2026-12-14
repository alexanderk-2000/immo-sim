/**
 * Monte Carlo statistics. Pure functions on Float64Array.
 * Path-major layout: idx = p * years + t. NaN values are ignored throughout
 * (and reported as `nanCount` where a count is returned).
 */

export const DEFAULT_FAN_QUANTILES = [0.05, 0.25, 0.5, 0.75, 0.95];

/** Copy of the non-NaN values, sorted ascending. */
function sortedFinite(values: Float64Array): Float64Array {
  let n = 0;
  for (let i = 0; i < values.length; i++) if (!Number.isNaN(values[i]!)) n++;
  const out = new Float64Array(n);
  let k = 0;
  for (let i = 0; i < values.length; i++) {
    const v = values[i]!;
    if (!Number.isNaN(v)) out[k++] = v;
  }
  return out.sort();
}

/** Quantile of an ascending-sorted array, linear interpolation (R type 7). Empty → NaN. */
export function quantile(sorted: Float64Array, q: number): number {
  const n = sorted.length;
  if (n === 0) return Number.NaN;
  const qc = q <= 0 ? 0 : q >= 1 ? 1 : q;
  const h = (n - 1) * qc;
  const lo = Math.floor(h);
  const hi = Math.min(lo + 1, n - 1);
  const a = sorted[lo]!;
  return a + (h - lo) * (sorted[hi]! - a);
}

/** Several quantiles; copies and sorts once (NaN dropped). */
export function quantiles(values: Float64Array, qs: number[]): number[] {
  const s = sortedFinite(values);
  return qs.map((q) => quantile(s, q));
}

export interface FanChart {
  quantiles: number[];
  /** series[i][t] = qs[i]-quantile across paths in year t. */
  series: number[][];
  /** mean[t] across paths (NaN ignored). */
  mean: number[];
}

export function fanChart(
  data: Float64Array,
  paths: number,
  years: number,
  qs: number[] = DEFAULT_FAN_QUANTILES,
): FanChart {
  const series = qs.map(() => new Array<number>(years).fill(Number.NaN));
  const mean = new Array<number>(years).fill(Number.NaN);
  const col = new Float64Array(paths);
  for (let t = 0; t < years; t++) {
    let n = 0;
    let sum = 0;
    for (let p = 0; p < paths; p++) {
      const v = data[p * years + t]!;
      if (Number.isNaN(v)) continue;
      col[n++] = v;
      sum += v;
    }
    if (n === 0) continue;
    const sorted = col.subarray(0, n).sort();
    mean[t] = sum / n;
    for (let i = 0; i < qs.length; i++) series[i]![t] = quantile(sorted, qs[i]!);
  }
  return { quantiles: [...qs], series, mean };
}

export interface Histogram {
  /** bins + 1 edges. */
  edges: number[];
  counts: number[];
  nanCount: number;
  /** Finite values outside [min, max] when explicit bounds were given. */
  outOfRange: number;
}

/**
 * Histogram. Default bin count: Freedman–Diaconis (width = 2·IQR·n^(-1/3)),
 * clamped to 10–60 (10 when IQR = 0). Last bin is closed on the right.
 * Values outside explicit min/max are not counted (see `outOfRange`).
 */
export function histogram(
  values: Float64Array,
  opts: { bins?: number; min?: number; max?: number } = {},
): Histogram {
  const s = sortedFinite(values);
  const n = s.length;
  const nanCount = values.length - n;
  const min = opts.min ?? (n > 0 ? s[0]! : 0);
  let max = opts.max ?? (n > 0 ? s[n - 1]! : 1);
  if (max <= min) max = min + 1;

  let bins = opts.bins;
  if (bins === undefined) {
    const iqr = n > 0 ? quantile(s, 0.75) - quantile(s, 0.25) : 0;
    const width = 2 * iqr * Math.cbrt(1 / Math.max(n, 1));
    bins = width > 0 ? Math.ceil((max - min) / width) : 10;
    bins = Math.min(60, Math.max(10, bins));
  }
  bins = Math.max(1, Math.floor(bins));

  const step = (max - min) / bins;
  const edges = new Array<number>(bins + 1);
  for (let i = 0; i <= bins; i++) edges[i] = min + i * step;
  edges[bins] = max;
  const counts = new Array<number>(bins).fill(0);
  let outOfRange = 0;
  for (let i = 0; i < n; i++) {
    const v = s[i]!;
    if (v < min || v > max) {
      outOfRange++;
      continue;
    }
    const b = Math.min(bins - 1, Math.floor((v - min) / step));
    counts[b]!++;
  }
  return { edges, counts, nanCount, outOfRange };
}

/** Share of non-NaN values satisfying predicate; NaN if there are none. */
export function probability(values: Float64Array, predicate: (v: number) => boolean): number {
  let n = 0;
  let hit = 0;
  for (let i = 0; i < values.length; i++) {
    const v = values[i]!;
    if (Number.isNaN(v)) continue;
    n++;
    if (predicate(v)) hit++;
  }
  return n === 0 ? Number.NaN : hit / n;
}

export function probBelow(values: Float64Array, threshold: number): number {
  return probability(values, (v) => v < threshold);
}

/** Per-year probability across paths, e.g. P(DSCR < 1). NaN entries ignored. */
export function probPerYear(
  data: Float64Array,
  paths: number,
  years: number,
  predicate: (v: number) => boolean,
): number[] {
  const n = new Float64Array(years);
  const hit = new Float64Array(years);
  for (let p = 0; p < paths; p++) {
    const base = p * years;
    for (let t = 0; t < years; t++) {
      const v = data[base + t]!;
      if (Number.isNaN(v)) continue;
      n[t]!++;
      if (predicate(v)) hit[t]!++;
    }
  }
  return Array.from(hit, (h, t) => (n[t]! === 0 ? Number.NaN : h / n[t]!));
}

/** Min over years per path (NaN ignored; all-NaN path → NaN). */
export function pathwiseMin(data: Float64Array, paths: number, years: number): Float64Array {
  const out = new Float64Array(paths);
  for (let p = 0; p < paths; p++) {
    let m = Number.POSITIVE_INFINITY;
    for (let t = 0; t < years; t++) {
      const v = data[p * years + t]!;
      if (v < m) m = v;
    }
    out[p] = m === Number.POSITIVE_INFINITY ? Number.NaN : m;
  }
  return out;
}

export interface Summary {
  mean: number;
  sd: number;
  min: number;
  max: number;
  p5: number;
  p10: number;
  p25: number;
  p50: number;
  p75: number;
  p90: number;
  p95: number;
  n: number;
  nanCount: number;
}

/** Descriptive statistics; sd is the sample standard deviation (n − 1). */
export function summary(values: Float64Array): Summary {
  const s = sortedFinite(values);
  const n = s.length;
  let sum = 0;
  for (let i = 0; i < n; i++) sum += s[i]!;
  const mean = n > 0 ? sum / n : Number.NaN;
  let ss = 0;
  for (let i = 0; i < n; i++) ss += (s[i]! - mean) ** 2;
  const sd = n > 1 ? Math.sqrt(ss / (n - 1)) : n === 1 ? 0 : Number.NaN;
  return {
    mean,
    sd,
    min: n > 0 ? s[0]! : Number.NaN,
    max: n > 0 ? s[n - 1]! : Number.NaN,
    p5: quantile(s, 0.05),
    p10: quantile(s, 0.1),
    p25: quantile(s, 0.25),
    p50: quantile(s, 0.5),
    p75: quantile(s, 0.75),
    p90: quantile(s, 0.9),
    p95: quantile(s, 0.95),
    n,
    nanCount: values.length - n,
  };
}

/**
 * Index of the path whose terminal value is closest to the q-quantile
 * (ties → lowest index; NaN skipped). −1 if no finite value.
 */
export function pathAtQuantile(terminal: Float64Array, q: number): number {
  const target = quantile(sortedFinite(terminal), q);
  if (Number.isNaN(target)) return -1;
  let best = -1;
  let bestDist = Number.POSITIVE_INFINITY;
  for (let i = 0; i < terminal.length; i++) {
    const v = terminal[i]!;
    if (Number.isNaN(v)) continue;
    const d = Math.abs(v - target);
    if (d < bestDist) {
      bestDist = d;
      best = i;
    }
  }
  return best;
}

export interface TornadoItem {
  label: string;
  low: number;
  high: number;
  deltaLow: number;
  deltaHigh: number;
  swing: number;
}

/** One-at-a-time sensitivity, sorted by swing |high − low| descending (stable). */
export function tornado(
  base: number,
  variants: { label: string; low: number; high: number }[],
): TornadoItem[] {
  return variants
    .map((v) => ({
      ...v,
      deltaLow: v.low - base,
      deltaHigh: v.high - base,
      swing: Math.abs(v.high - v.low),
    }))
    .sort((a, b) => b.swing - a.swing);
}

/** Average ranks (ties share the mean rank), 1-based. */
function ranks(x: Float64Array): Float64Array {
  const n = x.length;
  const idx = new Uint32Array(n);
  for (let i = 0; i < n; i++) idx[i] = i;
  idx.sort((a, b) => x[a]! - x[b]!);
  const r = new Float64Array(n);
  let i = 0;
  while (i < n) {
    let j = i;
    while (j + 1 < n && x[idx[j + 1]!]! === x[idx[i]!]!) j++;
    const avg = (i + j) / 2 + 1;
    for (let k = i; k <= j; k++) r[idx[k]!] = avg;
    i = j + 1;
  }
  return r;
}

/** Spearman rank correlation (Pearson on average ranks). Pairs with NaN dropped; constant → 0. */
export function spearman(x: Float64Array, y: Float64Array): number {
  const len = Math.min(x.length, y.length);
  let m = 0;
  for (let i = 0; i < len; i++) if (!Number.isNaN(x[i]!) && !Number.isNaN(y[i]!)) m++;
  const xs = new Float64Array(m);
  const ys = new Float64Array(m);
  let k = 0;
  for (let i = 0; i < len; i++) {
    if (Number.isNaN(x[i]!) || Number.isNaN(y[i]!)) continue;
    xs[k] = x[i]!;
    ys[k] = y[i]!;
    k++;
  }
  if (m < 2) return 0;
  const rx = ranks(xs);
  const ry = ranks(ys);
  const mean = (m + 1) / 2;
  let sxy = 0;
  let sxx = 0;
  let syy = 0;
  for (let i = 0; i < m; i++) {
    const a = rx[i]! - mean;
    const b = ry[i]! - mean;
    sxy += a * b;
    sxx += a * a;
    syy += b * b;
  }
  const den = Math.sqrt(sxx * syy);
  return den === 0 ? 0 : sxy / den;
}

export interface CorrelationRankItem {
  name: string;
  rho: number;
  /**
   * ρ² normalised to sum 100 % across inputs (0..1). APPROXIMATION: squared rank
   * correlations only add up to the explained variance for uncorrelated inputs and
   * a roughly monotone, additive response; it is a ranking aid, not a Sobol decomposition.
   */
  rSquaredShare: number;
}

/** Spearman ρ of each input vs. output, sorted by |ρ| descending. */
export function correlationRanking(
  inputs: Record<string, Float64Array>,
  output: Float64Array,
): CorrelationRankItem[] {
  const items = Object.entries(inputs).map(([name, v]) => ({ name, rho: spearman(v, output) }));
  const total = items.reduce((a, b) => a + b.rho * b.rho, 0);
  return items
    .map((i) => ({ ...i, rSquaredShare: total > 0 ? (i.rho * i.rho) / total : 0 }))
    .sort((a, b) => Math.abs(b.rho) - Math.abs(a.rho));
}
