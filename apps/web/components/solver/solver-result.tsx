import type { MaxPrice, SolveResult, SolverCriterion } from '@immo-sim/engine';
import { formatEur, formatNum, formatPct } from '@/lib/format';

export function formatMaxPrice(m: MaxPrice): string {
  if (m === null) return 'nie erfüllt';
  if (m === 'unbounded') return 'unbegrenzt';
  return formatEur(m);
}

function formatValue(c: SolverCriterion, v: number | null): string {
  if (v === null || !Number.isFinite(v)) return '–';
  switch (c.kind) {
    case 'pBeatsEtf':
    case 'pTopUp':
    case 'irrP50':
      return formatPct(v);
    case 'cfYear1Monthly':
      return `${formatEur(v)}/Monat`;
    case 'p50VsEtf':
      return `${v >= 0 ? '+' : ''}${formatEur(v)} vs. ETF`;
    case 'maxShortfallP90':
      return formatEur(v);
  }
}

function Kpi({
  label,
  value,
  sub,
  tone,
}: {
  label: string;
  value: string;
  sub?: string;
  tone?: 'pos' | 'neg';
}) {
  return (
    <div className="rounded-lg border border-slate-200 bg-white p-4">
      <p className="text-xs font-medium text-slate-500">{label}</p>
      <p
        className={`mt-1 text-2xl font-semibold tabular-nums ${
          tone === 'pos' ? 'text-emerald-700' : tone === 'neg' ? 'text-red-700' : ''
        }`}
      >
        {value}
      </p>
      {sub && <p className="mt-0.5 text-xs text-slate-500 tabular-nums">{sub}</p>}
    </div>
  );
}

export function SolverResultCard({ result }: { result: SolveResult }) {
  const delta = result.deltaEur;
  const tone = delta === null ? undefined : delta >= 0 ? 'pos' : 'neg';
  return (
    <section className="space-y-4" aria-label="Ergebnis">
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Kpi
          label="Max. Kaufpreis"
          value={formatMaxPrice(result.maxPrice)}
          sub={
            result.binding
              ? `bindend: ${result.maxPriceByCriterion[result.bindingIndex!]!.label}`
              : undefined
          }
        />
        <Kpi
          label="vs. Angebotspreis"
          value={delta === null ? '–' : `${delta >= 0 ? '+' : ''}${formatEur(delta)}`}
          sub={`Angebot ${formatEur(result.offerPrice)}${
            result.deltaPct === null
              ? ''
              : ` · ${result.deltaPct >= 0 ? '+' : ''}${formatPct(result.deltaPct)}`
          }`}
          {...(tone ? { tone } : {})}
        />
        <Kpi
          label="Kaufpreisfaktor"
          value={result.factor === null ? '–' : `${formatNum(result.factor)}-fach`}
          sub="Max. Kaufpreis / Jahresnettokaltmiete"
        />
        <Kpi
          label="Preis je m²"
          value={result.perSqm === null ? '–' : `${formatEur(result.perSqm)}/m²`}
        />
      </div>

      <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white">
        <table className="w-full text-sm">
          <thead className="bg-slate-50 text-left text-xs text-slate-500">
            <tr>
              <th className="px-4 py-2 font-medium">Kriterium</th>
              <th className="px-4 py-2 text-right font-medium">Max. Kaufpreis</th>
              <th className="px-4 py-2 text-right font-medium">Wert beim Max.-Preis</th>
              <th className="px-4 py-2 text-right font-medium">Schritte</th>
            </tr>
          </thead>
          <tbody>
            {result.maxPriceByCriterion.map((c, i) => {
              const binding = i === result.bindingIndex;
              return (
                <tr
                  key={i}
                  className={binding ? 'bg-amber-50 font-semibold' : 'border-t border-slate-100'}
                  data-binding={binding || undefined}
                >
                  <td className="px-4 py-2">
                    {c.label}
                    {binding && (
                      <span className="ml-2 rounded bg-amber-200 px-1.5 py-0.5 text-xs font-medium text-amber-900">
                        bindend
                      </span>
                    )}
                  </td>
                  <td className="px-4 py-2 text-right tabular-nums">
                    {c.maxPrice === 'unbounded'
                      ? `> ${formatEur(result.offerPrice * 16)}`
                      : formatMaxPrice(c.maxPrice)}
                  </td>
                  <td className="px-4 py-2 text-right tabular-nums">
                    {formatValue(c.criterion, c.valueAtMax)}
                  </td>
                  <td className="px-4 py-2 text-right tabular-nums">{c.iterations}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <p className="text-xs text-slate-500">
        {result.evaluations} Modellläufe · {result.iterations} Suchschritte ·{' '}
        {formatNum(result.runtimeMs / 1000)} s Rechenzeit
      </p>
      {result.warnings.map((w, i) => (
        <p
          key={i}
          className="rounded border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900"
        >
          {w.message}
        </p>
      ))}
    </section>
  );
}
