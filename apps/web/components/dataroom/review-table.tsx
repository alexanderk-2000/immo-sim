'use client';

import { Fragment, useState } from 'react';
import type { ScenarioInputRaw } from '@immo-sim/engine';
import { currentValue, fieldLabel, findField, formatFieldValue } from '@/lib/extraction/fields';
import type { Confidence, Proposal, SourceRef } from '@/lib/extraction/schema';

export const CONFIDENCE_STYLE: Record<Confidence, string> = {
  hoch: 'bg-emerald-100 text-emerald-800',
  mittel: 'bg-amber-100 text-amber-800',
  niedrig: 'bg-slate-200 text-slate-700',
};

export function ConfidenceBadge({ value }: { value: Confidence }) {
  return (
    <span className={`rounded px-2 py-0.5 text-xs font-medium ${CONFIDENCE_STYLE[value]}`}>
      {value}
    </span>
  );
}

export function sourceLabel(s: SourceRef): string {
  return s.page ? `${s.fileName}, S. ${s.page}` : s.fileName;
}

const sameValue = (a: unknown, b: unknown) =>
  typeof a === 'number' && typeof b === 'number' ? Math.abs(a - b) < 1e-9 : a === b;

export function ReviewTable({
  proposals,
  accepted,
  scenario,
  onToggle,
  onToggleAll,
}: {
  proposals: Proposal[];
  accepted: ReadonlySet<number>;
  scenario: ScenarioInputRaw;
  onToggle: (index: number) => void;
  onToggleAll: (on: boolean) => void;
}) {
  const [open, setOpen] = useState<number | null>(null);
  const allOn = proposals.length > 0 && accepted.size === proposals.length;

  if (proposals.length === 0)
    return <p className="text-sm text-slate-600">Keine Werte gefunden.</p>;

  return (
    <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white">
      <table className="w-full text-left text-sm">
        <thead className="bg-slate-50 text-xs text-slate-600 uppercase">
          <tr>
            <th className="px-3 py-2">
              <input
                type="checkbox"
                checked={allOn}
                onChange={(e) => onToggleAll(e.target.checked)}
                aria-label="Alle auswählen"
              />
            </th>
            <th className="px-3 py-2">Feld</th>
            <th className="px-3 py-2 text-right">Vorschlag</th>
            <th className="px-3 py-2 text-right">Aktuell im Szenario</th>
            <th className="px-3 py-2">Konfidenz</th>
            <th className="px-3 py-2">Quelle</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100">
          {proposals.map((p, i) => {
            const known = Boolean(findField(p.path));
            const current = currentValue(scenario, p.path);
            const unchanged = sameValue(current, p.value);
            const isOpen = open === i;
            return (
              <Fragment key={`${p.path}-${i}`}>
                <tr className={accepted.has(i) ? '' : 'text-slate-500'}>
                  <td className="px-3 py-2 align-top">
                    <input
                      type="checkbox"
                      checked={accepted.has(i)}
                      disabled={!known}
                      onChange={() => onToggle(i)}
                      aria-label={`${fieldLabel(p.path)} übernehmen`}
                    />
                  </td>
                  <td className="px-3 py-2 align-top">
                    <span className="font-medium">{fieldLabel(p.path)}</span>
                    {!known ? (
                      <span className="block text-xs text-red-700">
                        Unbekanntes Feld ({p.path})
                      </span>
                    ) : null}
                    {p.note ? <span className="block text-xs text-slate-500">{p.note}</span> : null}
                  </td>
                  <td className="px-3 py-2 text-right align-top font-medium tabular-nums">
                    {formatFieldValue(p.path, p.value)}
                  </td>
                  <td
                    className={`px-3 py-2 text-right align-top tabular-nums ${
                      unchanged ? 'text-slate-400' : 'text-slate-700'
                    }`}
                  >
                    {formatFieldValue(p.path, current)}
                    {unchanged ? <span className="block text-xs">unverändert</span> : null}
                  </td>
                  <td className="px-3 py-2 align-top">
                    <ConfidenceBadge value={p.confidence} />
                  </td>
                  <td className="max-w-64 px-3 py-2 align-top">
                    <button
                      type="button"
                      onClick={() => setOpen(isOpen ? null : i)}
                      title={`„${p.source.quote}“`}
                      aria-expanded={isOpen}
                      className="text-left text-xs text-sky-700 underline decoration-dotted"
                    >
                      {sourceLabel(p.source)}
                    </button>
                  </td>
                </tr>
                {isOpen ? (
                  <tr className="bg-slate-50">
                    <td />
                    <td colSpan={5} className="px-3 py-2 text-xs text-slate-700">
                      <blockquote className="border-l-2 border-slate-300 pl-2 italic">
                        „{p.source.quote}“
                      </blockquote>
                      <span className="text-slate-500">
                        {sourceLabel(p.source)}
                        {p.unit ? ` · Einheit: ${p.unit}` : ''} · Pfad: <code>{p.path}</code>
                      </span>
                    </td>
                  </tr>
                ) : null}
              </Fragment>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
