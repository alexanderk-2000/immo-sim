import {
  mergeMonteCarlo,
  type MonteCarloResult,
  type ScenarioInput,
  type MonteCarloSummary,
} from '@immo-sim/engine';
import type { McWorkerRequest, McWorkerResponse } from '@/workers/mc.worker';

type TornadoItem = MonteCarloSummary['tornado'][number];

export interface McRunOptions {
  paths: number;
  seed: number;
  /** Cancels the run (workers are terminated, the promise rejects with an AbortError). */
  signal?: AbortSignal;
  /** Default min(navigator.hardwareConcurrency, 8). */
  workers?: number;
}

export interface McRunOutput {
  result: MonteCarloResult;
  tornado: TornadoItem[];
  /** Wall-clock time of the whole run incl. worker start-up and merging (ms). */
  ms: number;
  workers: number;
}

export const MAX_WORKERS = 8;
/** Below this many paths per worker the start-up overhead dominates. */
const MIN_PATHS_PER_WORKER = 250;

let pool: Worker[] = [];
let nextId = 1;

function createWorker(): Worker {
  return new Worker(new URL('../workers/mc.worker.ts', import.meta.url), { type: 'module' });
}

function getPool(n: number): Worker[] {
  while (pool.length < n) pool.push(createWorker());
  return pool.slice(0, n);
}

/** Terminates all pooled workers (e.g. on cancel or page unload). */
export function disposeMcWorkers(): void {
  for (const w of pool) w.terminate();
  pool = [];
}

/** Contiguous, near-equal shards [start, end) of `paths` for `n` workers. */
export function shardRanges(paths: number, n: number): [number, number][] {
  const out: [number, number][] = [];
  for (let i = 0; i < n; i++) {
    const start = Math.floor((paths * i) / n);
    const end = Math.floor((paths * (i + 1)) / n);
    if (end > start) out.push([start, end]);
  }
  return out;
}

export function defaultWorkerCount(paths: number): number {
  const hw =
    typeof navigator !== 'undefined' && navigator.hardwareConcurrency
      ? navigator.hardwareConcurrency
      : 4;
  return Math.max(1, Math.min(MAX_WORKERS, hw, Math.ceil(paths / MIN_PATHS_PER_WORKER)));
}

/**
 * Runs the Monte Carlo simulation sharded over Web Workers. Path indices stay global, so the merged result equals a
 * single-threaded `runMonteCarlo(input, { paths, seed })` (Common Random Numbers).
 */
export function runMonteCarloInWorkers(
  input: ScenarioInput,
  opts: McRunOptions,
  onProgress?: (done: number, total: number) => void,
): Promise<McRunOutput> {
  const t0 = performance.now();
  const n = Math.max(1, Math.min(MAX_WORKERS, opts.workers ?? defaultWorkerCount(opts.paths)));
  const ranges = shardRanges(opts.paths, n);
  const workers = getPool(ranges.length);
  return new Promise<McRunOutput>((resolve, reject) => {
    const done = new Array<number>(ranges.length).fill(0);
    const parts: MonteCarloResult[] = [];
    let tornado: TornadoItem[] = [];
    let remaining = ranges.length;
    let settled = false;
    const ids = ranges.map(() => nextId++);

    const cleanup = () => {
      workers.forEach((w) => {
        w.onmessage = null;
        w.onerror = null;
      });
      opts.signal?.removeEventListener('abort', onAbort);
    };
    const fail = (err: Error) => {
      if (settled) return;
      settled = true;
      cleanup();
      // A failed or cancelled run may leave workers busy: replace the pool.
      disposeMcWorkers();
      reject(err);
    };
    function onAbort() {
      fail(new DOMException('Simulation abgebrochen', 'AbortError'));
    }
    if (opts.signal?.aborted) {
      onAbort();
      return;
    }
    opts.signal?.addEventListener('abort', onAbort);

    workers.forEach((w, i) => {
      w.onerror = (e) => fail(new Error(e.message || 'Worker-Fehler'));
      w.onmessage = (e: MessageEvent<McWorkerResponse>) => {
        const msg = e.data;
        if (settled || msg.id !== ids[i]) return;
        if (msg.type === 'progress') {
          done[i] = msg.done;
          onProgress?.(
            done.reduce((a, b) => a + b, 0),
            opts.paths,
          );
        } else if (msg.type === 'error') {
          fail(new Error(msg.message));
        } else {
          parts.push(msg.result);
          if (msg.tornado) tornado = msg.tornado;
          if (--remaining === 0) {
            settled = true;
            cleanup();
            try {
              resolve({
                result: mergeMonteCarlo(parts),
                tornado,
                ms: performance.now() - t0,
                workers: ranges.length,
              });
            } catch (err) {
              reject(err instanceof Error ? err : new Error(String(err)));
            }
          }
        }
      };
      const req: McWorkerRequest = {
        id: ids[i]!,
        input,
        paths: opts.paths,
        seed: opts.seed,
        pathRange: ranges[i]!,
        tornado: i === 0,
      };
      w.postMessage(req);
    });
  });
}

/**
 * Starts the worker pool and runs a tiny job in each worker so that module loading and JIT warm-up are done before
 * the user starts the first real run. Results are discarded.
 */
export function warmUpMcWorkers(input: ScenarioInput, paths = 10_000): void {
  const n = defaultWorkerCount(paths);
  getPool(n).forEach((w) => {
    if (!w.onmessage) w.onmessage = () => {};
    const req: McWorkerRequest = {
      id: nextId++,
      input,
      paths: 60,
      seed: input.simulation.seed,
      pathRange: [0, 60],
    };
    w.postMessage(req);
  });
}
