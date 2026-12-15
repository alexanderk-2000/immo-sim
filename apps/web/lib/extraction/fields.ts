import { FEDERAL_STATES, FEDERAL_STATE_NAMES, type ScenarioInputRaw } from '@immo-sim/engine';
import { getIn } from '../paths';

export type FieldKind = 'money' | 'rate' | 'number' | 'integer' | 'date' | 'text' | 'bool' | 'enum';

export interface FieldDef {
  /** Dot path; `{i}` = array index (units, tranches), `{type}` = component type. */
  pattern: string;
  label: string;
  kind: FieldKind;
  unit?: string;
  options?: readonly { value: string | number; label: string }[];
  /** Guidance for the model (units, where to find it). */
  hint?: string;
}

export const COMPONENT_TYPE_LABELS = {
  roof: 'Dach',
  heating: 'Heizung',
  windows: 'Fenster',
  facade: 'Fassade',
  pipes: 'Leitungen',
  bathrooms: 'Bäder',
} as const;
export type ComponentType = keyof typeof COMPONENT_TYPE_LABELS;
export const COMPONENT_TYPES = Object.keys(COMPONENT_TYPE_LABELS) as ComponentType[];

export const FIELD_CATALOG: readonly FieldDef[] = [
  { pattern: 'name', label: 'Szenarioname', kind: 'text', hint: 'kurze Objektbezeichnung' },
  {
    pattern: 'description',
    label: 'Beschreibung',
    kind: 'text',
    hint: 'Lage, Zustand, Mietsituation in einem Satz',
  },
  {
    pattern: 'property.kind',
    label: 'Objektart',
    kind: 'enum',
    options: [
      { value: 'ETW', label: 'Eigentumswohnung' },
      { value: 'MFH', label: 'Mehrfamilienhaus' },
    ],
  },
  {
    pattern: 'property.federalState',
    label: 'Bundesland',
    kind: 'enum',
    options: FEDERAL_STATES.map((s) => ({ value: s, label: FEDERAL_STATE_NAMES[s] })),
    hint: 'Kürzel, z. B. BE, BY, NW',
  },
  { pattern: 'property.municipality', label: 'Gemeinde / Stadt', kind: 'text' },
  { pattern: 'property.constructionYear', label: 'Baujahr', kind: 'integer' },
  {
    pattern: 'property.completionYear',
    label: 'Fertigstellungsjahr',
    kind: 'integer',
    hint: 'bei Altbau meist Baujahr bzw. Baujahr + 1',
  },
  { pattern: 'property.livingArea', label: 'Wohnfläche gesamt', kind: 'number', unit: 'm²' },
  {
    pattern: 'property.condition',
    label: 'Zustand',
    kind: 'enum',
    options: [
      { value: 'new', label: 'Neubau / neuwertig' },
      { value: 'good', label: 'Gut' },
      { value: 'average', label: 'Durchschnittlich' },
      { value: 'poor', label: 'Sanierungsbedürftig' },
    ],
  },
  {
    pattern: 'property.land.landValueShare',
    label: 'Bodenwertanteil (pauschal)',
    kind: 'rate',
    hint: 'nur wenn ausdrücklich als Anteil am Kaufpreis genannt',
  },
  {
    pattern: 'property.land.standardLandValuePerSqm',
    label: 'Bodenrichtwert',
    kind: 'money',
    unit: '€/m²',
  },
  { pattern: 'property.land.plotArea', label: 'Grundstücksfläche', kind: 'number', unit: 'm²' },
  {
    pattern: 'property.land.ownershipShare',
    label: 'Miteigentumsanteil',
    kind: 'rate',
    hint: 'Dezimalbruch, z. B. 28/1.000 = 0.028; MFH: 1',
  },
  {
    pattern: 'property.units.{i}.label',
    label: 'Bezeichnung',
    kind: 'text',
    hint: 'z. B. "WE 12, 2. OG links"',
  },
  { pattern: 'property.units.{i}.livingArea', label: 'Wohnfläche', kind: 'number', unit: 'm²' },
  {
    pattern: 'property.units.{i}.lease.currentMonthlyColdRent',
    label: 'Nettokaltmiete aktuell',
    kind: 'money',
    unit: '€/Monat',
  },
  {
    pattern: 'property.units.{i}.lease.marketRentPerSqm',
    label: 'Marktmiete bei Neuvermietung',
    kind: 'money',
    unit: '€/m² mtl.',
    hint: 'nur wenn ein Dokument sie nennt (z. B. Exposé/Gutachten)',
  },
  {
    pattern: 'property.units.{i}.lease.localComparativeRentPerSqm',
    label: 'Ortsübliche Vergleichsmiete',
    kind: 'money',
    unit: '€/m² mtl.',
    hint: 'Mietspiegelwert, falls genannt',
  },
  {
    pattern: 'property.units.{i}.lease.contract.type',
    label: 'Mietvertragsart',
    kind: 'enum',
    options: [
      { value: 'standard', label: 'Standard' },
      { value: 'index', label: 'Indexmiete' },
    ],
    hint: 'Staffelmiete nicht als Wert vorschlagen, sondern im Risiko-/Notizfeld erwähnen',
  },
  { pattern: 'property.units.{i}.lease.tenancyStart', label: 'Mietbeginn', kind: 'date' },
  {
    pattern: 'property.units.{i}.lease.lastIncreaseDate',
    label: 'Letzte Mieterhöhung',
    kind: 'date',
  },
  {
    pattern: 'property.units.{i}.lease.rentControlArea',
    label: 'Mietpreisbremse-Gebiet',
    kind: 'bool',
  },
  {
    pattern: 'property.units.{i}.lease.cappingLimit',
    label: 'Kappungsgrenze',
    kind: 'rate',
    hint: '0.15 in Gebieten mit Kappungsgrenzenverordnung, sonst 0.2',
  },
  {
    pattern: 'property.components.{type}.ageYears',
    label: 'Alter',
    kind: 'number',
    unit: 'Jahre',
    hint: 'Startjahr der Simulation minus Jahr des Einbaus/der letzten Erneuerung',
  },
  {
    pattern: 'property.components.{type}.remainingLifeYears',
    label: 'Restnutzungsdauer',
    kind: 'number',
    unit: 'Jahre',
    hint: 'nur wenn ein Dokument (z. B. Protokoll, Gutachten) sie nennt oder eine Erneuerung terminiert',
  },
  {
    pattern: 'property.components.{type}.renewalCostPerSqm',
    label: 'Erneuerungskosten',
    kind: 'money',
    unit: '€/m² Wfl.',
    hint: 'nur aus Kostenschätzungen/Angeboten; Betrag ÷ Wohnfläche der Anlage',
  },
  {
    pattern: 'property.components.{type}.paidFromWegReserve',
    label: 'Finanzierung aus Rücklage',
    kind: 'bool',
  },
  { pattern: 'purchase.contractDate', label: 'Kaufvertragsdatum', kind: 'date' },
  { pattern: 'purchase.handoverDate', label: 'Übergabe (Nutzen-Lasten-Wechsel)', kind: 'date' },
  { pattern: 'purchase.price', label: 'Kaufpreis', kind: 'money', unit: '€' },
  {
    pattern: 'purchase.brokerRate',
    label: 'Maklerprovision',
    kind: 'rate',
    hint: 'Käuferanteil inkl. USt, z. B. 3,57 % = 0.0357',
  },
  {
    pattern: 'purchase.notaryAndLandRegistryRate',
    label: 'Notar & Grundbuch',
    kind: 'rate',
  },
  {
    pattern: 'purchase.transferTaxRate',
    label: 'Grunderwerbsteuersatz',
    kind: 'rate',
    hint: 'nur wenn abweichend ausdrücklich genannt',
  },
  {
    pattern: 'purchase.inventoryValue',
    label: 'Inventar (z. B. Einbauküche)',
    kind: 'money',
    unit: '€',
  },
  {
    pattern: 'operatingCosts.nonRecoverableHousingFee',
    label: 'Hausgeld nicht umlagefähig (ohne Rücklage/Verwaltung)',
    kind: 'money',
    unit: '€/Monat',
  },
  {
    pattern: 'operatingCosts.maintenanceReserveContribution',
    label: 'Zuführung Erhaltungsrücklage',
    kind: 'money',
    unit: '€/Monat',
  },
  {
    pattern: 'operatingCosts.wegManagementFee',
    label: 'WEG-Verwaltergebühr',
    kind: 'money',
    unit: '€/Monat',
  },
  {
    pattern: 'operatingCosts.rentalManagementFee',
    label: 'SE-Verwaltung',
    kind: 'money',
    unit: '€/Monat',
  },
  {
    pattern: 'financing.tranches.{i}.principal',
    label: 'Darlehensbetrag',
    kind: 'money',
    unit: '€',
  },
  { pattern: 'financing.tranches.{i}.interestRate', label: 'Sollzins', kind: 'rate' },
  {
    pattern: 'financing.tranches.{i}.fixedRatePeriodYears',
    label: 'Zinsbindung',
    kind: 'integer',
    unit: 'Jahre',
  },
  {
    pattern: 'financing.tranches.{i}.initialRepaymentRate',
    label: 'Anfangstilgung',
    kind: 'rate',
  },
];

function matchSegment(pattern: string, seg: string): boolean {
  if (pattern === '{i}') return /^\d+$/.test(seg);
  if (pattern === '{type}') return (COMPONENT_TYPES as string[]).includes(seg);
  return pattern === seg;
}

export function findField(path: string): FieldDef | undefined {
  const segs = path.split('.');
  return FIELD_CATALOG.find((f) => {
    const p = f.pattern.split('.');
    return p.length === segs.length && p.every((s, i) => matchSegment(s, segs[i]!));
  });
}

/** German label incl. unit/component context, e.g. "Einheit 1 · Nettokaltmiete aktuell". */
export function fieldLabel(path: string): string {
  const def = findField(path);
  if (!def) return path;
  const segs = path.split('.');
  if (segs[1] === 'units') return `Einheit ${Number(segs[2]) + 1} · ${def.label}`;
  if (segs[1] === 'components')
    return `Bauteil ${COMPONENT_TYPE_LABELS[segs[2] as ComponentType]} · ${def.label}`;
  if (segs[1] === 'tranches') return `Darlehen ${Number(segs[2]) + 1} · ${def.label}`;
  return def.label;
}

/**
 * Converts a catalog path into concrete segments for `getIn`/`setIn`: component types become the
 * index of the matching component (or `null` when the scenario has none of that type yet).
 */
export function resolvePath(scenario: ScenarioInputRaw, path: string): (string | number)[] | null {
  const segs = path.split('.');
  const out: (string | number)[] = [];
  for (let i = 0; i < segs.length; i++) {
    const seg = segs[i]!;
    if (/^\d+$/.test(seg)) out.push(Number(seg));
    else if (segs[i - 1] === 'components' && segs[i - 2] === 'property') {
      const idx = scenario.property.components.findIndex((c) => c.type === seg);
      if (idx < 0) return null;
      out.push(idx);
    } else out.push(seg);
  }
  return out;
}

export function currentValue(scenario: ScenarioInputRaw, path: string): unknown {
  const segs = resolvePath(scenario, path);
  return segs ? getIn(scenario, segs) : undefined;
}

const fmtMoney = new Intl.NumberFormat('de-DE', { maximumFractionDigits: 2 });
const fmtRate = new Intl.NumberFormat('de-DE', { maximumFractionDigits: 3 });
const fmtNum = new Intl.NumberFormat('de-DE', { maximumFractionDigits: 2 });

/** de-DE display of a value for the given field (rates in %). */
export function formatFieldValue(path: string, value: unknown): string {
  if (value === undefined || value === null || value === '') return '–';
  const def = findField(path);
  if (typeof value === 'boolean') return value ? 'Ja' : 'Nein';
  if (!def) return String(value);
  if (typeof value === 'number') {
    switch (def.kind) {
      case 'rate':
        return `${fmtRate.format(value * 100)} %`;
      case 'money':
        return `${fmtMoney.format(value)} ${def.unit ?? '€'}`;
      case 'integer':
        return def.unit ? `${value} ${def.unit}` : String(value);
      default:
        return def.unit ? `${fmtNum.format(value)} ${def.unit}` : fmtNum.format(value);
    }
  }
  if (typeof value === 'string') {
    if (def.kind === 'enum') return def.options?.find((o) => o.value === value)?.label ?? value;
    if (def.kind === 'date' && /^\d{4}-\d{2}-\d{2}$/.test(value)) {
      const [y, m, d] = value.split('-');
      return `${d}.${m}.${y}`;
    }
    return value;
  }
  return JSON.stringify(value);
}

/** Catalog as bullet list for the system prompt. */
export function catalogForPrompt(): string {
  return FIELD_CATALOG.map((f) => {
    const type =
      f.kind === 'enum'
        ? `eins von ${f.options!.map((o) => JSON.stringify(o.value)).join(', ')}`
        : {
            money: 'Zahl in EUR',
            rate: 'Dezimalbruch',
            number: 'Zahl',
            integer: 'ganze Zahl',
            date: 'Datum JJJJ-MM-TT',
            text: 'Text',
            bool: 'true/false',
          }[f.kind];
    const unit = f.unit ? `, ${f.unit}` : '';
    const hint = f.hint ? ` – ${f.hint}` : '';
    return `- ${f.pattern}: ${f.label} (${type}${unit})${hint}`;
  }).join('\n');
}
