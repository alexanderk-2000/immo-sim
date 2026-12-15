import type Anthropic from '@anthropic-ai/sdk';
import { NextResponse } from 'next/server';
import type { ExtractRequest, ExtractResponse } from '@/lib/extraction/api-types';
import {
  IMAGE_MIMES,
  MAX_FILES_PER_REQUEST,
  MAX_TOTAL_BYTES,
  PDF_MIME,
} from '@/lib/extraction/limits';
import { mockExtraction } from '@/lib/extraction/mock';
import { buildSystemPrompt, buildUserIntro } from '@/lib/extraction/prompt';
import { EXTRACTION_JSON_SCHEMA, normalizeExtraction } from '@/lib/extraction/schema';
import {
  MODEL,
  anthropicErrorResponse,
  getClient,
  isMockMode,
  jsonError,
} from '@/lib/extraction/server';

export const runtime = 'nodejs';
/** Long data rooms take minutes. Vercel Hobby caps functions at 300 s (Pro/Fluid: up to 800 s). */
export const maxDuration = 300;

type ContentBlock = Anthropic.Beta.BetaContentBlockParam;

function parseBody(raw: unknown): ExtractRequest | string {
  if (typeof raw !== 'object' || raw === null) return 'JSON-Body erwartet.';
  const body = raw as Partial<ExtractRequest>;
  if (!Array.isArray(body.files) || body.files.length === 0) return 'Keine Dateien übergeben.';
  if (body.files.length > MAX_FILES_PER_REQUEST)
    return `Höchstens ${MAX_FILES_PER_REQUEST} Dateien je Analyse.`;
  for (const f of body.files) {
    if (!f || typeof f.fileId !== 'string' || typeof f.name !== 'string')
      return 'Jede Datei braucht fileId und name.';
    if (f.mimeType !== PDF_MIME && !(IMAGE_MIMES as readonly string[]).includes(f.mimeType))
      return `Dateityp von „${f.name}“ nicht unterstützt (nur PDF, JPG, PNG, WebP).`;
  }
  const total = body.files.reduce((s, f) => s + (typeof f.size === 'number' ? f.size : 0), 0);
  if (total > MAX_TOTAL_BYTES)
    return 'Zusammen mehr als 32 MB – bitte in mehreren Durchläufen analysieren.';
  return {
    files: body.files,
    hints: typeof body.hints === 'string' ? body.hints.slice(0, 4000) : undefined,
    referenceYear:
      typeof body.referenceYear === 'number' && Number.isInteger(body.referenceYear)
        ? body.referenceYear
        : undefined,
  };
}

export async function POST(req: Request) {
  let raw: unknown;
  try {
    raw = await req.json();
  } catch {
    return jsonError(400, 'Ungültiges JSON.');
  }
  const parsed = parseBody(raw);
  if (typeof parsed === 'string') return jsonError(400, parsed);
  const { files, hints } = parsed;
  const referenceYear = parsed.referenceYear ?? new Date().getFullYear();

  if (isMockMode()) {
    const body: ExtractResponse = {
      result: mockExtraction(files.map((f) => f.name)),
      demo: true,
      model: 'demo',
    };
    return NextResponse.json(body);
  }

  const client = getClient();
  if (client instanceof NextResponse) return client;

  const content: ContentBlock[] = [
    {
      type: 'text',
      text: buildUserIntro(
        files.map((f) => f.name),
        hints,
      ),
    },
  ];
  for (const f of files) {
    if (f.mimeType === PDF_MIME) {
      content.push({
        type: 'document',
        source: { type: 'file', file_id: f.fileId },
        title: f.name,
      });
    } else {
      content.push({ type: 'text', text: `Bild: ${f.name}` });
      content.push({ type: 'image', source: { type: 'file', file_id: f.fileId } });
    }
  }

  try {
    const stream = client.beta.messages.stream({
      model: MODEL,
      max_tokens: 32_000,
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default',
      system: buildSystemPrompt(referenceYear),
      messages: [{ role: 'user', content }],
      output_config: {
        effort: 'high',
        format: { type: 'json_schema', schema: EXTRACTION_JSON_SCHEMA },
      },
    });
    const message = await stream.finalMessage();

    if (message.stop_reason === 'refusal') {
      const category = message.stop_details?.category ?? 'unbekannt';
      return jsonError(
        422,
        `Die Analyse wurde vom Modell abgelehnt (Kategorie: ${category}). Bitte Dokumente prüfen und erneut versuchen.`,
        { code: 'refusal' },
      );
    }
    if (message.stop_reason === 'max_tokens') {
      return jsonError(
        422,
        'Die Antwort wurde abgeschnitten (zu viele Dokumente). Bitte weniger Dateien je Durchlauf analysieren.',
        { code: 'max_tokens' },
      );
    }

    const text = message.content
      .filter((b): b is Anthropic.Beta.BetaTextBlock => b.type === 'text')
      .map((b) => b.text)
      .join('');
    let json: unknown;
    try {
      json = JSON.parse(text);
    } catch {
      return jsonError(502, 'Die Antwort des Modells war kein gültiges JSON.');
    }

    const servedByFallback = (message.usage.iterations ?? []).some(
      (it) => it.type === 'fallback_message',
    );
    const body: ExtractResponse = {
      result: normalizeExtraction(json),
      demo: false,
      model: message.model,
      servedByFallback,
      usage: {
        inputTokens:
          message.usage.input_tokens +
          (message.usage.cache_read_input_tokens ?? 0) +
          (message.usage.cache_creation_input_tokens ?? 0),
        outputTokens: message.usage.output_tokens,
      },
    };
    return NextResponse.json(body);
  } catch (err) {
    return anthropicErrorResponse(err);
  }
}
