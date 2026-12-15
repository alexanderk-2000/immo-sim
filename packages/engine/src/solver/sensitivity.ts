import { parseScenario, type ScenarioInput } from '../schema/input';
import type { SolverCriterion } from './criteria';
import type { FinancingMode } from './price';
import {
  solveMaxPrice,
  type MaxPrice,
  type McRunner,
  type SolveResult,
  type SolverWarning,
} from './solve';

export interface ScenarioShift {
  /** Interest rate shift (decimal, +0.01 = +1 pp). */
  rate?: number;
  /** Market-rent growth shift (decimal per year). */
  rentGrowth?: number;
  /** Relative change of the exit value (+0.1 = +10 %). */
  exitMultiple?: number;
}

const clampRate = (r: number) => Math.min(0.2, Math.max(0, r));

/**
 * Applies a sensitivity shift:
 * - rate: every tranche rate, the fixed follow-up rate (mode 'fixed') and the model interest rate
 *   (processes.interestRate.initial and .longRunMean, which also drive the follow-up rate in mode 'model').
 *   Loan rates are clamped to [0, 20 %].
 * - rentGrowth: processes.marketRent.realSpread (nominal market-rent growth = inflation + real spread, in the
 *   deterministic case as well as in every MC path).
 * - exitMultiple: valuation 'multiple' → multiple × (1 + x); valuation 'growth' → annualAppreciation such that
 *   the value at the exit year changes by (1 + x): (1 + g′) = (1 + g)(1 + x)^(1/T), T = holding period (or the
 *   horizon for holdingPeriod 'optimal'; then exact only for an exit at the horizon).
 * Pure.
 */
export function shiftScenario(input: ScenarioInput, shift: ScenarioShift): ScenarioInput {
  const dr = shift.rate ?? 0;
  const dg = shift.rentGrowth ?? 0;
  const dx = shift.exitMultiple ?? 0;
  let next: ScenarioInput = input;
  if (dr !== 0) {
    const ir = input.simulation.processes.interestRate;
    next = {
      ...next,
      financing: {
        ...next.financing,
        tranches: next.financing.tranches.map((t) => ({
          ...t,
          interestRate: clampRate(t.interestRate + dr),
        })),
        followUp:
          next.financing.followUp.mode === 'fixed'
            ? { mode: 'fixed', interestRate: clampRate(next.financing.followUp.interestRate + dr) }
            : next.financing.followUp,
      },
      simulation: {
        ...next.simulation,
        processes: {
          ...next.simulation.processes,
          interestRate: { ...ir, initial: ir.initial + dr, longRunMean: ir.longRunMean + dr },
        },
      },
    };
  }
  if (dg !== 0) {
    const mr = next.simulation.processes.marketRent;
    next = {
      ...next,
      simulation: {
        ...next.simulation,
        processes: {
          ...next.simulation.processes,
          marketRent: { ...mr, realSpread: mr.realSpread + dg },
        },
      },
    };
  }
  if (dx !== 0) {
    const v = next.exit.valuation;
    const T =
      next.exit.holdingPeriod === 'optimal'
        ? next.simulation.horizonYears
        : next.exit.holdingPeriod;
    next = {
      ...next,
      exit: {
        ...next.exit,
        valuation:
          v.mode === 'multiple'
            ? { mode: 'multiple', multiple: v.multiple * (1 + dx) }
            : {
                mode: 'growth',
                annualAppreciation: (1 + v.annualAppreciation) * (1 + dx) ** (1 / T) - 1,
              },
      },
    };
  }
  return next;
}

export interface SensitivityOptions {
  /** Interest rate shifts (default −1 pp, 0, +1 pp). */
  rates?: number[];
  /** Market-rent growth shifts (default −1 pp, 0, +1 pp). */
  rentGrowth?: number[];
  /** Relative exit value shifts (default −10 %, 0, +10 %). */
  exitMultiple?: number[];
  /** MC paths per evaluation (default 500). */
  paths?: number;
  seed?: number;
  tolerance?: number;
  financing?: FinancingMode;
  method?: 'bisection' | 'interpolation';
  runMc?: McRunner;
  /** Called after every finished cell. */
  onProgress?: (p: { done: number; total: number; evaluations: number }) => void;
  now?: () => number;
}

export interface SensitivityCell {
  rate: number;
  rentGrowth: number;
  exitMultiple: number;
  maxPrice: MaxPrice;
  bindingIndex: number | null;
  evaluations: number;
}

export interface SensitivityTable {
  rates: number[];
  rentGrowth: number[];
  exitMultiple: number[];
  /** cells[e][r][g]: exit level e, rate level r (rows), rent-growth level g (columns). */
  cells: SensitivityCell[][][];
  evaluations: number;
  warnings: (SolverWarning & { cell: [number, number, number] })[];
  runtimeMs: number;
}

/** Per-criterion brackets around the reference (centre) result; the solver widens them if needed. */
function bracketsAround(ref: SolveResult): ({ lo: number; hi: number } | undefined)[] {
  return ref.maxPriceByCriterion.map((c) =>
    typeof c.maxPrice === 'number' && c.maxPrice > 0 && !c.lowerBoundOnly
      ? { lo: 0.75 * c.maxPrice, hi: 1.35 * c.maxPrice }
      : undefined,
  );
}

/**
 * Grid of maximum prices: interest rate × rent growth for every exit-value level. Every cell uses the same seed
 * and path count (CRN), so differences between cells are not MC noise. The cells are solved centre-first; the
 * other cells start from a bracket around the centre result.
 */
export function sensitivityTable(
  rawInput: ScenarioInput | unknown,
  criteria: SolverCriterion[],
  opts: SensitivityOptions = {},
): SensitivityTable {
  const now = opts.now ?? (() => (globalThis.performance ? globalThis.performance.now() : 0));
  const t0 = now();
  const input = parseScenario(rawInput);
  const rates = opts.rates ?? [-0.01, 0, 0.01];
  const rentGrowth = opts.rentGrowth ?? [-0.01, 0, 0.01];
  const exitMultiple = opts.exitMultiple ?? [-0.1, 0, 0.1];
  const total = rates.length * rentGrowth.length * exitMultiple.length;
  const solveOpts = {
    paths: opts.paths ?? 500,
    seed: opts.seed ?? input.simulation.seed,
    tolerance: opts.tolerance ?? 500,
    financing: opts.financing ?? 'keepLtv',
    ...(opts.method ? { method: opts.method } : {}),
    ...(opts.runMc ? { runMc: opts.runMc } : {}),
  };

  let evaluations = 0;
  let done = 0;
  const warnings: SensitivityTable['warnings'] = [];
  const solveCell = (e: number, r: number, g: number, ref: SolveResult | null): SolveResult => {
    const shifted = shiftScenario(input, {
      rate: rates[r]!,
      rentGrowth: rentGrowth[g]!,
      exitMultiple: exitMultiple[e]!,
    });
    const res = solveMaxPrice(shifted, criteria, {
      ...solveOpts,
      overallOnly: true,
      ...(ref ? { brackets: bracketsAround(ref) } : {}),
    });
    evaluations += res.evaluations;
    for (const w of res.warnings) warnings.push({ ...w, cell: [e, r, g] });
    opts.onProgress?.({ done: ++done, total, evaluations });
    return res;
  };

  const ce = exitMultiple.indexOf(0);
  const cr = rates.indexOf(0);
  const cg = rentGrowth.indexOf(0);
  const centre = ce >= 0 && cr >= 0 && cg >= 0 ? solveCell(ce, cr, cg, null) : null;

  const cells: SensitivityCell[][][] = exitMultiple.map((_, e) =>
    rates.map((_r, r) =>
      rentGrowth.map((_g, g) => {
        const res =
          centre && e === ce && r === cr && g === cg ? centre : solveCell(e, r, g, centre);
        return {
          rate: rates[r]!,
          rentGrowth: rentGrowth[g]!,
          exitMultiple: exitMultiple[e]!,
          maxPrice: res.maxPrice,
          bindingIndex: res.bindingIndex,
          evaluations: res.evaluations,
        };
      }),
    ),
  );
  return { rates, rentGrowth, exitMultiple, cells, evaluations, warnings, runtimeMs: now() - t0 };
}
