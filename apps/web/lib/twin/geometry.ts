import type { FloorPlanModel, Opening, Point, Room, Wall } from './model';

const EPS = 1e-9;

/** Signed polygon area (shoelace); positive for counter-clockwise outlines. */
export function signedPolygonArea(poly: readonly Point[]): number {
  let s = 0;
  for (let i = 0; i < poly.length; i++) {
    const [x1, y1] = poly[i]!;
    const [x2, y2] = poly[(i + 1) % poly.length]!;
    s += x1 * y2 - x2 * y1;
  }
  return s / 2;
}

/** Absolute polygon area in m² (shoelace formula). */
export function polygonArea(poly: readonly Point[]): number {
  return poly.length < 3 ? 0 : Math.abs(signedPolygonArea(poly));
}

/** Area centroid (falls back to the vertex mean for degenerate polygons). */
export function polygonCentroid(poly: readonly Point[]): Point {
  const a = signedPolygonArea(poly);
  if (Math.abs(a) < EPS) {
    const n = poly.length || 1;
    return [poly.reduce((s, p) => s + p[0], 0) / n, poly.reduce((s, p) => s + p[1], 0) / n];
  }
  let cx = 0;
  let cy = 0;
  for (let i = 0; i < poly.length; i++) {
    const [x1, y1] = poly[i]!;
    const [x2, y2] = poly[(i + 1) % poly.length]!;
    const f = x1 * y2 - x2 * y1;
    cx += (x1 + x2) * f;
    cy += (y1 + y2) * f;
  }
  return [cx / (6 * a), cy / (6 * a)];
}

export const round2 = (v: number) => Math.round(v * 100) / 100;

export const WOFLV_BALCONY_MIN = 0.25;
export const WOFLV_BALCONY_MAX = 0.5;

export interface LivingAreaOptions {
  /**
   * Share of balcony/loggia/terrace area counted (§ 4 Nr. 4 WoFlV: „in der Regel zu einem Viertel,
   * höchstens jedoch zur Hälfte“). Clamped to 25–50 %.
   */
  balconyFactor?: number;
}

/**
 * Weighting factor of a room for the Wohnfläche according to § 4 WoFlV:
 * - Nr. 1/2: floor area under a clear height ≥ 2 m fully, 1–2 m half, < 1 m not counted
 *   (applied per room using its ceiling height – sloped ceilings are not modelled);
 * - Nr. 4: balconies, loggias, roof gardens and terraces with `balconyFactor`.
 */
export function woflvFactor(room: Pick<Room, 'type' | 'ceilingHeight'>, balconyFactor: number) {
  if (room.type === 'Balkon') return balconyFactor;
  if (room.ceilingHeight < 1) return 0;
  if (room.ceilingHeight < 2) return 0.5;
  return 1;
}

export function clampBalconyFactor(f: number | undefined): number {
  if (f === undefined || !Number.isFinite(f)) return WOFLV_BALCONY_MIN;
  return Math.min(WOFLV_BALCONY_MAX, Math.max(WOFLV_BALCONY_MIN, f));
}

export interface LivingAreaResult {
  total: number;
  /** Gross floor area of all rooms (unweighted). */
  floorArea: number;
  perRoom: { id: string; area: number; factor: number; counted: number }[];
}

/** Total Wohnfläche per WoFlV in m² (rounded to 0.01). */
export function livingArea(
  rooms: readonly Pick<Room, 'id' | 'type' | 'polygon' | 'ceilingHeight'>[],
  opts: LivingAreaOptions = {},
): LivingAreaResult {
  const bf = clampBalconyFactor(opts.balconyFactor);
  const perRoom = rooms.map((r) => {
    const area = polygonArea(r.polygon);
    const factor = woflvFactor(r, bf);
    return { id: r.id, area, factor, counted: area * factor };
  });
  return {
    total: round2(perRoom.reduce((s, r) => s + r.counted, 0)),
    floorArea: round2(perRoom.reduce((s, r) => s + r.area, 0)),
    perRoom,
  };
}

// ---------- Walls ----------

export const wallLength = (w: Pick<Wall, 'from' | 'to'>) =>
  Math.hypot(w.to[0] - w.from[0], w.to[1] - w.from[1]);

const dist = (a: Point, b: Point) => Math.hypot(a[0] - b[0], a[1] - b[1]);

export interface SnapOptions {
  /** Endpoints closer than this (m) are merged. */
  tolerance?: number;
  /** Walls within this angle (degrees) of horizontal/vertical are straightened. */
  angleToleranceDeg?: number;
  /** Walls shorter than this (m) are dropped. */
  minLength?: number;
}

export interface SnapResult {
  walls: Wall[];
  /** Maps removed wall ids to the id of the wall that replaced them. */
  replaced: Record<string, string>;
  removed: string[];
}

/**
 * Cleans up walls traced from a plan: straightens nearly axis-aligned walls, merges nearby endpoints
 * per level, drops degenerate walls and removes duplicates (same endpoints in either direction).
 */
export function snapWalls(walls: readonly Wall[], opts: SnapOptions = {}): SnapResult {
  const tol = opts.tolerance ?? 0.05;
  const angTol = ((opts.angleToleranceDeg ?? 2) * Math.PI) / 180;
  const minLen = opts.minLength ?? 0.05;

  // 1. cluster endpoints per level (greedy; cluster centre = running mean)
  const clusters = new Map<string, { p: Point; n: number }[]>();
  const snap = (level: string, p: Point): { p: Point; n: number } => {
    const list = clusters.get(level) ?? [];
    clusters.set(level, list);
    const hit = list.find((c) => dist(c.p, p) <= tol);
    if (hit) {
      hit.p = [(hit.p[0] * hit.n + p[0]) / (hit.n + 1), (hit.p[1] * hit.n + p[1]) / (hit.n + 1)];
      hit.n += 1;
      return hit;
    }
    const c = { p: [...p] as Point, n: 1 };
    list.push(c);
    return c;
  };
  const refs = walls.map((w) => ({ w, a: snap(w.levelId, w.from), b: snap(w.levelId, w.to) }));

  // 2. straighten nearly axis-aligned walls by moving the shared endpoint clusters
  for (const { a, b } of refs) {
    if (a === b) continue;
    const ang = Math.abs(Math.atan2(b.p[1] - a.p[1], b.p[0] - a.p[0]));
    if (ang < angTol || Math.abs(ang - Math.PI) < angTol) {
      const y = (a.p[1] + b.p[1]) / 2;
      a.p = [a.p[0], y];
      b.p = [b.p[0], y];
    } else if (Math.abs(ang - Math.PI / 2) < angTol) {
      const x = (a.p[0] + b.p[0]) / 2;
      a.p = [x, a.p[1]];
      b.p = [x, b.p[1]];
    }
  }
  const snapped = refs.map(({ w, a, b }) => ({
    ...w,
    from: [round3(a.p[0]), round3(a.p[1])] as Point,
    to: [round3(b.p[0]), round3(b.p[1])] as Point,
  }));

  // 3. drop degenerate, dedupe
  const out: Wall[] = [];
  const replaced: Record<string, string> = {};
  const removed: string[] = [];
  for (const w of snapped) {
    if (wallLength(w) < minLen) {
      removed.push(w.id);
      continue;
    }
    const dup = out.find(
      (o) =>
        o.levelId === w.levelId &&
        ((dist(o.from, w.from) <= tol && dist(o.to, w.to) <= tol) ||
          (dist(o.from, w.to) <= tol && dist(o.to, w.from) <= tol)),
    );
    if (dup) {
      dup.thickness = Math.max(dup.thickness, w.thickness);
      dup.exterior = dup.exterior || w.exterior;
      replaced[w.id] = dup.id;
      continue;
    }
    out.push({ ...w });
  }
  return { walls: out, replaced, removed };
}

const round3 = (v: number) => Math.round(v * 1000) / 1000;

// ---------- Openings ----------

export interface OpeningValidation {
  openings: Opening[];
  warnings: string[];
}

/**
 * Validates openings against their walls: the wall must exist, the opening must fit within the wall
 * (offset ≥ 0, offset + width ≤ length; otherwise it is shifted/shrunk) and below the wall height.
 * `wallReplacements` re-targets openings whose wall was removed as a duplicate.
 */
export function validateOpenings(
  openings: readonly Opening[],
  walls: readonly Wall[],
  wallHeight: (wall: Wall) => number,
  wallReplacements: Record<string, string> = {},
): OpeningValidation {
  const byId = new Map(walls.map((w) => [w.id, w]));
  const warnings: string[] = [];
  const result: Opening[] = [];
  for (const o of openings) {
    const wallId = wallReplacements[o.wallId] ?? o.wallId;
    const wall = byId.get(wallId);
    const label = o.type === 'door' ? 'Tür' : 'Fenster';
    if (!wall) {
      warnings.push(`${label} ${o.id}: Wand ${o.wallId} nicht gefunden – entfernt.`);
      continue;
    }
    const len = wallLength(wall);
    let width = o.width;
    let offset = o.offset;
    if (width > len) {
      warnings.push(`${label} ${o.id}: breiter als die Wand – auf Wandlänge gekürzt.`);
      width = len;
    }
    if (offset < 0 || offset + width > len + 1e-6) {
      const fixed = Math.min(Math.max(0, offset), len - width);
      warnings.push(
        `${label} ${o.id}: lag außerhalb der Wand (Versatz ${fmt(offset)} m) – auf ${fmt(fixed)} m verschoben.`,
      );
      offset = fixed;
    }
    const h = wallHeight(wall);
    let sill = o.type === 'door' ? 0 : Math.max(0, o.sillHeight);
    let height = o.height;
    if (sill + height > h) {
      warnings.push(`${label} ${o.id}: höher als die Wand – gekürzt.`);
      height = Math.max(0.1, h - sill - 0.05);
      if (sill + height > h) sill = Math.max(0, h - height - 0.05);
    }
    result.push({ ...o, wallId, width, offset, height, sillHeight: sill });
  }
  // overlapping openings on the same wall
  const perWall = new Map<string, Opening[]>();
  for (const o of result) perWall.set(o.wallId, [...(perWall.get(o.wallId) ?? []), o]);
  for (const [wallId, list] of perWall) {
    const sorted = [...list].sort((a, b) => a.offset - b.offset);
    for (let i = 1; i < sorted.length; i++) {
      const prev = sorted[i - 1]!;
      if (sorted[i]!.offset < prev.offset + prev.width - 0.01) {
        warnings.push(`Öffnungen ${prev.id} und ${sorted[i]!.id} überlappen auf Wand ${wallId}.`);
      }
    }
  }
  return { openings: result, warnings };
}

const fmt = (v: number) => v.toLocaleString('de-DE', { maximumFractionDigits: 2 });

export interface WallSegment {
  /** Start/end distance along the wall (m). */
  start: number;
  end: number;
  /** Bottom/top height above floor (m). */
  bottom: number;
  top: number;
}

/**
 * Splits a wall into solid box segments around its openings (instead of CSG): full-height pieces
 * between openings, a lintel above each opening and a parapet below each window.
 */
export function wallSegments(
  wall: Pick<Wall, 'from' | 'to'>,
  openings: readonly Pick<Opening, 'offset' | 'width' | 'height' | 'sillHeight'>[],
  wallHeight: number,
): WallSegment[] {
  const len = wallLength(wall);
  const sorted = [...openings].sort((a, b) => a.offset - b.offset);
  const segs: WallSegment[] = [];
  let cursor = 0;
  for (const o of sorted) {
    const s = Math.max(cursor, o.offset);
    const e = Math.min(len, o.offset + o.width);
    if (s > cursor + 1e-3) segs.push({ start: cursor, end: s, bottom: 0, top: wallHeight });
    if (e > s) {
      if (o.sillHeight > 1e-3) segs.push({ start: s, end: e, bottom: 0, top: o.sillHeight });
      const top = Math.min(wallHeight, o.sillHeight + o.height);
      if (top < wallHeight - 1e-3) segs.push({ start: s, end: e, bottom: top, top: wallHeight });
    }
    cursor = Math.max(cursor, e);
  }
  if (len > cursor + 1e-3) segs.push({ start: cursor, end: len, bottom: 0, top: wallHeight });
  return segs;
}

/** True if a wall runs along (and covers most of) the edge a–b, e.g. to decide where railings go. */
export function edgeCoveredByWall(a: Point, b: Point, walls: readonly Wall[], tol = 0.3): boolean {
  const len = dist(a, b);
  if (len < EPS) return true;
  return walls.some((w) => {
    const wl = wallLength(w);
    if (wl < EPS) return false;
    const ux = (w.to[0] - w.from[0]) / wl;
    const uy = (w.to[1] - w.from[1]) / wl;
    const project = (p: Point) => (p[0] - w.from[0]) * ux + (p[1] - w.from[1]) * uy;
    const perp = (p: Point) => Math.abs((p[0] - w.from[0]) * uy - (p[1] - w.from[1]) * ux);
    if (perp(a) > tol || perp(b) > tol) return false;
    const [t0, t1] = [project(a), project(b)].sort((x, y) => x - y) as [number, number];
    const overlap = Math.min(t1, wl) - Math.max(t0, 0);
    return overlap >= 0.6 * len;
  });
}

// ---------- Bounding box & post-processing ----------

export interface BoundingBox {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
  /** Highest point (elevation + height) over all levels. */
  maxZ: number;
  width: number;
  depth: number;
  center: Point;
}

export function boundingBox(
  model: Pick<FloorPlanModel, 'rooms' | 'walls' | 'levels'>,
): BoundingBox {
  const pts: Point[] = [
    ...model.rooms.flatMap((r) => r.polygon),
    ...model.walls.flatMap((w) => [w.from, w.to]),
  ];
  if (pts.length === 0) pts.push([0, 0]);
  const xs = pts.map((p) => p[0]);
  const ys = pts.map((p) => p[1]);
  const minX = Math.min(...xs);
  const maxX = Math.max(...xs);
  const minY = Math.min(...ys);
  const maxY = Math.max(...ys);
  const maxZ = Math.max(0, ...model.levels.map((l) => l.elevation + l.height));
  return {
    minX,
    minY,
    maxX,
    maxY,
    maxZ,
    width: maxX - minX,
    depth: maxY - minY,
    center: [(minX + maxX) / 2, (minY + maxY) / 2],
  };
}

/** Relative deviation above which a room's computed area is flagged against the plan annotation. */
export const AREA_DISCREPANCY_THRESHOLD = 0.05;

/**
 * Makes a model consistent: recomputes room areas, snaps/dedupes walls, validates openings and adds
 * warnings for area discrepancies (computed vs. annotated) and dangling references.
 */
export function postProcessModel(model: FloorPlanModel): FloorPlanModel {
  const warnings = [...model.meta.warnings];
  const levelIds = new Set(model.levels.map((l) => l.id));
  const fallbackLevel = model.levels[0]!.id;

  const rooms = model.rooms
    .map((r) => ({
      ...r,
      levelId: levelIds.has(r.levelId) ? r.levelId : fallbackLevel,
      area: round2(polygonArea(r.polygon)),
    }))
    .filter((r) => {
      if (r.area < 0.1) warnings.push(`Raum „${r.name}“ hat keine gültige Fläche – entfernt.`);
      return r.area >= 0.1;
    });
  for (const r of rooms) {
    if (
      r.annotatedArea &&
      Math.abs(r.area - r.annotatedArea) / r.annotatedArea > AREA_DISCREPANCY_THRESHOLD
    ) {
      const msg = `Raum „${r.name}“: berechnete Fläche ${fmt(r.area)} m² weicht von der Planangabe ${fmt(r.annotatedArea)} m² ab.`;
      if (!warnings.includes(msg)) warnings.push(msg);
    }
  }

  const snap = snapWalls(
    model.walls.map((w) => ({
      ...w,
      levelId: levelIds.has(w.levelId) ? w.levelId : fallbackLevel,
    })),
  );
  const levelHeight = new Map(model.levels.map((l) => [l.id, l.height]));
  const ov = validateOpenings(
    model.openings,
    snap.walls,
    (w) => levelHeight.get(w.levelId) ?? 2.75,
    snap.replaced,
  );
  warnings.push(...ov.warnings);

  const roomIds = new Set(rooms.map((r) => r.id));
  const photos = model.photos.map((p) =>
    p.roomId && !roomIds.has(p.roomId) ? { ...p, roomId: undefined } : p,
  );

  return {
    ...model,
    rooms,
    walls: snap.walls,
    openings: ov.openings,
    photos,
    meta: { ...model.meta, warnings: [...new Set(warnings)] },
  };
}
