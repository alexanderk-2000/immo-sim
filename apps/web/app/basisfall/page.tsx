'use client';

import Link from 'next/link';
import { useState } from 'react';
import { AssumptionsPanel } from '@/components/results/assumptions-panel';
import { BasisCharts } from '@/components/results/basis-charts';
import { InvalidScenario } from '@/components/results/invalid-scenario';
import { KpiTiles } from '@/components/results/kpi-tiles';
import { buildKpis } from '@/components/results/kpis';
import { ScenarioTabs, btnClass } from '@/components/results/scenario-tabs';
import { useOutcome } from '@/components/results/use-outcome';
import { ColumnLegend, YearTable } from '@/components/results/year-table';
import { exportXlsx } from '@/lib/export';
import { useScenarios } from '@/lib/scenario-store';

export default function BasisfallPage() {
  const store = useScenarios();
  const outcome = useOutcome(store.active.scenario);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!store.hydrated) return <p className="text-slate-500">Lade Szenario …</p>;

  async function onXlsx() {
    if (!outcome.ok) return;
    setBusy(true);
    setError(null);
    try {
      await exportXlsx(outcome.scenario, outcome.result);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Export fehlgeschlagen');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-8">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-sm font-medium text-slate-500">Deterministischer Basisfall</p>
          <h1 className="mt-1 text-3xl font-semibold">
            {store.active.scenario.name || 'Szenario'}
          </h1>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            className={btnClass}
            disabled={!outcome.ok || busy}
            onClick={onXlsx}
          >
            Excel exportieren
          </button>
          <button type="button" className={btnClass} onClick={() => store.exportJson()}>
            JSON exportieren
          </button>
          <Link href="/basisfall/report" className={btnClass}>
            PDF-Bericht
          </Link>
        </div>
      </header>
      <ScenarioTabs />
      {error && (
        <p role="alert" className="text-sm text-red-700">
          {error}
        </p>
      )}

      {!outcome.ok ? (
        <InvalidScenario name={store.active.scenario.name} issues={outcome.issues} />
      ) : (
        <>
          <section aria-labelledby="kpi-h" className="space-y-3">
            <h2 id="kpi-h" className="text-lg font-semibold">
              Kennzahlen
            </h2>
            <KpiTiles kpis={buildKpis(outcome.result)} />
          </section>
          <section aria-labelledby="chart-h" className="space-y-3">
            <h2 id="chart-h" className="text-lg font-semibold">
              Verläufe
            </h2>
            <BasisCharts result={outcome.result} />
          </section>
          <section aria-labelledby="table-h" className="space-y-3">
            <h2 id="table-h" className="text-lg font-semibold">
              Jahrestabelle
            </h2>
            <p className="text-xs text-slate-500">
              Einnahmen positiv, Ausgaben negativ (rot). Das Verkaufsjahr ist hervorgehoben. Eine
              Erläuterung je Spalte erscheint beim Überfahren der Spaltenüberschrift.
            </p>
            <YearTable years={outcome.result.years} exitYear={outcome.result.summary.exitYear} />
            <details className="rounded-lg border border-slate-200 bg-white p-3">
              <summary className="cursor-pointer text-sm font-medium">Spaltenerläuterungen</summary>
              <div className="mt-3">
                <ColumnLegend />
              </div>
            </details>
          </section>
          <section aria-labelledby="ass-h" className="space-y-3">
            <h2 id="ass-h" className="text-lg font-semibold">
              Verwendete Annahmen
            </h2>
            <AssumptionsPanel
              scenario={outcome.scenario}
              exitYear={outcome.result.summary.exitYear}
            />
          </section>
        </>
      )}
    </div>
  );
}
