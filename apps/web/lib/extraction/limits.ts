/** Shared limits for the data room (client + server). */

/** Vercel Functions reject request bodies above 4.5 MB; keep some headroom for multipart overhead. */
export const MAX_UPLOAD_BYTES = 4.4 * 1024 * 1024;
/** Messages API: max. 32 MB request size and 600 PDF pages per request. */
export const MAX_TOTAL_BYTES = 32 * 1024 * 1024;
export const MAX_PDF_PAGES_PER_REQUEST = 600;
export const MAX_FILES_PER_REQUEST = 100;
export const MAX_PARALLEL_UPLOADS = 3;

export const PDF_MIME = 'application/pdf';
export const IMAGE_MIMES = ['image/jpeg', 'image/png', 'image/webp'] as const;
export const ACCEPTED_MIMES = [PDF_MIME, ...IMAGE_MIMES] as const;
export const ACCEPT_ATTR =
  '.pdf,.jpg,.jpeg,.png,.webp,application/pdf,image/jpeg,image/png,image/webp';

const EXT_MIME: Record<string, string> = {
  pdf: PDF_MIME,
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
};

/** Browser MIME types are unreliable (empty for some files); fall back to the extension. */
export function detectMime(name: string, type: string): string | null {
  if ((ACCEPTED_MIMES as readonly string[]).includes(type)) return type;
  const ext = name.split('.').pop()?.toLowerCase() ?? '';
  return EXT_MIME[ext] ?? null;
}

export const formatBytes = (n: number): string =>
  n >= 1024 * 1024
    ? `${(n / 1024 / 1024).toLocaleString('de-DE', { maximumFractionDigits: 1 })} MB`
    : `${Math.max(1, Math.round(n / 1024)).toLocaleString('de-DE')} KB`;

export const TOO_LARGE_MESSAGE =
  'Datei ist größer als 4,5 MB (Upload-Grenze der Server-Funktion). Bitte PDF komprimieren ' +
  '(z. B. „Datei verkleinern“ im PDF-Programm) oder in mehrere Teile aufteilen.';

export const UNSUPPORTED_TYPE_MESSAGE =
  'Dateityp nicht unterstützt. Erlaubt sind PDF, JPG, PNG und WebP – Word-/Excel-Dateien bitte als PDF exportieren.';
