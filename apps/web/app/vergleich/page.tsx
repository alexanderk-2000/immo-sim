'use client';

import Link from 'next/link';
import { useMemo } from 'react';
import type { PathResult, ScenarioInput } from '@immo-sim/engine';
import { overlayOption } from '@/components/results/chart-options';
import { InvalidScenario } from '@/components/results/invalid-scenario';
import { bestIndex, buildKpis, formatKpiValue, type Kpi } from '@/components/results/kpis';
import { ResultChart } from '@/components/results/result-chart';
import { btnClass } from '@/components/results/scenario-tabs';
import { computeOutcome, type Outcome } from '@/components/results/use-outcome';
import { formatEur, formatPct } from '@/lib/format';
import { MAX_SCENARIOS, useScenarios } from '@/lib/scenario-store';

const KPI_ROWS = [
  'equity0',
  'irr',
  'em',
  'coc',
  'breakEven',
  'minLiq',
  'wealthProp',
  'wealthEtf',
  'delta',
  'saleTax',
  'dscrMin',
  'maxShortfall',
] as const;

interface DiffRow {
  label: string;
  values: string[];
}

const AFA: Record<string, string> = {
  linear: 'linear (§ 7 Abs. 4)',
  degressive_7_5a: 'degressiv (§ 7 Abs. 5a)',
};

function diffRows(items: { s: ScenarioInput; exitYear: number }[]): DiffRow[] {
  const row = (label: string, f: (s: ScenarioInput, exitYear: number) => string): DiffRow => ({
    label,
    values: items.map((i) => f(i.s, i.exitYear)),
  });
  return [
    row('Kaufpreis', (s) => formatEur(s.purchase.price)),
    row('Darlehen gesamt', (s) =>
      formatEur(s.financing.tranches.reduce((a, t) => a + t.principal, 0)),
    ),
    row('Zins (1. Tranche)', (s) => formatPct(s.financing.tranches[0]?.interestRate ?? 0)),
    row('Tilgung (1. Tranche)', (s) => {
      const t = s.financing.tranches[0];
      return t && t.type === 'annuity' ? formatPct(t.initialRepaymentRate) : '–';
    }),
    row('Kaltmiete (€/Monat)', (s) =>
      formatEur(s.property.units.reduce((a, u) => a + u.lease.currentMonthlyColdRent, 0)),
    ),
    row(
      'AfA-Methode',
      (s) => AFA[s.investor.depreciation.method] ?? s.investor.depreciation.method,
    ),
    row('Haltedauer', (s, y) =>
      s.exit.holdingPeriod === 'optimal' ? `optimal (${y} J.)` : `${s.exit.holdingPeriod} J.`,
    ),
  ];
}

export default function VergleichPage() {
  const store = useScenarios();
  const keys = store.scenarios.map((s) => JSON.stringify(s.scenario));
  const joined = keys.join('\u0000');
  const outcomes = useMemo<Outcome[]>(
    () => joined.split('\u0000').map((k) => computeOutcome(k)),
    [joined],
  );

  const valid = store.scenarios
    .map((s, i) => ({ stored: s, idx: i, outcome: outcomes[i]! }))
    .flatMap((e) => (e.outcome.ok ? [{ ...e, outcome: e.outcome }] : []));
  const invalid = store.scenarios
    .map((s, i) => ({ stored: s, outcome: outcomes[i]! }))
    .filter((e) => !e.outcome.ok);

  const kpis: Kpi[][] = valid.map((v) => buildKpis(v.outcome.result));
  const maxYears = Math.max(1, ...valid.map((v) => v.outcome.result.years.length));
  const names = valid.map((v) => `${v.idx + 1}. ${v.stored.scenario.name || 'Ohne Namen'}`);

  const series = (pick: (r: PathResult, i: number) => number | null) =>
    valid.map((v, k) => ({
      name: names[k]!,
      data: Array.from({ length: maxYears }, (_, i) => pick(v.outcome.result, i)),
    }));
  const optNet = useMemo(
    () =>
      overlayOption(
        maxYears,
        series((r, i) => r.years[i]?.netWorth ?? null),
        'line',
      ),
    [joined],
  );
  const optLiq = useMemo(
    () =>
      overlayOption(
        maxYears,
        series((r, i) => r.years[i]?.cumulativeLiquidity ?? null),
        'line',
      ),
    [joined],
  );
  const optCf = useMemo(
    () =>
      overlayOption(
        maxYears,
        series((r, i) => r.years[i]?.cashFlowAfterTax ?? null),
        'bar',
      ),
    [joined],
  );

  if (!store.hydrated) return <p className="text-slate-500">Lade Szenarien …</p>;

  const diff = diffRows(
    valid.map((v) => ({ s: v.outcome.scenario, exitYear: v.outcome.result.summary.exitYear })),
  );
  const labelOf = (id: string) => kpis[0]?.find((k) => k.id === id);

  return (
    <div className="space-y-8">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-sm font-medium text-slate-500">Bis zu {MAX_SCENARIOS} Szenarien</p>
          <h1 className="mt-1 text-3xl font-semibold">Szenariovergleich</h1>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            className={btnClass}
            disabled={!store.canAdd}
            onClick={() => store.addScenario()}
          >
            Aktives Szenario duplizieren
          </button>
          <Link href="/eingabe" className={btnClass}>
            Szenarien bearbeiten
          </Link>
        </div>
      </header>

      <ul className="flex flex-wrap gap-2 text-sm">
        {store.scenarios.map((s, i) => (
          <li
            key={s.id}
            className="flex items-center gap-2 rounded-md border border-slate-200 bg-white px-3 py-1.5"
          >
            <span className="font-medium">
              {i + 1}. {s.scenario.name || 'Ohne Namen'}
            </span>
            <Link
              href="/eingabe"
              onClick={() => store.setActive(s.id)}
              className="text-sky-700 underline"
            >
              bearbeiten
            </Link>
          </li>
        ))}
      </ul>

      {store.scenarios.length < 2 && (
        <p className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">
          Für einen Vergleich werden mindestens zwei Szenarien benötigt. Dupliziere das aktive
          Szenario (Button oben) und passe die Kopie unter{' '}
          <Link href="/eingabe" className="underline">
            Eingabe
          </Link>{' '}
          an.
        </p>
      )}

      {invalid.map((e) => (
        <InvalidScenario
          key={e.stored.id}
          name={e.stored.scenario.name}
          issues={e.outcome.ok ? [] : e.outcome.issues}
        />
      ))}

      {valid.length > 0 && (
        <>
          <section aria-labelledby="kpi-h" className="space-y-3">
            <h2 id="kpi-h" className="text-lg font-semibold">
              Kennzahlen im Vergleich
            </h2>
            <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white">
              <table className="min-w-full text-sm tabular-nums">
                <thead>
                  <tr className="bg-slate-100">
                    <th scope="col" className="px-3 py-2 text-left font-medium">
                      Kennzahl
                    </th>
                    {names.map((n) => (
                      <th key={n} scope="col" className="px-3 py-2 text-right font-medium">
                        {n}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {KPI_ROWS.map((id) => {
                    const meta = labelOf(id);
                    if (!meta) return null;
                    const best = valid.length > 1 ? bestIndex(kpis, id) : undefined;
                    return (
                      <tr key={id} className="border-t border-slate-100">
                        <th
                          scope="row"
                          title={meta.tip}
                          className="px-3 py-1.5 text-left font-normal"
                        >
                          {meta.label}
                        </th>
                        {kpis.map((list, k) => {
                          const kpi = list.find((x) => x.id === id)!;
                          const isBest = best === k;
                          const neg = kpi.fmt === 'eur' && kpi.value !== null && kpi.value < 0;
                          return (
                            <td
                              key={k}
                              data-best={isBest || undefined}
                              className={`px-3 py-1.5 text-right ${
                                isBest ? 'bg-emerald-50 font-semibold text-emerald-900' : ''
                              } ${neg && !isBest ? 'text-red-700' : ''}`}
                            >
                              {formatKpiValue(kpi)}
                              {isBest && <span className="sr-only"> (bester Wert)</span>}
                            </td>
                          );
                        })}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <p className="text-xs text-slate-500">
              Grün: bester Wert je Kennzahl (sofern wertbar).
            </p>
          </section>

          <section aria-labelledby="chart-h" className="space-y-3">
            <h2 id="chart-h" className="text-lg font-semibold">
              Verläufe im Vergleich
            </h2>
            <div className="grid gap-4 lg:grid-cols-2">
              <figure className="rounded-lg border border-slate-200 bg-white p-4">
                <figcaption className="mb-1 text-sm font-semibold">Nettovermögen</figcaption>
                <ResultChart
                  option={optNet}
                  ariaLabel="Nettovermögen je Jahr, Szenarien überlagert"
                />
              </figure>
              <figure className="rounded-lg border border-slate-200 bg-white p-4">
                <figcaption className="mb-1 text-sm font-semibold">
                  Kumulierte Liquidität
                </figcaption>
                <ResultChart
                  option={optLiq}
                  ariaLabel="Kumulierte Liquidität je Jahr, Szenarien überlagert"
                />
              </figure>
              <figure className="rounded-lg border border-slate-200 bg-white p-4 lg:col-span-2">
                <figcaption className="mb-1 text-sm font-semibold">
                  Cashflow nach Steuern
                </figcaption>
                <ResultChart
                  option={optCf}
                  ariaLabel="Cashflow nach Steuern je Jahr, Szenarien nebeneinander"
                />
              </figure>
            </div>
          </section>

          <section aria-labelledby="diff-h" className="space-y-3">
            <h2 id="diff-h" className="text-lg font-semibold">
              Wichtige Eingaben
            </h2>
            <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white">
              <table className="min-w-full text-sm tabular-nums">
                <thead>
                  <tr className="bg-slate-100">
                    <th scope="col" className="px-3 py-2 text-left font-medium">
                      Eingabe
                    </th>
                    {names.map((n) => (
                      <th key={n} scope="col" className="px-3 py-2 text-right font-medium">
                        {n}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {diff.map((r) => {
                    const differs = new Set(r.values).size > 1;
                    return (
                      <tr key={r.label} className="border-t border-slate-100">
                        <th scope="row" className="px-3 py-1.5 text-left font-normal">
                          {r.label}
                        </th>
                        {r.values.map((v, k) => (
                          <td
                            key={k}
                            className={`px-3 py-1.5 text-right ${differs ? 'bg-amber-50 font-medium' : ''}`}
                          >
                            {v}
                          </td>
                        ))}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <p className="text-xs text-slate-500">
              Gelb: Wert unterscheidet sich zwischen den Szenarien.
            </p>
          </section>
        </>
      )}
    </div>
  );
}
