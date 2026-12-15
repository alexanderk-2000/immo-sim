import Anthropic from '@anthropic-ai/sdk';
import { betaZodOutputFormat } from '@anthropic-ai/sdk/helpers/beta/zod';
import type { BetaContentBlockParam } from '@anthropic-ai/sdk/resources/beta/messages/messages';
import { postProcessModel } from '@/lib/twin/geometry';
import { mockFloorPlan } from '@/lib/twin/mock';
import {
  fileRefId,
  floorPlanModelSchema,
  fromLlmOutput,
  llmFloorPlanSchema,
  type FloorPlanModel,
  type UploadedFileRef,
} from '@/lib/twin/model';
import { TWIN_MODEL, TWIN_SYSTEM_PROMPT, buildUserText } from '@/lib/twin/prompt';
import type { AnalyzeEvent } from '@/lib/twin/api-types';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 300;

const MAX_FILES = 6;
const MAX_BYTES = 4 * 1024 * 1024;
const IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/gif', 'image/webp'] as const;
type ImageType = (typeof IMAGE_TYPES)[number];

const jsonError = (status: number, error: string) => Response.json({ error }, { status });

/** JSON schema of the structured output, without the SDK's auto-parse (we validate ourselves). */
const OUTPUT_FORMAT = {
  type: 'json_schema' as const,
  schema: betaZodOutputFormat(llmFloorPlanSchema).schema,
};

/**
 * POST multipart/form-data with fields `plans` (Grundrisse: PDF/JPG/PNG/WebP) and `photos`
 * (JPG/PNG/WebP), at most 6 files in total, each ≤ 4 MB. Responds with NDJSON events
 * (`AnalyzeEvent`): status/progress lines, then one `result` (FloorPlanModel) or `error` line.
 * Validation errors and a missing API key are returned as plain JSON with an HTTP error status.
 */
export async function POST(req: Request) {
  let form: FormData;
  try {
    form = await req.formData();
  } catch {
    return jsonError(400, 'Erwartet multipart/form-data mit Dateien in „plans“ und „photos“.');
  }
  const entries = [
    ...form.getAll('plans').map((f) => ({ f, role: 'plan' as const })),
    ...form.getAll('photos').map((f) => ({ f, role: 'photo' as const })),
  ];
  const files = entries.filter(
    (e): e is { f: File; role: 'plan' | 'photo' } => e.f instanceof File,
  );
  if (!files.some((e) => e.role === 'plan')) {
    return jsonError(400, 'Bitte mindestens einen Grundriss hochladen.');
  }
  if (files.length > MAX_FILES) {
    return jsonError(
      400,
      `Höchstens ${MAX_FILES} Dateien pro Analyse (erhalten: ${files.length}).`,
    );
  }
  for (const { f, role } of files) {
    if (f.size > MAX_BYTES) return jsonError(413, `„${f.name}“ ist größer als 4 MB.`);
    const okImage = (IMAGE_TYPES as readonly string[]).includes(f.type);
    const okPdf = role === 'plan' && f.type === 'application/pdf';
    if (!okImage && !okPdf) {
      return jsonError(
        415,
        `„${f.name}“: Dateityp ${f.type || 'unbekannt'} nicht unterstützt (Grundrisse: PDF/JPG/PNG, Fotos: JPG/PNG).`,
      );
    }
  }

  if (!process.env.ANTHROPIC_API_KEY) {
    return jsonError(
      503,
      'Die KI-Analyse ist nicht konfiguriert: Umgebungsvariable ANTHROPIC_API_KEY fehlt auf dem Server.',
    );
  }

  const refs: UploadedFileRef[] = files.map(({ f, role }, i) => ({
    id: fileRefId(role, i),
    fileName: f.name,
    role,
  }));

  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const send = (e: AnalyzeEvent) =>
        controller.enqueue(encoder.encode(JSON.stringify(e) + '\n'));
      try {
        const model =
          process.env.TWIN_MOCK === '1'
            ? await runMock(refs, send)
            : await runClaude(
                files.map((e) => e.f),
                refs,
                send,
                req.signal,
              );
        send({ type: 'result', model });
      } catch (err) {
        send({ type: 'error', message: describeError(err) });
      } finally {
        controller.close();
      }
    },
  });
  return new Response(stream, {
    headers: { 'Content-Type': 'application/x-ndjson; charset=utf-8', 'Cache-Control': 'no-store' },
  });
}

async function runMock(refs: UploadedFileRef[], send: (e: AnalyzeEvent) => void) {
  send({ type: 'status', message: 'Mock-Modus: erzeuge Beispielmodell …' });
  await new Promise((r) => setTimeout(r, 400));
  return postProcessModel(mockFloorPlan(refs));
}

async function runClaude(
  files: File[],
  refs: UploadedFileRef[],
  send: (e: AnalyzeEvent) => void,
  signal: AbortSignal,
): Promise<FloorPlanModel> {
  const content: BetaContentBlockParam[] = [];
  for (const [i, f] of files.entries()) {
    const ref = refs[i]!;
    const data = Buffer.from(await f.arrayBuffer()).toString('base64');
    content.push({
      type: 'text',
      text: `fileId "${ref.id}" (${ref.role === 'plan' ? 'Grundriss' : 'Foto'}): ${ref.fileName}`,
    });
    if (f.type === 'application/pdf') {
      content.push({
        type: 'document',
        source: { type: 'base64', media_type: 'application/pdf', data },
        title: ref.fileName,
      });
    } else {
      content.push({
        type: 'image',
        source: { type: 'base64', media_type: f.type as ImageType, data },
      });
    }
  }
  content.push({ type: 'text', text: buildUserText(refs) });

  send({ type: 'status', message: 'Grundriss wird analysiert (das kann einige Minuten dauern) …' });
  const client = new Anthropic();
  const stream = client.beta.messages.stream(
    {
      model: TWIN_MODEL,
      max_tokens: 32000,
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default',
      system: TWIN_SYSTEM_PROMPT,
      output_config: { effort: 'high', format: OUTPUT_FORMAT },
      messages: [{ role: 'user', content }],
    },
    { signal },
  );
  let chars = 0;
  let lastSent = 0;
  stream.on('text', (delta) => {
    chars += delta.length;
    if (chars - lastSent > 400) {
      lastSent = chars;
      send({ type: 'progress', outputChars: chars });
    }
  });
  const msg = await stream.finalMessage();

  if (msg.stop_reason === 'refusal') {
    throw new UserFacingError(
      'Die Analyse wurde vom Modell abgelehnt' +
        (msg.stop_details?.explanation ? `: ${msg.stop_details.explanation}` : '.'),
    );
  }
  if (msg.stop_reason === 'max_tokens') {
    throw new UserFacingError(
      'Die Antwort wurde wegen der Längenbegrenzung abgeschnitten. Bitte weniger Dateien oder nur ein Geschoss hochladen.',
    );
  }
  const text = msg.content
    .filter((b) => b.type === 'text')
    .map((b) => b.text)
    .join('');
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new UserFacingError('Die Modellantwort war kein gültiges JSON.');
  }
  const parsed = llmFloorPlanSchema.safeParse(raw);
  if (!parsed.success) {
    throw new UserFacingError(
      `Die Modellantwort passt nicht zum Schema: ${parsed.error.issues[0]?.message ?? ''}`,
    );
  }
  if (parsed.data.levels.length === 0) {
    parsed.data.levels.push({ id: 'L0', name: 'Geschoss', elevation: 0, height: 2.75 });
    parsed.data.warnings.push('Keine Geschossangabe erkannt – 2,75 m Geschosshöhe angenommen.');
  }
  const model = postProcessModel(fromLlmOutput(parsed.data, refs, msg.model));
  const fellBack = msg.content.some((b) => b.type === 'fallback');
  if (fellBack)
    model.meta.warnings.push(`Analyse wurde vom Ersatzmodell ${msg.model} durchgeführt.`);
  return floorPlanModelSchema.parse(model);
}

class UserFacingError extends Error {}

function describeError(err: unknown): string {
  if (err instanceof UserFacingError) return err.message;
  if (err instanceof Anthropic.AuthenticationError) return 'Der API-Schlüssel wurde abgelehnt.';
  if (err instanceof Anthropic.RateLimitError)
    return 'Rate-Limit erreicht – bitte später erneut versuchen.';
  if (err instanceof Anthropic.APIUserAbortError) return 'Analyse abgebrochen.';
  if (err instanceof Anthropic.APIError)
    return `Fehler der Claude API (${err.status ?? '?'}): ${err.message}`;
  console.error('floorplan/analyze failed', err);
  return 'Unerwarteter Fehler bei der Analyse.';
}
