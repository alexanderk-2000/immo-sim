/**
 * Output schema of the data-room extraction.
 *
 * `zod` is not a dependency of apps/web (only of the engine), so the schema is written as a plain
 * JSON schema for structured outputs (`output_config.format`) plus matching TS types and a
 * tolerant normaliser. The JSON schema avoids optional properties and union types (except for
 * `proposal.value`): "unknown" is encoded as 0 / "" and mapped to `undefined` by
 * `normalizeExtraction`.
 */

export const CONFIDENCES = ['hoch', 'mittel', 'niedrig'] as const;
export type Confidence = (typeof CONFIDENCES)[number];

export const DOCUMENT_TYPES = [
  'expose',
  'teilungserklaerung',
  'weg_protokoll',
  'wirtschaftsplan',
  'hausgeldabrechnung',
  'energieausweis',
  'mietvertrag',
  'grundbuchauszug',
  'grundriss',
  'foto',
  'kaufvertrag',
  'finanzierung',
  'sonstiges',
] as const;
export type DocumentType = (typeof DOCUMENT_TYPES)[number];

export const DOCUMENT_TYPE_LABELS: Record<DocumentType, string> = {
  expose: 'Exposé',
  teilungserklaerung: 'Teilungserklärung',
  weg_protokoll: 'WEG-Protokoll',
  wirtschaftsplan: 'Wirtschaftsplan',
  hausgeldabrechnung: 'Hausgeldabrechnung',
  energieausweis: 'Energieausweis',
  mietvertrag: 'Mietvertrag',
  grundbuchauszug: 'Grundbuchauszug',
  grundriss: 'Grundriss',
  foto: 'Foto',
  kaufvertrag: 'Kaufvertrag(-sentwurf)',
  finanzierung: 'Finanzierungsunterlage',
  sonstiges: 'Sonstiges',
};

export const COMPONENT_KINDS = [
  'roof',
  'heating',
  'windows',
  'facade',
  'pipes',
  'bathrooms',
  'other',
] as const;
export type ComponentKind = (typeof COMPONENT_KINDS)[number];

export const WEG_FIGURE_KEYS = [
  'hausgeld_gesamt',
  'hausgeld_umlagefaehig',
  'hausgeld_nicht_umlagefaehig',
  'ruecklage_stand',
  'ruecklage_zufuehrung',
  'verwaltergebuehr',
  'miteigentumsanteil',
  'sonderumlage',
] as const;
export type WegFigureKey = (typeof WEG_FIGURE_KEYS)[number];

export const WEG_FIGURE_LABELS: Record<WegFigureKey, { label: string; kind: 'eur' | 'share' }> = {
  hausgeld_gesamt: { label: 'Hausgeld gesamt (mtl.)', kind: 'eur' },
  hausgeld_umlagefaehig: { label: 'davon umlagefähig (mtl.)', kind: 'eur' },
  hausgeld_nicht_umlagefaehig: { label: 'davon nicht umlagefähig (mtl.)', kind: 'eur' },
  ruecklage_stand: { label: 'Erhaltungsrücklage Stand (gesamt WEG)', kind: 'eur' },
  ruecklage_zufuehrung: { label: 'Zuführung Rücklage (mtl., Anteil WE)', kind: 'eur' },
  verwaltergebuehr: { label: 'WEG-Verwaltergebühr (mtl.)', kind: 'eur' },
  miteigentumsanteil: { label: 'Miteigentumsanteil', kind: 'share' },
  sonderumlage: { label: 'Sonderumlage (Anteil WE)', kind: 'eur' },
};

export interface SourceRef {
  fileName: string;
  page?: number;
  quote: string;
}

export interface Proposal {
  /** Dot path into ScenarioInputRaw, see `FIELD_CATALOG`. */
  path: string;
  value: number | string | boolean;
  unit?: string;
  confidence: Confidence;
  source: SourceRef;
  note?: string;
}

export interface DocumentInfo {
  fileName: string;
  detectedType: DocumentType;
  summary: string;
}

export interface RiskItem {
  title: string;
  detail: string;
  severity: Confidence;
  source: SourceRef;
}

export interface ComponentInfo {
  type: ComponentKind;
  label: string;
  /** Year of installation or last renewal. */
  lastRenewalYear?: number;
  condition?: string;
  source: SourceRef;
}

export interface WegFigure {
  key: WegFigureKey;
  value: number;
  period?: string;
  source: SourceRef;
}

export interface Extraction {
  documents: DocumentInfo[];
  proposals: Proposal[];
  components: ComponentInfo[];
  wegFigures: WegFigure[];
  risks: RiskItem[];
  missing: string[];
}

// ---------- JSON schema for structured outputs ----------

const str = { type: 'string' } as const;
const obj = (properties: Record<string, unknown>) => ({
  type: 'object',
  properties,
  required: Object.keys(properties),
  additionalProperties: false,
});

const sourceSchema = obj({
  fileName: { type: 'string', description: 'Exakter Dateiname des Dokuments' },
  page: { type: 'integer', description: 'Seitenzahl (1-basiert), 0 wenn unbekannt' },
  quote: { type: 'string', description: 'Kurzes wörtliches Zitat (max. ca. 200 Zeichen)' },
});

export const EXTRACTION_JSON_SCHEMA: Record<string, unknown> = obj({
  documents: {
    type: 'array',
    items: obj({
      fileName: str,
      detectedType: { type: 'string', enum: [...DOCUMENT_TYPES] },
      summary: { type: 'string', description: '1–2 Sätze zum Inhalt' },
    }),
  },
  proposals: {
    type: 'array',
    items: obj({
      path: { type: 'string', description: 'Feldpfad aus dem Feldkatalog' },
      value: { anyOf: [{ type: 'number' }, { type: 'string' }, { type: 'boolean' }] },
      unit: { type: 'string', description: 'Einheit des Werts, leer wenn keine' },
      confidence: { type: 'string', enum: [...CONFIDENCES] },
      source: sourceSchema,
      note: { type: 'string', description: 'Umrechnung, Ableitung oder Widerspruch; sonst leer' },
    }),
  },
  components: {
    type: 'array',
    items: obj({
      type: { type: 'string', enum: [...COMPONENT_KINDS] },
      label: str,
      lastRenewalYear: {
        type: 'integer',
        description: 'Jahr des Einbaus oder der letzten Erneuerung, 0 wenn unbekannt',
      },
      condition: { type: 'string', description: 'Zustand/geplante Maßnahme, leer wenn unbekannt' },
      source: sourceSchema,
    }),
  },
  wegFigures: {
    type: 'array',
    items: obj({
      key: { type: 'string', enum: [...WEG_FIGURE_KEYS] },
      value: { type: 'number' },
      period: { type: 'string', description: 'z. B. "Wirtschaftsplan 2026", leer wenn unbekannt' },
      source: sourceSchema,
    }),
  },
  risks: {
    type: 'array',
    items: obj({
      title: str,
      detail: str,
      severity: { type: 'string', enum: [...CONFIDENCES] },
      source: sourceSchema,
    }),
  },
  missing: { type: 'array', items: str },
});

// ---------- Normaliser ----------

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null;
const asArray = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const asString = (v: unknown): string => (typeof v === 'string' ? v : '');
const optString = (v: unknown): string | undefined => {
  const s = asString(v).trim();
  return s === '' ? undefined : s;
};
const optPositiveInt = (v: unknown): number | undefined =>
  typeof v === 'number' && Number.isInteger(v) && v > 0 ? v : undefined;
const oneOf = <T extends string>(list: readonly T[], v: unknown, fallback: T): T =>
  list.includes(v as T) ? (v as T) : fallback;

function normalizeSource(v: unknown): SourceRef {
  const s = isObj(v) ? v : {};
  return {
    fileName: asString(s.fileName),
    page: optPositiveInt(s.page),
    quote: asString(s.quote),
  };
}

/** Tolerant conversion of the model's JSON into `Extraction` (drops malformed entries). */
export function normalizeExtraction(raw: unknown): Extraction {
  const r = isObj(raw) ? raw : {};
  return {
    documents: asArray(r.documents)
      .filter(isObj)
      .map((d) => ({
        fileName: asString(d.fileName),
        detectedType: oneOf(DOCUMENT_TYPES, d.detectedType, 'sonstiges'),
        summary: asString(d.summary),
      })),
    proposals: asArray(r.proposals)
      .filter(isObj)
      .filter(
        (p) =>
          typeof p.path === 'string' &&
          p.path !== '' &&
          (typeof p.value === 'number' ||
            typeof p.value === 'string' ||
            typeof p.value === 'boolean'),
      )
      .map((p) => ({
        path: (p.path as string).trim(),
        value: p.value as number | string | boolean,
        unit: optString(p.unit),
        confidence: oneOf(CONFIDENCES, p.confidence, 'niedrig'),
        source: normalizeSource(p.source),
        note: optString(p.note),
      })),
    components: asArray(r.components)
      .filter(isObj)
      .map((c) => ({
        type: oneOf(COMPONENT_KINDS, c.type, 'other'),
        label: asString(c.label),
        lastRenewalYear: optPositiveInt(c.lastRenewalYear),
        condition: optString(c.condition),
        source: normalizeSource(c.source),
      })),
    wegFigures: asArray(r.wegFigures)
      .filter(isObj)
      .filter((w) => typeof w.value === 'number' && WEG_FIGURE_KEYS.includes(w.key as WegFigureKey))
      .map((w) => ({
        key: w.key as WegFigureKey,
        value: w.value as number,
        period: optString(w.period),
        source: normalizeSource(w.source),
      })),
    risks: asArray(r.risks)
      .filter(isObj)
      .map((k) => ({
        title: asString(k.title),
        detail: asString(k.detail),
        severity: oneOf(CONFIDENCES, k.severity, 'mittel'),
        source: normalizeSource(k.source),
      })),
    missing: asArray(r.missing).filter((m): m is string => typeof m === 'string' && m !== ''),
  };
}
