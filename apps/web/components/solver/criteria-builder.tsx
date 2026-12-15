'use client';

import type { SolverCriterion } from '@immo-sim/engine';

export type CriterionKind = SolverCriterion['kind'];

export interface CriterionDraft {
  enabled: boolean;
  /** Threshold in UI units (% or €). */
  value: number;
  /** pTopUp only: liquidity buffer in €. */
  buffer: number;
}

export type CriteriaDraft = Record<CriterionKind, CriterionDraft>;

interface Meta {
  kind: CriterionKind;
  title: string;
  hint: string;
  /** Unit of the threshold input; null = no input. */
  unit: '%' | '€' | '€/Monat' | null;
  prefix?: string;
  deterministic?: boolean;
}

export const CRITERIA_META: Meta[] = [
  {
    kind: 'p50VsEtf',
    title: 'Median-Endvermögen schlägt ETF',
    hint: 'P50 Endvermögen Immobilie ≥ P50 Endvermögen ETF-Sparplan (VOFI, gleicher Kapitaleinsatz)',
    unit: null,
  },
  {
    kind: 'pBeatsEtf',
    title: 'Wahrscheinlichkeit Immobilie > ETF',
    hint: 'Anteil der Pfade, in denen die Immobilie das höhere Endvermögen hat',
    unit: '%',
    prefix: 'mindestens',
  },
  {
    kind: 'pTopUp',
    title: 'Nachschuss-Wahrscheinlichkeit',
    hint: 'P(kumulierte Liquidität fällt unter −Puffer)',
    unit: '%',
    prefix: 'höchstens',
  },
  {
    kind: 'maxShortfallP90',
    title: 'Maximaler kumulierter Nachschuss (P90)',
    hint: '90 % der Pfade kommen mit höchstens diesem Nachschuss aus',
    unit: '€',
    prefix: 'höchstens',
  },
  {
    kind: 'irrP50',
    title: 'IRR nach Steuern (Median)',
    hint: 'Median des Eigenkapital-IRR nach Steuern über alle Pfade',
    unit: '%',
    prefix: 'mindestens',
  },
  {
    kind: 'cfYear1Monthly',
    title: 'Cashflow nach Steuern im 1. Jahr',
    hint: 'Deterministischer Basisfall, je Monat ab Übergabe',
    unit: '€/Monat',
    prefix: 'mindestens',
    deterministic: true,
  },
];

export const DEFAULT_CRITERIA: CriteriaDraft = {
  p50VsEtf: { enabled: true, value: 0, buffer: 0 },
  pBeatsEtf: { enabled: false, value: 50, buffer: 0 },
  pTopUp: { enabled: false, value: 10, buffer: 0 },
  maxShortfallP90: { enabled: false, value: 20_000, buffer: 0 },
  irrP50: { enabled: false, value: 4, buffer: 0 },
  cfYear1Monthly: { enabled: true, value: -100, buffer: 0 },
};

/** UI draft → engine criteria (percent → decimal). */
export function toCriteria(d: CriteriaDraft): SolverCriterion[] {
  const out: SolverCriterion[] = [];
  for (const m of CRITERIA_META) {
    const c = d[m.kind];
    if (!c.enabled) continue;
    switch (m.kind) {
      case 'p50VsEtf':
        out.push({ kind: 'p50VsEtf' });
        break;
      case 'pBeatsEtf':
        out.push({ kind: 'pBeatsEtf', min: c.value / 100 });
        break;
      case 'pTopUp':
        out.push({ kind: 'pTopUp', max: c.value / 100, buffer: c.buffer });
        break;
      case 'maxShortfallP90':
        out.push({ kind: 'maxShortfallP90', max: c.value });
        break;
      case 'irrP50':
        out.push({ kind: 'irrP50', min: c.value / 100 });
        break;
      case 'cfYear1Monthly':
        out.push({ kind: 'cfYear1Monthly', min: c.value });
        break;
    }
  }
  return out;
}

function NumberField({
  value,
  onChange,
  unit,
  disabled,
  label,
}: {
  value: number;
  onChange: (v: number) => void;
  unit: string;
  disabled: boolean;
  label: string;
}) {
  return (
    <label className="inline-flex items-center gap-1">
      <span className="sr-only">{label}</span>
      <input
        type="number"
        aria-label={label}
        className="w-28 rounded border border-slate-300 px-2 py-1 text-right text-sm disabled:bg-slate-100 disabled:text-slate-400"
        value={Number.isFinite(value) ? value : ''}
        disabled={disabled}
        step="any"
        onChange={(e) => onChange(e.target.value === '' ? Number.NaN : Number(e.target.value))}
      />
      <span className="text-sm text-slate-500">{unit}</span>
    </label>
  );
}

export function CriteriaBuilder({
  value,
  onChange,
  disabled,
}: {
  value: CriteriaDraft;
  onChange: (v: CriteriaDraft) => void;
  disabled?: boolean;
}) {
  const set = (kind: CriterionKind, patch: Partial<CriterionDraft>) =>
    onChange({ ...value, [kind]: { ...value[kind], ...patch } });
  return (
    <ul className="divide-y divide-slate-100">
      {CRITERIA_META.map((m) => {
        const c = value[m.kind];
        return (
          <li key={m.kind} className="flex flex-wrap items-center gap-x-4 gap-y-2 py-3">
            <label className="flex min-w-72 flex-1 items-start gap-3">
              <input
                type="checkbox"
                className="mt-1 h-4 w-4"
                checked={c.enabled}
                disabled={disabled}
                onChange={(e) => set(m.kind, { enabled: e.target.checked })}
              />
              <span>
                <span className="font-medium">{m.title}</span>
                {m.deterministic && (
                  <span className="ml-2 rounded bg-slate-100 px-1.5 py-0.5 text-xs text-slate-600">
                    deterministisch
                  </span>
                )}
                <span className="block text-xs text-slate-500">{m.hint}</span>
              </span>
            </label>
            {m.unit && (
              <div className="flex items-center gap-2 text-sm">
                <span className="text-slate-500">{m.prefix}</span>
                <NumberField
                  label={m.title}
                  value={c.value}
                  unit={m.unit}
                  disabled={disabled || !c.enabled}
                  onChange={(v) => set(m.kind, { value: v })}
                />
              </div>
            )}
            {m.kind === 'pTopUp' && (
              <div className="flex items-center gap-2 text-sm">
                <span className="text-slate-500">Puffer</span>
                <NumberField
                  label="Liquiditätspuffer"
                  value={c.buffer}
                  unit="€"
                  disabled={disabled || !c.enabled}
                  onChange={(v) => set(m.kind, { buffer: v })}
                />
              </div>
            )}
          </li>
        );
      })}
    </ul>
  );
}
