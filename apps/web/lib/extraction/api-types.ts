import type { Extraction } from './schema';

export interface UploadResponse {
  fileId: string;
  name: string;
  mimeType: string;
  size: number;
}

export interface ExtractRequest {
  files: { fileId: string; name: string; mimeType: string; size?: number }[];
  hints?: string;
  /** Reference year for component ages (default: current year). */
  referenceYear?: number;
}

export interface ExtractResponse {
  result: Extraction;
  /** True for the canned DATAROOM_MOCK result. */
  demo: boolean;
  model: string;
  /** Set when a refusal fallback model produced the answer. */
  servedByFallback?: boolean;
  usage?: { inputTokens: number; outputTokens: number };
}

export interface ApiErrorBody {
  error: string;
  code?: string;
}
