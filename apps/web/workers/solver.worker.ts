import {
  sensitivityTable,
  solveMaxPrice,
  type FinancingMode,
  type ScenarioInputRaw,
  type SensitivityTable,
  type SolveResult,
  type SolverCriterion,
} from '@immo-sim/engine';

export interface SolverRequest {
  id: number;
  scenario: ScenarioInputRaw;
  criteria: SolverCriterion[];
  paths: number;
  financing: FinancingMode;
  /** Also compute the sensitivity table (with `sensitivityPaths`). */
  sensitivity: boolean;
  sensitivityPaths: number;
}

export type SolverMessage =
  | {
      type: 'progress';
      id: number;
      phase: 'solve';
      evaluations: number;
      price: number;
      criterionIndex: number;
    }
  | {
      type: 'progress';
      id: number;
      phase: 'sensitivity';
      done: number;
      total: number;
      evaluations: number;
    }
  | { type: 'solved'; id: number; result: SolveResult }
  | { type: 'sensitivity'; id: number; table: SensitivityTable }
  | { type: 'error'; id: number; message: string };

// Typed minimally: the app's tsconfig uses the DOM lib, which conflicts with the webworker lib.
const ctx = self as unknown as {
  postMessage(m: SolverMessage): void;
  onmessage: ((e: MessageEvent<SolverRequest>) => void) | null;
};
const post = (m: SolverMessage) => ctx.postMessage(m);

ctx.onmessage = (e: MessageEvent<SolverRequest>) => {
  const req = e.data;
  try {
    const result = solveMaxPrice(req.scenario, req.criteria, {
      paths: req.paths,
      financing: req.financing,
      onProgress: (p) =>
        post({
          type: 'progress',
          id: req.id,
          phase: 'solve',
          evaluations: p.evaluations,
          price: p.price,
          criterionIndex: p.criterionIndex,
        }),
    });
    post({ type: 'solved', id: req.id, result });
    if (req.sensitivity) {
      const table = sensitivityTable(req.scenario, req.criteria, {
        paths: req.sensitivityPaths,
        financing: req.financing,
        onProgress: (p) => post({ type: 'progress', id: req.id, phase: 'sensitivity', ...p }),
      });
      post({ type: 'sensitivity', id: req.id, table });
    }
  } catch (err) {
    post({ type: 'error', id: req.id, message: err instanceof Error ? err.message : String(err) });
  }
};
