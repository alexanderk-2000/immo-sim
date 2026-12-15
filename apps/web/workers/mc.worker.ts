import {
  runMonteCarlo,
  tornadoAnalysis,
  type MonteCarloResult,
  type ScenarioInput,
  type MonteCarloSummary,
} from '@immo-sim/engine';

type TornadoItem = MonteCarloSummary['tornado'][number];

export interface McWorkerRequest {
  id: number;
  /** Already validated (scenarioInputSchema) scenario. */
  input: ScenarioInput;
  paths: number;
  seed: number;
  pathRange: [number, number];
  /** Also compute the deterministic one-at-a-time tornado (one worker per run). */
  tornado?: boolean;
}

export type McWorkerResponse =
  | { id: number; type: 'progress'; done: number; total: number }
  | { id: number; type: 'done'; result: MonteCarloResult; tornado?: TornadoItem[]; ms: number }
  | { id: number; type: 'error'; message: string };

/** Minimal typing of the dedicated worker scope (the app's tsconfig uses the DOM lib, not WebWorker). */
const scope = self as unknown as {
  onmessage: ((e: MessageEvent<McWorkerRequest>) => void) | null;
  postMessage(message: unknown, transfer: Transferable[]): void;
};

/** All typed arrays of a result, transferred instead of copied. */
function transferables(r: MonteCarloResult): Transferable[] {
  const out: Transferable[] = [
    r.netWorth.buffer,
    r.outstandingDebt.buffer,
    r.cumulativeLiquidity.buffer,
    r.cashFlowAfterTax.buffer,
    r.dscr.buffer,
    r.marketValue.buffer,
    r.terminalWealthProperty.buffer,
    r.terminalWealthEtf.buffer,
    r.irrAfterTax.buffer,
    r.minCumulativeLiquidity.buffer,
    r.exitYear.buffer,
  ];
  for (const v of Object.values(r.inputs)) out.push(v.buffer);
  return out;
}

scope.onmessage = (e: MessageEvent<McWorkerRequest>) => {
  const req = e.data;
  const post = (msg: McWorkerResponse, transfer: Transferable[] = []) =>
    scope.postMessage(msg, transfer);
  try {
    const t0 = performance.now();
    const result = runMonteCarlo(req.input, {
      paths: req.paths,
      seed: req.seed,
      pathRange: req.pathRange,
      progressEvery: 100,
      onProgress: (done, total) => post({ id: req.id, type: 'progress', done, total }),
    });
    const tornado = req.tornado ? tornadoAnalysis(req.input) : undefined;
    const ms = performance.now() - t0;
    post(
      { id: req.id, type: 'done', result, ms, ...(tornado ? { tornado } : {}) },
      transferables(result),
    );
  } catch (err) {
    post({ id: req.id, type: 'error', message: err instanceof Error ? err.message : String(err) });
  }
};
