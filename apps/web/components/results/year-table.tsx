import type { YearState } from '@immo-sim/engine';
import { YEAR_COLUMNS, groupSpans, type ColFormat, type YearColumn } from './columns';

const nf0 = new Intl.NumberFormat('de-DE', { maximumFractionDigits: 0 });
const nf2 = new Intl.NumberFormat('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const pf = new Intl.NumberFormat('de-DE', {
  style: 'percent',
  minimumFractionDigits: 1,
  maximumFractionDigits: 1,
});

export function formatCell(v: number | null | undefined, fmt: ColFormat): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return '–';
  switch (fmt) {
    case 'eur':
      return nf0.format(Math.round(v) === 0 ? 0 : v);
    case 'ratio':
      return nf2.format(v);
    case 'pct':
      return pf.format(v);
    case 'int':
      return String(v);
  }
}

const GROUP_TONE: Record<string, string> = {
  Zeit: 'bg-slate-200',
  Miete: 'bg-sky-100',
  Bewirtschaftung: 'bg-emerald-100',
  Finanzierung: 'bg-violet-100',
  CapEx: 'bg-amber-100',
  Steuer: 'bg-rose-100',
  Cashflow: 'bg-cyan-100',
  Bilanz: 'bg-lime-100',
  Kennzahlen: 'bg-slate-200',
};

/** Year table with grouped, sticky headers; values de-DE formatted, negatives red, exit year highlighted. */
export function YearTable({
  years,
  exitYear,
  columns = YEAR_COLUMNS,
  maxHeightClass = 'max-h-[70vh]',
  sticky = true,
}: {
  years: readonly YearState[];
  exitYear: number;
  columns?: readonly YearColumn[];
  maxHeightClass?: string;
  sticky?: boolean;
}) {
  const groups = groupSpans(columns);
  return (
    <div
      className={`overflow-auto rounded-lg border border-slate-200 bg-white print:max-h-none print:overflow-visible ${sticky ? maxHeightClass : ''}`}
      tabIndex={0}
      role="region"
      aria-label="Jahrestabelle"
    >
      <table className="min-w-full border-separate border-spacing-0 text-xs tabular-nums print:text-[8pt]">
        <thead>
          <tr>
            {groups.map((g, i) => (
              <th
                key={`${g.id}-${i}`}
                colSpan={g.span}
                className={`${sticky ? 'sticky top-0 z-20' : ''} border-b border-l border-slate-300 px-2 py-1 text-left font-semibold ${GROUP_TONE[g.id]}`}
              >
                {g.id === 'Zeit' ? '' : g.id}
              </th>
            ))}
          </tr>
          <tr>
            {columns.map((col, i) => (
              <th
                key={col.key}
                scope="col"
                title={col.tip}
                aria-label={`${col.label}: ${col.tip}`}
                className={`${sticky ? 'sticky top-[25px] z-20' : ''} cursor-help whitespace-nowrap border-b border-slate-300 bg-slate-100 px-2 py-1.5 text-right font-medium ${i === 0 ? `${sticky ? 'left-0 z-30' : ''} text-left` : ''}`}
              >
                {col.label}
                <span aria-hidden className="ml-0.5 text-slate-400 print:hidden">
                  ⓘ
                </span>
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {years.map((y) => {
            const isExit = y.year === exitYear;
            return (
              <tr
                key={y.year}
                data-exit={isExit || undefined}
                className={isExit ? 'bg-amber-50 font-medium' : 'odd:bg-white even:bg-slate-50/60'}
              >
                {columns.map((col, i) => {
                  const v = y[col.key] as number | null | undefined;
                  const neg = col.fmt === 'eur' && typeof v === 'number' && v < -0.5;
                  return (
                    <td
                      key={col.key}
                      className={`whitespace-nowrap border-b border-slate-100 px-2 py-1 text-right ${neg ? 'text-red-700' : ''} ${i === 0 ? `${sticky ? 'sticky left-0 z-10' : ''} bg-inherit text-left font-medium` : ''}`}
                    >
                      {col.key === 'year' && isExit ? `${v} (Exit)` : formatCell(v, col.fmt)}
                    </td>
                  );
                })}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

/** Explanation list of all columns (also serves as the non-hover accessible legend). */
export function ColumnLegend() {
  return (
    <dl className="grid gap-x-6 gap-y-2 text-sm md:grid-cols-2">
      {YEAR_COLUMNS.map((c) => (
        <div key={c.key} className="break-inside-avoid">
          <dt className="font-medium text-slate-800">
            {c.label} <span className="text-xs font-normal text-slate-500">({c.group})</span>
          </dt>
          <dd className="text-slate-600">{c.tip}</dd>
        </div>
      ))}
    </dl>
  );
}
