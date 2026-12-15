import { describe, expect, it } from 'vitest';
import {
  boundingBox,
  edgeCoveredByWall,
  livingArea,
  polygonArea,
  polygonCentroid,
  postProcessModel,
  snapWalls,
  validateOpenings,
  wallSegments,
} from './geometry';
import { mockFloorPlan } from './mock';
import type { Opening, Point, Wall } from './model';

const rect = (w: number, h: number, x = 0, y = 0): Point[] => [
  [x, y],
  [x + w, y],
  [x + w, y + h],
  [x, y + h],
];

const wall = (id: string, from: Point, to: Point, extra: Partial<Wall> = {}): Wall => ({
  id,
  levelId: 'L0',
  from,
  to,
  thickness: 0.2,
  exterior: false,
  ...extra,
});

describe('polygonArea', () => {
  it('computes rectangles', () => {
    expect(polygonArea(rect(4, 5))).toBeCloseTo(20, 10);
    expect(polygonArea(rect(3.2, 2.6, 10, -4))).toBeCloseTo(8.32, 10);
  });
  it('is independent of orientation', () => {
    expect(polygonArea([...rect(4, 5)].reverse())).toBeCloseTo(20, 10);
  });
  it('computes an L-shape', () => {
    // 6×4 minus 3×2 corner = 18
    const l: Point[] = [
      [0, 0],
      [6, 0],
      [6, 2],
      [3, 2],
      [3, 4],
      [0, 4],
    ];
    expect(polygonArea(l)).toBeCloseTo(18, 10);
  });
  it('returns 0 for degenerate input', () => {
    expect(
      polygonArea([
        [0, 0],
        [1, 1],
      ]),
    ).toBe(0);
  });
  it('centroid of a rectangle is its centre', () => {
    const [cx, cy] = polygonCentroid(rect(4, 2, 1, 1));
    expect(cx).toBeCloseTo(3);
    expect(cy).toBeCloseTo(2);
  });
});

describe('livingArea (WoFlV)', () => {
  const rooms = [
    { id: 'a', type: 'Wohnen' as const, polygon: rect(5, 4), ceilingHeight: 2.6 },
    { id: 'b', type: 'Balkon' as const, polygon: rect(4, 2), ceilingHeight: 2.6 },
  ];
  it('counts balconies at 25 % by default (§ 4 Nr. 4 WoFlV)', () => {
    expect(livingArea(rooms).total).toBeCloseTo(20 + 2, 6);
    expect(livingArea(rooms).floorArea).toBeCloseTo(28, 6);
  });
  it('accepts up to 50 % and clamps outside 25–50 %', () => {
    expect(livingArea(rooms, { balconyFactor: 0.5 }).total).toBeCloseTo(24, 6);
    expect(livingArea(rooms, { balconyFactor: 0.9 }).total).toBeCloseTo(24, 6);
    expect(livingArea(rooms, { balconyFactor: 0.1 }).total).toBeCloseTo(22, 6);
  });
  it('applies the clear-height rule (§ 4 Nr. 1–2 WoFlV)', () => {
    const r = [
      { id: 'x', type: 'Sonstiges' as const, polygon: rect(2, 2), ceilingHeight: 1.5 },
      { id: 'y', type: 'Abstellraum' as const, polygon: rect(2, 2), ceilingHeight: 0.9 },
    ];
    expect(livingArea(r).total).toBeCloseTo(2, 6);
  });
  it('mock apartment matches the Berlin fixture (~62 m²)', () => {
    const m = postProcessModel(mockFloorPlan([]));
    expect(livingArea(m.rooms).total).toBeCloseTo(62.32, 2);
  });
});

describe('snapWalls', () => {
  it('merges near endpoints, straightens and dedupes', () => {
    const res = snapWalls([
      wall('a', [0, 0], [4, 0.02]),
      wall('b', [4.03, 0.01], [4, 3]),
      wall('c', [4, 3.0], [4.02, 0], { thickness: 0.3, exterior: true }),
      wall('d', [1, 1], [1.01, 1.01]),
    ]);
    expect(res.walls.map((w) => w.id)).toEqual(['a', 'b']);
    expect(res.replaced).toEqual({ c: 'b' });
    expect(res.removed).toEqual(['d']);
    const [a, b] = res.walls as [Wall, Wall];
    expect(a.from[1]).toBe(a.to[1]);
    expect(a.to).toEqual(b.from);
    expect(b.thickness).toBe(0.3);
    expect(b.exterior).toBe(true);
  });
  it('keeps walls on different levels apart', () => {
    const res = snapWalls([
      wall('a', [0, 0], [4, 0]),
      { ...wall('b', [0, 0], [4, 0]), levelId: 'L1' },
    ]);
    expect(res.walls).toHaveLength(2);
  });
});

describe('validateOpenings', () => {
  const w = wall('w', [0, 0], [4, 0]);
  const op = (o: Partial<Opening>): Opening => ({
    id: 'o',
    wallId: 'w',
    type: 'window',
    offset: 1,
    width: 1,
    height: 1.2,
    sillHeight: 0.9,
    ...o,
  });
  it('accepts a valid opening', () => {
    const r = validateOpenings([op({})], [w], () => 2.5);
    expect(r.warnings).toEqual([]);
    expect(r.openings[0]).toEqual(op({}));
  });
  it('shifts openings that stick out and shrinks too-tall ones', () => {
    const r = validateOpenings([op({ offset: 3.5, height: 2 })], [w], () => 2.5);
    expect(r.openings[0]!.offset).toBeCloseTo(3);
    expect(r.openings[0]!.sillHeight + r.openings[0]!.height).toBeLessThanOrEqual(2.5);
    expect(r.warnings).toHaveLength(2);
  });
  it('drops openings on unknown walls and follows replacements', () => {
    const r = validateOpenings(
      [op({ id: 'x', wallId: 'nope' }), op({ id: 'y', wallId: 'dup' })],
      [w],
      () => 2.5,
      { dup: 'w' },
    );
    expect(r.openings.map((o) => o.id)).toEqual(['y']);
    expect(r.openings[0]!.wallId).toBe('w');
  });
  it('reports overlapping openings', () => {
    const r = validateOpenings([op({ id: 'a' }), op({ id: 'b', offset: 1.5 })], [w], () => 2.5);
    expect(r.warnings.some((m) => m.includes('überlappen'))).toBe(true);
  });
});

describe('wallSegments', () => {
  it('cuts a door and a window out of a wall', () => {
    const segs = wallSegments(
      { from: [0, 0], to: [5, 0] },
      [
        { offset: 3, width: 1, height: 1.2, sillHeight: 0.9 },
        { offset: 0.5, width: 1, height: 2, sillHeight: 0 },
      ],
      2.5,
    );
    // full pieces 0–0.5, 1.5–3, 4–5; lintel over door; parapet + lintel at window
    expect(
      segs.filter((s) => s.bottom === 0 && s.top === 2.5).map((s) => [s.start, s.end]),
    ).toEqual([
      [0, 0.5],
      [1.5, 3],
      [4, 5],
    ]);
    expect(segs).toHaveLength(6);
    const solid = segs.reduce((s, g) => s + (g.end - g.start) * (g.top - g.bottom), 0);
    expect(solid).toBeCloseTo(5 * 2.5 - 1 * 2 - 1 * 1.2, 6);
  });
});

describe('edgeCoveredByWall & boundingBox', () => {
  it('detects a wall along an edge', () => {
    const walls = [wall('w', [0, 1.6], [9, 1.6])];
    expect(edgeCoveredByWall([4.6, 1.6], [0.6, 1.6], walls)).toBe(true);
    expect(edgeCoveredByWall([0.6, 0], [4.6, 0], walls)).toBe(false);
  });
  it('spans rooms and walls', () => {
    const bb = boundingBox(mockFloorPlan([]));
    expect(bb.minX).toBe(0);
    expect(bb.minY).toBe(0);
    expect(bb.maxX).toBeCloseTo(9.2);
    expect(bb.maxY).toBeCloseTo(8.2);
    expect(bb.maxZ).toBeCloseTo(3.1);
  });
});

describe('postProcessModel', () => {
  it('recomputes areas and warns about annotation discrepancies', () => {
    const m = mockFloorPlan([]);
    m.rooms[0]!.annotatedArea = 25;
    const out = postProcessModel(m);
    expect(out.rooms[0]!.area).toBeCloseTo(20.8);
    expect(out.meta.warnings.some((w) => w.includes('Wohnzimmer'))).toBe(true);
    expect(out.openings).toHaveLength(m.openings.length);
  });
});
