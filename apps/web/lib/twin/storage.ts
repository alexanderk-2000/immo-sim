import { postProcessModel } from './geometry';
import { floorPlanModelSchema, type FloorPlanModel } from './model';

export const TWIN_STORAGE_KEY = 'immo-sim:twin:v1';

export interface StoredTwin {
  model: FloorPlanModel;
  /** WoFlV balcony factor chosen by the user (0.25–0.5). */
  balconyFactor: number;
  /** Small JPEG data URLs of the photos (object URLs do not survive a reload). */
  thumbnails: Record<string, string>;
}

type Store = Record<string, StoredTwin>;

function readAll(): Store {
  try {
    const raw = window.localStorage.getItem(TWIN_STORAGE_KEY);
    const data = raw ? (JSON.parse(raw) as unknown) : {};
    return data && typeof data === 'object' ? (data as Store) : {};
  } catch {
    return {};
  }
}

export function loadTwin(scenarioId: string): StoredTwin | null {
  const entry = readAll()[scenarioId];
  if (!entry) return null;
  const parsed = floorPlanModelSchema.safeParse(entry.model);
  if (!parsed.success) return null;
  return {
    model: parsed.data,
    balconyFactor: typeof entry.balconyFactor === 'number' ? entry.balconyFactor : 0.25,
    thumbnails: entry.thumbnails && typeof entry.thumbnails === 'object' ? entry.thumbnails : {},
  };
}

/** Returns false if the browser refused to store (quota); thumbnails are dropped first. */
export function saveTwin(scenarioId: string, twin: StoredTwin | null): boolean {
  const all = readAll();
  if (twin) all[scenarioId] = twin;
  else delete all[scenarioId];
  try {
    window.localStorage.setItem(TWIN_STORAGE_KEY, JSON.stringify(all));
    return true;
  } catch {
    if (twin && Object.keys(twin.thumbnails).length > 0) {
      return saveTwin(scenarioId, { ...twin, thumbnails: {} });
    }
    return false;
  }
}

export type ImportTwinResult = { ok: true; model: FloorPlanModel } | { ok: false; message: string };

/** Parse an exported twin JSON (plain FloorPlanModel) and make it consistent again. */
export function parseTwinJson(text: string): ImportTwinResult {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    return { ok: false, message: 'Kein gültiges JSON.' };
  }
  const parsed = floorPlanModelSchema.safeParse(data);
  if (!parsed.success) {
    const i = parsed.error.issues[0];
    return {
      ok: false,
      message: `Kein gültiges Zwillingsmodell: ${i?.path.join('.') ?? ''} ${i?.message ?? ''}`,
    };
  }
  return { ok: true, model: postProcessModel(parsed.data) };
}
