import { toFile } from '@anthropic-ai/sdk';
import { NextResponse } from 'next/server';
import type { UploadResponse } from '@/lib/extraction/api-types';
import {
  MAX_UPLOAD_BYTES,
  TOO_LARGE_MESSAGE,
  UNSUPPORTED_TYPE_MESSAGE,
  detectMime,
} from '@/lib/extraction/limits';
import {
  anthropicErrorResponse,
  getClient,
  isMockMode,
  jsonError,
} from '@/lib/extraction/server';

export const runtime = 'nodejs';
export const maxDuration = 60;

/** Uploaded files expire after 24 h at Anthropic (enough for review; no long-term retention). */
const EXPIRES_IN_SECONDS = 24 * 60 * 60;

/** POST multipart/form-data with exactly one field `file`. */
export async function POST(req: Request) {
  const declared = Number(req.headers.get('content-length') ?? 0);
  if (declared > MAX_UPLOAD_BYTES + 64 * 1024) return jsonError(413, TOO_LARGE_MESSAGE);

  let form: FormData;
  try {
    form = await req.formData();
  } catch {
    return jsonError(400, 'Ungültige Anfrage: multipart/form-data mit Feld „file“ erwartet.');
  }
  const file = form.get('file');
  if (!(file instanceof File)) return jsonError(400, 'Feld „file“ fehlt.');
  if (file.size === 0) return jsonError(400, 'Die Datei ist leer.');
  if (file.size > MAX_UPLOAD_BYTES) return jsonError(413, TOO_LARGE_MESSAGE);
  const mimeType = detectMime(file.name, file.type);
  if (!mimeType) return jsonError(415, UNSUPPORTED_TYPE_MESSAGE);

  if (isMockMode()) {
    const body: UploadResponse = {
      fileId: `demo-${Math.random().toString(36).slice(2, 10)}`,
      name: file.name,
      mimeType,
      size: file.size,
    };
    return NextResponse.json(body);
  }

  const client = getClient();
  if (client instanceof NextResponse) return client;
  try {
    const uploaded = await client.files.upload({
      file: await toFile(file, file.name, { type: mimeType }),
      expires_in_seconds: EXPIRES_IN_SECONDS,
    });
    const body: UploadResponse = {
      fileId: uploaded.id,
      name: file.name,
      mimeType,
      size: file.size,
    };
    return NextResponse.json(body);
  } catch (err) {
    return anthropicErrorResponse(err);
  }
}
