import { z } from './zod';

/** Room types used in the twin (German labels are the enum values). */
export const ROOM_TYPES = [
  'Wohnen',
  'Schlafen',
  'Küche',
  'Bad',
  'Flur',
  'Balkon',
  'Abstellraum',
  'Sonstiges',
] as const;
export type RoomType = (typeof ROOM_TYPES)[number];

/** Floor colours per room type (3D slabs and 2D plan). */
export const ROOM_COLORS: Record<RoomType, string> = {
  Wohnen: '#f2d6a2',
  Schlafen: '#c9dcf0',
  Küche: '#f6c4a6',
  Bad: '#a9dfd8',
  Flur: '#e2ddd5',
  Balkon: '#c7e2b3',
  Abstellraum: '#d7cfe8',
  Sonstiges: '#e5e7eb',
};

/** Same order and keys as `componentTypes` in @immo-sim/engine. */
export const TWIN_COMPONENT_TYPES = [
  'roof',
  'heating',
  'windows',
  'facade',
  'pipes',
  'bathrooms',
] as const;
export type TwinComponentType = (typeof TWIN_COMPONENT_TYPES)[number];

export const COMPONENT_LABELS_DE: Record<TwinComponentType, string> = {
  roof: 'Dach',
  heating: 'Heizung',
  windows: 'Fenster',
  facade: 'Fassade',
  pipes: 'Leitungen',
  bathrooms: 'Bäder',
};

export const CONDITIONS = ['gut', 'mittel', 'schlecht'] as const;
export type Condition = (typeof CONDITIONS)[number];

export const SCALE_METHODS = ['dimension_chains', 'room_areas', 'mixed', 'assumed'] as const;
export const CONFIDENCE_LEVELS = ['low', 'medium', 'high'] as const;

// ---------- Canonical model (what the app stores, renders and exports) ----------

export const pointSchema = z.tuple([z.number(), z.number()]);
export type Point = z.infer<typeof pointSchema>;

export const levelSchema = z.object({
  id: z.string().min(1),
  name: z.string(),
  /** Floor elevation in m above the lowest level. */
  elevation: z.number(),
  /** Storey height (floor to floor) in m; used as wall height. */
  height: z.number().positive(),
});

export const roomSchema = z.object({
  id: z.string().min(1),
  name: z.string(),
  type: z.enum(ROOM_TYPES),
  levelId: z.string().min(1),
  /** Outline in metres, origin at the plan's lower-left corner, y pointing up (plan north). */
  polygon: z.array(pointSchema).min(3),
  /** Floor area in m², always recomputed from `polygon` (shoelace). */
  area: z.number().nonnegative(),
  /** Area printed on the plan (m²), if any. */
  annotatedArea: z.number().positive().optional(),
  ceilingHeight: z.number().positive(),
});

export const wallSchema = z.object({
  id: z.string().min(1),
  levelId: z.string().min(1),
  from: pointSchema,
  to: pointSchema,
  thickness: z.number().positive(),
  exterior: z.boolean(),
});

export const openingSchema = z.object({
  id: z.string().min(1),
  wallId: z.string().min(1),
  type: z.enum(['door', 'window']),
  /** Distance in m from the wall's `from` point to the opening's near edge. */
  offset: z.number().nonnegative(),
  width: z.number().positive(),
  height: z.number().positive(),
  /** Height of the opening's lower edge above the floor (0 for doors). */
  sillHeight: z.number().nonnegative(),
});

export const photoSchema = z.object({
  id: z.string().min(1),
  fileName: z.string(),
  roomId: z.string().optional(),
  caption: z.string(),
});

export const componentAssessmentSchema = z.object({
  type: z.enum(TWIN_COMPONENT_TYPES),
  condition: z.enum(CONDITIONS),
  estimatedAgeYears: z.number().nonnegative().optional(),
  estimatedRemainingLifeYears: z.number().nonnegative().optional(),
  evidence: z.object({ photoId: z.string().optional(), note: z.string() }),
});

export const floorPlanModelSchema = z.object({
  version: z.literal(1),
  unit: z.literal('m'),
  scale: z.object({
    method: z.enum(SCALE_METHODS),
    pixelsPerMetre: z.number().positive().optional(),
    notes: z.string(),
  }),
  levels: z.array(levelSchema).min(1),
  rooms: z.array(roomSchema),
  walls: z.array(wallSchema),
  openings: z.array(openingSchema),
  photos: z.array(photoSchema),
  components: z.array(componentAssessmentSchema),
  meta: z.object({
    source: z.enum(['claude', 'mock', 'import']),
    model: z.string().optional(),
    createdAt: z.string(),
    confidence: z.enum(CONFIDENCE_LEVELS),
    warnings: z.array(z.string()),
  }),
});

export type Level = z.infer<typeof levelSchema>;
export type Room = z.infer<typeof roomSchema>;
export type Wall = z.infer<typeof wallSchema>;
export type Opening = z.infer<typeof openingSchema>;
export type TwinPhoto = z.infer<typeof photoSchema>;
export type ComponentAssessment = z.infer<typeof componentAssessmentSchema>;
export type FloorPlanModel = z.infer<typeof floorPlanModelSchema>;

// ---------- Schema sent to Claude as structured output ----------
// Points are objects (tuples are not supported by structured outputs), optional values are
// nullable, and derived values (areas, file names) are filled in by the server.

const llmPoint = z.object({ x: z.number(), y: z.number() });

export const llmFloorPlanSchema = z.object({
  scale: z.object({
    method: z.enum(SCALE_METHODS),
    pixelsPerMetre: z
      .number()
      .nullable()
      .describe('Approximate pixels per metre on the main floor plan image, if determinable'),
    notes: z.string().describe('Which dimensions/areas were used to derive the scale (German)'),
  }),
  levels: z.array(
    z.object({ id: z.string(), name: z.string(), elevation: z.number(), height: z.number() }),
  ),
  rooms: z.array(
    z.object({
      id: z.string(),
      name: z.string(),
      type: z.enum(ROOM_TYPES),
      levelId: z.string(),
      polygon: z.array(llmPoint).describe('Room outline in metres, counter-clockwise'),
      annotatedArea: z.number().nullable().describe('m² printed in the plan for this room'),
      ceilingHeight: z.number(),
    }),
  ),
  walls: z.array(
    z.object({
      id: z.string(),
      levelId: z.string(),
      from: llmPoint,
      to: llmPoint,
      thickness: z.number(),
      exterior: z.boolean(),
    }),
  ),
  openings: z.array(
    z.object({
      id: z.string(),
      wallId: z.string(),
      type: z.enum(['door', 'window']),
      offset: z.number().describe('Metres from the wall `from` point to the near edge'),
      width: z.number(),
      height: z.number(),
      sillHeight: z.number(),
    }),
  ),
  photos: z.array(
    z.object({
      fileId: z.string(),
      roomId: z.string().nullable(),
      caption: z.string().describe('Short German description of what the photo shows'),
    }),
  ),
  components: z.array(
    z.object({
      type: z.enum(TWIN_COMPONENT_TYPES),
      condition: z.enum(CONDITIONS),
      estimatedAgeYears: z.number().nullable(),
      estimatedRemainingLifeYears: z.number().nullable(),
      evidence: z.object({ photoFileId: z.string().nullable(), note: z.string() }),
    }),
  ),
  confidence: z.enum(CONFIDENCE_LEVELS),
  warnings: z.array(z.string()).describe('German warnings, e.g. area discrepancies'),
});
export type LlmFloorPlan = z.infer<typeof llmFloorPlanSchema>;

export interface UploadedFileRef {
  id: string;
  fileName: string;
  role: 'plan' | 'photo';
}

/** Convert Claude's structured output into the canonical model (areas still to be recomputed). */
export function fromLlmOutput(
  out: LlmFloorPlan,
  files: UploadedFileRef[],
  modelName: string,
): FloorPlanModel {
  const nn = <T>(v: T | null): T | undefined => (v === null ? undefined : v);
  const fileName = (id: string) => files.find((f) => f.id === id)?.fileName ?? id;
  const photoIds = new Set(files.filter((f) => f.role === 'photo').map((f) => f.id));
  return {
    version: 1,
    unit: 'm',
    scale: {
      method: out.scale.method,
      pixelsPerMetre:
        out.scale.pixelsPerMetre && out.scale.pixelsPerMetre > 0
          ? out.scale.pixelsPerMetre
          : undefined,
      notes: out.scale.notes,
    },
    levels: out.levels,
    rooms: out.rooms.map((r) => ({
      id: r.id,
      name: r.name,
      type: r.type,
      levelId: r.levelId,
      polygon: r.polygon.map((p) => [p.x, p.y] as Point),
      area: 0,
      annotatedArea: r.annotatedArea && r.annotatedArea > 0 ? r.annotatedArea : undefined,
      ceilingHeight: r.ceilingHeight,
    })),
    walls: out.walls.map((w) => ({
      ...w,
      from: [w.from.x, w.from.y] as Point,
      to: [w.to.x, w.to.y] as Point,
    })),
    openings: out.openings,
    photos: out.photos
      .filter((p) => photoIds.has(p.fileId))
      .map((p) => ({
        id: p.fileId,
        fileName: fileName(p.fileId),
        roomId: nn(p.roomId),
        caption: p.caption,
      })),
    components: out.components.map((c) => ({
      type: c.type,
      condition: c.condition,
      estimatedAgeYears: nn(c.estimatedAgeYears),
      estimatedRemainingLifeYears: nn(c.estimatedRemainingLifeYears),
      evidence: { photoId: nn(c.evidence.photoFileId), note: c.evidence.note },
    })),
    meta: {
      source: 'claude',
      model: modelName,
      createdAt: new Date().toISOString(),
      confidence: out.confidence,
      warnings: out.warnings,
    },
  };
}

/** Stable id of the i-th uploaded file (plans first, then photos), shared by client and server. */
export const fileRefId = (role: 'plan' | 'photo', index: number) =>
  `${role === 'plan' ? 'plan' : 'foto'}-${index + 1}`;
