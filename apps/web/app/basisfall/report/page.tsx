'use client';

import Link from 'next/link';
import { AssumptionsPanel } from '@/components/results/assumptions-panel';
import { BasisCharts } from '@/components/results/basis-charts';
import { REPORT_COLUMN_KEYS, YEAR_COLUMNS } from '@/components/results/columns';
import { InvalidScenario } from '@/components/results/invalid-scenario';
import { KpiTiles } from '@/components/results/kpi-tiles';
import { buildKpis } from '@/components/results/kpis';
import { btnClass } from '@/components/results/scenario-tabs';
import { useOutcome } from '@/components/results/use-outcome';
import { YearTable } from '@/components/results/year-table';
import { useScenarios } from '@/lib/scenario-store';

const DISCLAIMER =
  'Keine Steuer- oder Anlageberatung. Alle Ergebnisse sind Modellrechnungen auf Basis der angegebenen Annahmen und keine Prognose.';

export default function ReportPage() {
  const store = useScenarios();
  const outcome = useOutcome(store.active.scenario);
  if (!store.hydrated) return <p className="text-slate-500">Lade Szenario …</p>;

  return (
    <div className="report space-y-6">
      <div className="no-print flex flex-wrap items-center gap-2 print:hidden">
        <button type="button" className={btnClass} onClick={() => window.print()}>
          Drucken / Als PDF speichern
        </button>
        <Link href="/basisfall" className={btnClass}>
          Zurück zum Basisfall
        </Link>
        <span className="text-xs text-slate-500">
          Im Druckdialog „Als PDF speichern“ wählen; Hintergrundgrafiken aktivieren.
        </span>
      </div>
      {!outcome.ok ? (
        <InvalidScenario name={store.active.scenario.name} issues={outcome.issues} />
      ) : (
        <ReportBody outcome={outcome} />
      )}
    </div>
  );
}

function ReportBody({
  outcome,
}: {
  outcome: Extract<ReturnType<typeof useOutcome>, { ok: true }>;
}) {
  const { scenario, result } = outcome;
  const exitYear = result.summary.exitYear;
  const shown = result.years.filter((y) => y.year <= 15 || y.year === exitYear);
  const cols = REPORT_COLUMN_KEYS.map((k) => YEAR_COLUMNS.find((c) => c.key === k)!);
  const today = new Intl.DateTimeFormat('de-DE', { dateStyle: 'long' }).format(new Date());
  return (
    <>
      <section className="report-page flex min-h-[60vh] flex-col justify-center rounded-lg border border-slate-200 bg-white p-10 print:min-h-[240mm] print:border-0">
        <p className="text-sm uppercase tracking-wide text-slate-500">
          Immo-Sim · Basisfall-Bericht
        </p>
        <h1 className="mt-3 text-4xl font-semibold">{scenario.name}</h1>
        {scenario.description && <p className="mt-2 text-slate-600">{scenario.description}</p>}
        <dl className="mt-8 grid max-w-md grid-cols-2 gap-y-1 text-sm">
          <dt className="text-slate-500">Erstellt am</dt>
          <dd>{today}</dd>
          <dt className="text-slate-500">Objektart</dt>
          <dd>{scenario.property.kind}</dd>
          <dt className="text-slate-500">Bundesland</dt>
          <dd>{scenario.property.federalState}</dd>
          <dt className="text-slate-500">Haltedauer</dt>
          <dd>{exitYear} Jahre</dd>
        </dl>
        <p className="mt-10 max-w-xl rounded border border-slate-300 p-3 text-sm text-slate-700">
          {DISCLAIMER}
        </p>
      </section>

      <section className="report-page space-y-3">
        <h2 className="text-xl font-semibold">Kennzahlen</h2>
        <KpiTiles kpis={buildKpis(result)} compact />
      </section>

      <section className="report-page space-y-3">
        <h2 className="text-xl font-semibold">Verläufe</h2>
        <BasisCharts result={result} printable height={260} />
      </section>

      <section className="report-page space-y-3">
        <h2 className="text-xl font-semibold">Jahrestabelle</h2>
        <p className="text-xs text-slate-500">
          Jahre 1–15{exitYear > 15 ? ` und Verkaufsjahr ${exitYear}` : ''}. Beträge in €; die
          vollständige Tabelle steht im Excel-Export.
        </p>
        <YearTable years={shown} exitYear={exitYear} columns={cols} sticky={false} />
      </section>

      <section className="report-page space-y-3">
        <h2 className="text-xl font-semibold">Annahmen</h2>
        <AssumptionsPanel scenario={scenario} exitYear={exitYear} />
        <p className="mt-6 border-t border-slate-300 pt-3 text-xs text-slate-600">{DISCLAIMER}</p>
      </section>
    </>
  );
}
