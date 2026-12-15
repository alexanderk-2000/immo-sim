import { scenarioInputSchema, type ScenarioInputRaw } from '@immo-sim/engine';
import { newComponent, newTranche, newUnit } from '../../components/wizard/defaults';
import { pathKey, setIn } from '../paths';
import { findField, type ComponentType, type FieldDef } from './fields';
import type { Proposal } from './schema';

export interface ApplyError {
  path: string;
  message: string;
}

export interface ApplyResult {
  scenario: ScenarioInputRaw;
  errors: ApplyError[];
}

type Raw = ScenarioInputRaw;
const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;

function parseNumber(v: string): number | null {
  let t = v.trim().replace(/[\s€%]/g, '');
  // de-DE "1.234,56" vs. "1234.56"
  if (t.includes(',')) t = t.replace(/\./g, '').replace(',', '.');
  if (t === '') return null;
  const n = Number(t);
  return Number.isFinite(n) ? n : null;
}

/** Coerces a proposed value to the field type; returns an error message on failure. */
export function coerceValue(def: FieldDef, value: unknown): { value: unknown } | { error: string } {
  switch (def.kind) {
    case 'money':
    case 'number':
    case 'integer':
    case 'rate': {
      const n =
        typeof value === 'number' ? value : typeof value === 'string' ? parseNumber(value) : null;
      if (n === null || !Number.isFinite(n)) return { error: 'Keine gültige Zahl' };
      if (def.kind === 'integer' && !Number.isInteger(n)) return { error: 'Ganze Zahl erwartet' };
      // Rates are decimal fractions; a value > 1 was almost certainly given in percent.
      if (def.kind === 'rate' && Math.abs(n) > 1) return { value: n / 100 };
      return { value: n };
    }
    case 'bool': {
      if (typeof value === 'boolean') return { value };
      const s = String(value).trim().toLowerCase();
      if (['true', 'ja', 'yes', '1'].includes(s)) return { value: true };
      if (['false', 'nein', 'no', '0'].includes(s)) return { value: false };
      return { error: 'Ja/Nein erwartet' };
    }
    case 'date': {
      const s = String(value).trim();
      if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return { value: s };
      const m = /^(\d{1,2})\.(\d{1,2})\.(\d{4})$/.exec(s);
      if (m) return { value: `${m[3]}-${m[2]!.padStart(2, '0')}-${m[1]!.padStart(2, '0')}` };
      return { error: 'Datum (JJJJ-MM-TT) erwartet' };
    }
    case 'enum': {
      const hit = def.options?.find((o) => String(o.value) === String(value));
      return hit ? { value: hit.value } : { error: `Unzulässiger Wert „${String(value)}“` };
    }
    case 'text':
      return typeof value === 'string' && value.trim() !== ''
        ? { value: value.trim() }
        : { error: 'Text erwartet' };
  }
}

function uniqueId(prefix: string, taken: Set<string>, n: number): string {
  let k = n;
  while (taken.has(`${prefix}-${k}`)) k++;
  return `${prefix}-${k}`;
}

function ensureUnit(s: Raw, index: number): Raw {
  const units = [...s.property.units];
  while (units.length <= index) {
    const unit = newUnit(units.length + 1);
    unit.id = uniqueId('we', new Set(units.map((u) => u.id)), units.length + 1);
    units.push(unit);
  }
  return setIn(s, ['property', 'units'], units);
}

function ensureTranche(s: Raw, index: number): Raw {
  const tranches = [...s.financing.tranches];
  while (tranches.length <= index) {
    const t = newTranche(tranches.length + 1);
    t.id = uniqueId('tranche', new Set(tranches.map((x) => x.id)), tranches.length + 1);
    tranches.push(t);
  }
  return setIn(s, ['financing', 'tranches'], tranches);
}

/** Returns the index of the component of the given type, appending a default one if missing. */
function ensureComponent(s: Raw, type: ComponentType): [Raw, number] {
  const idx = s.property.components.findIndex((c) => c.type === type);
  if (idx >= 0) return [s, idx];
  const etw = s.property.kind === 'ETW';
  const share = s.property.land.mode === 'standardLandValue' ? s.property.land.ownershipShare : 1;
  const ownUnitOnly = type === 'windows' || type === 'bathrooms';
  const comp = {
    ...newComponent(),
    type,
    costShare: etw && !ownUnitOnly ? share : 1,
    paidFromWegReserve: etw && !ownUnitOnly,
  };
  const components = [...s.property.components, comp];
  return [setIn(s, ['property', 'components'], components), components.length - 1];
}

const LAND_VALUE_KEYS = ['standardLandValuePerSqm', 'plotArea', 'ownershipShare'];

function setOne(s: Raw, path: string, value: unknown, acceptedPaths: Set<string>): Raw {
  const segs = path.split('.');
  const [root, second, third] = segs;

  if (root === 'property' && second === 'units') {
    s = ensureUnit(s, Number(third));
    if (path.endsWith('.lease.contract.type')) {
      if (value === 'graduated')
        throw new Error('Staffelmiete bitte im Assistenten mit Stufen erfassen');
      return setIn(s, segs.slice(0, -1), { type: value });
    }
    return setIn(
      s,
      segs.map((x, i) => (i === 2 ? Number(x) : x)),
      value,
    );
  }

  if (root === 'financing' && second === 'tranches') {
    s = ensureTranche(s, Number(third));
    return setIn(
      s,
      segs.map((x, i) => (i === 2 ? Number(x) : x)),
      value,
    );
  }

  if (root === 'property' && second === 'components') {
    const [next, idx] = ensureComponent(s, third as ComponentType);
    return setIn(next, ['property', 'components', idx, ...segs.slice(3)], value);
  }

  if (root === 'property' && second === 'land') {
    const land = s.property.land;
    if (third === 'landValueShare') {
      return setIn(s, ['property', 'land'], { mode: 'share', landValueShare: value });
    }
    if (third && LAND_VALUE_KEYS.includes(third) && land.mode !== 'standardLandValue') {
      // Switching to the Bodenrichtwert method only makes sense when the Bodenrichtwert itself is known.
      if (!acceptedPaths.has('property.land.standardLandValuePerSqm')) {
        throw new Error(
          'Bodenanteil ist pauschal erfasst – Wert nur mit Bodenrichtwert übernehmbar',
        );
      }
      // Fields not provided stay empty so validation asks for them (no silent defaults).
      s = setIn(s, ['property', 'land'], {
        mode: 'standardLandValue',
        ...(s.property.kind === 'MFH' ? { ownershipShare: 1 } : {}),
      });
    }
  }

  return setIn(s, segs, value);
}

/**
 * Applies accepted proposals to a copy of `base` and validates the result with
 * `scenarioInputSchema`. Values that cannot be applied are reported and skipped; schema issues
 * of the resulting scenario are reported too (the scenario is still returned so the user can fix
 * the remaining fields in the wizard).
 */
export function applyProposals(base: ScenarioInputRaw, accepted: Proposal[]): ApplyResult {
  let scenario = clone(base);
  const errors: ApplyError[] = [];
  const acceptedPaths = new Set(accepted.map((p) => p.path));

  for (const p of accepted) {
    const def = findField(p.path);
    if (!def) {
      errors.push({ path: p.path, message: 'Unbekanntes Feld – nicht übernommen' });
      continue;
    }
    const coerced = coerceValue(def, p.value);
    if ('error' in coerced) {
      errors.push({ path: p.path, message: coerced.error });
      continue;
    }
    try {
      scenario = setOne(scenario, p.path, coerced.value, acceptedPaths);
    } catch (e) {
      errors.push({ path: p.path, message: e instanceof Error ? e.message : String(e) });
    }
  }

  // ETW has exactly one unit: keep its area in sync with the total living area.
  if (scenario.property.kind === 'ETW' && scenario.property.units.length === 1) {
    const unitArea = acceptedPaths.has('property.units.0.livingArea');
    const totalArea = acceptedPaths.has('property.livingArea');
    if (totalArea && !unitArea)
      scenario = setIn(
        scenario,
        ['property', 'units', 0, 'livingArea'],
        scenario.property.livingArea,
      );
    if (unitArea && !totalArea)
      scenario = setIn(
        scenario,
        ['property', 'livingArea'],
        scenario.property.units[0]!.livingArea,
      );
  }

  const res = scenarioInputSchema.safeParse(scenario);
  if (!res.success) {
    for (const issue of res.error.issues) {
      errors.push({
        path: pathKey(issue.path as (string | number)[]) || '(Wurzel)',
        message: issue.message,
      });
    }
  }
  return { scenario, errors };
}
