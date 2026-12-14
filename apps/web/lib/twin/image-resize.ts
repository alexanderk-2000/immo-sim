/**
 * Client-side downscaling of uploads. Claude resizes images above its vision limits anyway
 * (high-resolution tier for Claude 4.7+: long edge ≤ 2576 px, ≤ 4784 visual tokens of 28×28 px);
 * resizing beforehand keeps the upload under the 4 MB per-file limit without losing information.
 */
export const VISION_MAX_EDGE = 2576;
export const VISION_MAX_TOKENS = 4784;

/** Python-style round (ties to even), as the API uses. */
function roundHalfEven(v: number): number {
  const f = Math.floor(v);
  const d = v - f;
  if (d > 0.5) return f + 1;
  if (d < 0.5) return f;
  return f % 2 === 0 ? f : f + 1;
}

/** The size Claude would resize an image to (port of the documented algorithm). */
export function resizedSize(
  width: number,
  height: number,
  maxEdge = VISION_MAX_EDGE,
  maxTokens = VISION_MAX_TOKENS,
): [number, number] {
  const fits = (w: number, h: number) =>
    Math.ceil(w / 28) * 28 <= maxEdge &&
    Math.ceil(h / 28) * 28 <= maxEdge &&
    Math.ceil(w / 28) * Math.ceil(h / 28) <= maxTokens;
  if (fits(width, height)) return [width, height];
  if (height > width) {
    const [h, w] = resizedSize(height, width, maxEdge, maxTokens);
    return [w, h];
  }
  const aspect = width / height;
  let lo = 1;
  let hi = width;
  while (lo + 1 < hi) {
    const mid = Math.floor((lo + hi) / 2);
    if (fits(mid, Math.max(roundHalfEven(mid / aspect), 1))) lo = mid;
    else hi = mid;
  }
  return [lo, Math.max(roundHalfEven(lo / aspect), 1)];
}

export const MAX_UPLOAD_BYTES = 4 * 1024 * 1024;

/**
 * Downscale a JPEG/PNG in the browser if it exceeds the vision limits or 4 MB. Plans stay PNG
 * (sharp lines), photos become JPEG. PDFs and small images are returned unchanged.
 */
export async function prepareImageForUpload(file: File, kind: 'plan' | 'photo'): Promise<File> {
  if (!file.type.startsWith('image/') || file.type === 'image/gif') return file;
  const bitmap = await createImageBitmap(file);
  const [w, h] = resizedSize(bitmap.width, bitmap.height);
  const tooBig = file.size > MAX_UPLOAD_BYTES;
  if (w === bitmap.width && h === bitmap.height && !tooBig) {
    bitmap.close();
    return file;
  }
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) return file;
  ctx.drawImage(bitmap, 0, 0, w, h);
  bitmap.close();
  const type = kind === 'plan' && !tooBig ? 'image/png' : 'image/jpeg';
  const blob = await new Promise<Blob | null>((res) => canvas.toBlob(res, type, 0.88));
  if (!blob) return file;
  const name = file.name.replace(/\.[^.]+$/, type === 'image/png' ? '.png' : '.jpg');
  return new File([blob], name, { type });
}

/** Small JPEG data URL for persisting photo thumbnails in localStorage. */
export async function makeThumbnail(file: File, maxEdge = 320): Promise<string | null> {
  if (!file.type.startsWith('image/')) return null;
  try {
    const bitmap = await createImageBitmap(file);
    const s = Math.min(1, maxEdge / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(bitmap.width * s);
    canvas.height = Math.round(bitmap.height * s);
    canvas.getContext('2d')?.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    bitmap.close();
    return canvas.toDataURL('image/jpeg', 0.7);
  } catch {
    return null;
  }
}
