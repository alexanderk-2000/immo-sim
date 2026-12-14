/** Lower-triangular L with L·Lᵀ = m. Throws if m is not square, symmetric and positive definite. */
export function cholesky(m: number[][]): number[][] {
  const n = m.length;
  assertSquare(m);
  const symTol = 1e-12;
  for (let i = 0; i < n; i++) {
    for (let j = 0; j < i; j++) {
      if (Math.abs(m[i]![j]! - m[j]![i]!) > symTol)
        throw new Error('cholesky: matrix not symmetric');
    }
  }
  const l: number[][] = Array.from({ length: n }, () => new Array<number>(n).fill(0));
  for (let i = 0; i < n; i++) {
    const li = l[i]!;
    for (let j = 0; j <= i; j++) {
      const lj = l[j]!;
      let sum = m[i]![j]!;
      for (let k = 0; k < j; k++) sum -= li[k]! * lj[k]!;
      if (i === j) {
        if (!(sum > 1e-12)) throw new Error('cholesky: matrix not positive definite');
        li[i] = Math.sqrt(sum);
      } else {
        li[j] = sum / lj[j]!;
      }
    }
  }
  return l;
}

function assertSquare(m: number[][]): void {
  const n = m.length;
  if (n === 0 || m.some((row) => row.length !== n))
    throw new Error('matrix must be square and non-empty');
  if (m.some((row) => row.some((x) => !Number.isFinite(x))))
    throw new Error('matrix has non-finite entries');
}

export function isPositiveDefinite(m: number[][]): boolean {
  try {
    cholesky(m);
    return true;
  } catch {
    return false;
  }
}

/** Eigen-decomposition of a symmetric matrix by cyclic Jacobi rotations: m = V·diag(values)·Vᵀ. */
export function symmetricEigen(m: number[][]): { values: number[]; vectors: number[][] } {
  assertSquare(m);
  const n = m.length;
  const a = m.map((row) => [...row]);
  const v: number[][] = Array.from({ length: n }, (_, i) =>
    Array.from({ length: n }, (_, j) => (i === j ? 1 : 0)),
  );
  for (let sweep = 0; sweep < 100; sweep++) {
    let off = 0;
    for (let p = 0; p < n; p++) for (let q = p + 1; q < n; q++) off += a[p]![q]! ** 2;
    if (off < 1e-30) break;
    for (let p = 0; p < n; p++) {
      for (let q = p + 1; q < n; q++) {
        const apq = a[p]![q]!;
        if (Math.abs(apq) < 1e-300) continue;
        const theta = (a[q]![q]! - a[p]![p]!) / (2 * apq);
        const t = Math.sign(theta || 1) / (Math.abs(theta) + Math.sqrt(theta * theta + 1));
        const c = 1 / Math.sqrt(t * t + 1);
        const s = t * c;
        for (let k = 0; k < n; k++) {
          const akp = a[k]![p]!;
          const akq = a[k]![q]!;
          a[k]![p] = c * akp - s * akq;
          a[k]![q] = s * akp + c * akq;
        }
        for (let k = 0; k < n; k++) {
          const apk = a[p]![k]!;
          const aqk = a[q]![k]!;
          a[p]![k] = c * apk - s * aqk;
          a[q]![k] = s * apk + c * aqk;
        }
        for (let k = 0; k < n; k++) {
          const vkp = v[k]![p]!;
          const vkq = v[k]![q]!;
          v[k]![p] = c * vkp - s * vkq;
          v[k]![q] = s * vkp + c * vkq;
        }
      }
    }
  }
  return { values: a.map((row, i) => row[i]!), vectors: v };
}

function clipEigen(m: number[][], minEigenvalue: number): number[][] {
  const n = m.length;
  const { values, vectors } = symmetricEigen(m);
  const lambda = values.map((x) => Math.max(x, minEigenvalue));
  const out: number[][] = Array.from({ length: n }, () => new Array<number>(n).fill(0));
  for (let i = 0; i < n; i++) {
    for (let j = 0; j <= i; j++) {
      let s = 0;
      for (let k = 0; k < n; k++) s += vectors[i]![k]! * lambda[k]! * vectors[j]![k]!;
      out[i]![j] = s;
      out[j]![i] = s;
    }
  }
  return out;
}

/**
 * Nearest correlation matrix (Higham 2002, alternating projections with Dykstra's correction),
 * followed by an eigenvalue floor and diagonal rescaling so the result is strictly positive
 * definite (Cholesky-factorisable) with unit diagonal. PD inputs are returned unchanged (copied).
 */
export function nearestCorrelation(
  m: number[][],
  opts: { tolerance?: number; maxIterations?: number; minEigenvalue?: number } = {},
): number[][] {
  assertSquare(m);
  const n = m.length;
  const tol = opts.tolerance ?? 1e-10;
  const maxIter = opts.maxIterations ?? 1000;
  const minEig = opts.minEigenvalue ?? 1e-6;
  const sym = m.map((row, i) => row.map((x, j) => (x + m[j]![i]!) / 2));
  const unitDiag = sym.every((row, i) => row[i] === 1);
  if (unitDiag && isPositiveDefinite(sym)) return sym;

  let y = sym.map((row) => [...row]);
  let ds: number[][] = Array.from({ length: n }, () => new Array<number>(n).fill(0));
  for (let iter = 0; iter < maxIter; iter++) {
    const r = y.map((row, i) => row.map((x, j) => x - ds[i]![j]!));
    const x = clipEigen(r, 0);
    ds = x.map((row, i) => row.map((v, j) => v - r[i]![j]!));
    const yNext = x.map((row, i) => row.map((v, j) => (i === j ? 1 : v)));
    let diff = 0;
    let norm = 0;
    for (let i = 0; i < n; i++) {
      for (let j = 0; j < n; j++) {
        diff += (yNext[i]![j]! - y[i]![j]!) ** 2;
        norm += yNext[i]![j]! ** 2;
      }
    }
    y = yNext;
    if (Math.sqrt(diff / norm) < tol) break;
  }
  // Higham's limit is only positive semi-definite; lift the spectrum and restore the unit diagonal.
  const lifted = clipEigen(y, minEig);
  const d = lifted.map((row, i) => 1 / Math.sqrt(row[i]!));
  return lifted.map((row, i) => row.map((x, j) => (i === j ? 1 : x * d[i]! * d[j]!)));
}
