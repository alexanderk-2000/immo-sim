'use client';

import { useState } from 'react';
import type { MaxPrice, SensitivityTable as Table } from '@immo-sim/engine';
import { formatEur, formatNum } from '@/lib/format';
import { formatMaxPrice } from './solver-result';

const pp = (x: number) =>
  x === 0 ? '±0' : `${x > 0 ? '+' : '−'}${formatNum(Math.abs(x) * 100)} pp`;
const rel = (x: number) =>
  x === 0 ? '±0 %' : `${x > 0 ? '+' : '−'}${formatNum(Math.abs(x) * 100)} %`;

/** Heatmap bucket relative to the offer price. */
function cellClass(m: MaxPrice, offer: number): string {
  if (m === null) return 'bg-red-300 text-red-950';
  if (m === 'unbounded') return 'bg-emerald-400 text-emerald-950';
  const d = m / offer - 1;
  if (d <= -0.3) return 'bg-red-300 text-red-950';
  if (d <= -0.15) return 'bg-red-200 text-red-950';
  if (d < 0) return 'bg-red-100 text-red-900';
  if (d < 0.15) return 'bg-emerald-100 text-emerald-900';
  if (d < 0.3) return 'bg-emerald-200 text-emerald-950';
  return 'bg-emerald-300 text-emerald-950';
}

export function SensitivityTable({
  table,
  offerPrice,
  criterionLabels,
}: {
  table: Table;
  offerPrice: number;
  criterionLabels: string[];
}) {
  const centre = Math.max(0, table.exitMultiple.indexOf(0));
  const [tab, setTab] = useState(centre);
  const grid = table.cells[tab]!;
  return (
    <section className="space-y-3" aria-label="Sensitivität">
      <div role="tablist" className="flex gap-1 border-b border-slate-200">
        {table.exitMultiple.map((e, i) => (
          <button
            key={i}
            role="tab"
            aria-selected={i === tab}
            onClick={() => setTab(i)}
            className={`-mb-px rounded-t border px-3 py-1.5 text-sm ${
              i === tab
                ? 'border-slate-200 border-b-white bg-white font-medium'
                : 'border-transparent text-slate-500 hover:text-slate-800'
            }`}
          >
            Exit-Faktor {rel(e)}
          </button>
        ))}
      </div>
      <div className="overflow-x-auto">
        <table className="text-sm">
          <thead>
            <tr>
              <th className="px-3 py-2 text-left text-xs font-medium text-slate-500">
                Zins ↓ / Mietwachstum →
              </th>
              {table.rentGrowth.map((g, j) => (
                <th key={j} className="px-3 py-2 text-right text-xs font-medium text-slate-500">
                  {pp(g)}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {grid.map((row, r) => (
              <tr key={r}>
                <th className="px-3 py-2 text-left text-xs font-medium text-slate-500">
                  {pp(table.rates[r]!)}
                </th>
                {row.map((c, g) => (
                  <td
                    key={g}
                    className={`min-w-32 border border-white px-3 py-2 text-right tabular-nums ${cellClass(c.maxPrice, offerPrice)} ${
                      table.rates[r] === 0 && table.rentGrowth[g] === 0 ? 'font-semibold' : ''
                    }`}
                    title={
                      c.bindingIndex !== null
                        ? `bindend: ${criterionLabels[c.bindingIndex] ?? ''}`
                        : undefined
                    }
                  >
                    {formatMaxPrice(c.maxPrice)}
                    {c.bindingIndex !== null && criterionLabels.length > 1 && (
                      <sup className="ml-0.5 text-[10px] opacity-70">{c.bindingIndex + 1}</sup>
                    )}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="text-xs text-slate-500">
        Farbe: Abstand zum Angebotspreis {formatEur(offerPrice)} (rot darunter, grün darüber).
        Hochzahl = bindendes Kriterium ({criterionLabels.map((l, i) => `${i + 1}: ${l}`).join('; ')}
        ). {table.evaluations} Modellläufe · {formatNum(table.runtimeMs / 1000)} s Rechenzeit
        {table.warnings.length > 0 && ` · ${table.warnings.length} Monotonie-Warnung(en)`}
      </p>
    </section>
  );
}
