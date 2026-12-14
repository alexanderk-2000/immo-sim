import type { FloorPlanModel } from './model';

/** NDJSON events streamed by POST /api/floorplan/analyze. */
export type AnalyzeEvent =
  | { type: 'status'; message: string }
  | { type: 'progress'; outputChars: number }
  | { type: 'result'; model: FloorPlanModel }
  | { type: 'error'; message: string };
