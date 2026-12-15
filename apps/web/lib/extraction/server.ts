import Anthropic from '@anthropic-ai/sdk';
import { NextResponse } from 'next/server';

export const MODEL = 'claude-opus-5-5';

export const isMockMode = () => process.env.DATAROOM_MOCK === '1';

export const NO_KEY_MESSAGE = 'ANTHROPIC_API_KEY ist nicht gesetzt';

export function jsonError(status: number, message: string, extra?: Record<string, unknown>) {
  return NextResponse.json({ error: message, ...extra }, { status });
}

/** Client or a 503 response when no API key is configured. */
export function getClient(): Anthropic | NextResponse {
  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (!apiKey) return jsonError(503, NO_KEY_MESSAGE, { code: 'no_api_key' });
  // Long PDF inputs: allow up to 10 min per request; the route's maxDuration caps it on Vercel.
  return new Anthropic({ apiKey, timeout: 10 * 60 * 1000, maxRetries: 2 });
}

/** Maps SDK errors to German JSON responses (most specific class first). */
export function anthropicErrorResponse(err: unknown): NextResponse {
  if (err instanceof Anthropic.AuthenticationError)
    return jsonError(502, 'Der API-Schlüssel wurde abgelehnt (ANTHROPIC_API_KEY prüfen).');
  if (err instanceof Anthropic.PermissionDeniedError)
    return jsonError(502, 'Der API-Schlüssel hat keine Berechtigung für diese Anfrage.');
  if (err instanceof Anthropic.NotFoundError)
    return jsonError(
      410,
      'Eine Datei wurde bei Anthropic nicht gefunden (abgelaufen oder gelöscht). Bitte erneut hochladen.',
    );
  if (err instanceof Anthropic.ContentTooLargeError)
    return jsonError(413, 'Anfrage zu groß (max. 32 MB bzw. 600 PDF-Seiten je Analyse).');
  if (err instanceof Anthropic.RateLimitError)
    return jsonError(429, 'Rate-Limit erreicht – bitte in einer Minute erneut versuchen.');
  if (err instanceof Anthropic.BadRequestError)
    return jsonError(400, `Anfrage abgelehnt: ${err.message}`);
  if (err instanceof Anthropic.OverloadedError || err instanceof Anthropic.InternalServerError)
    return jsonError(503, 'Die Claude API ist gerade überlastet – bitte später erneut versuchen.');
  if (err instanceof Anthropic.APIConnectionTimeoutError)
    return jsonError(504, 'Zeitüberschreitung bei der Analyse – bitte weniger Dateien je Lauf.');
  if (err instanceof Anthropic.APIConnectionError)
    return jsonError(502, 'Keine Verbindung zur Claude API.');
  if (err instanceof Anthropic.APIError)
    return jsonError(err.status ?? 500, `Fehler der Claude API: ${err.message}`);
  console.error('[dataroom]', err);
  return jsonError(500, 'Unerwarteter Serverfehler.');
}
