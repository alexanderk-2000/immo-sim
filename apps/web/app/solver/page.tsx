'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import {
  criterionLabel,
  scenarioInputSchema,
  type FinancingMode,
  type SensitivityTable as Table,
  type SolveResult,
} from '@immo-sim/engine';
import {
  CriteriaBuilder,
  DEFAULT_CRITERIA,
  toCriteria,
  type CriteriaDraft,
} from '@/components/solver/criteria-builder';
import { SolverResultCard } from '@/components/solver/solver-result';
import { SensitivityTable } from '@/components/solver/sensitivity-table';
import { formatEur } from '@/lib/format';
import { useScenarios } from '@/lib/scenario-store';
import type { SolverMessage, SolverRequest } from '@/workers/solver.worker';

type Progress =
  | { phase: 'solve'; evaluations: number; price: number; criterionIndex: number }
  | { phase: 'sensitivity'; done: number; total: number; evaluations: number };

const FINANCING: { value: FinancingMode; label: string }[] = [
  { value: 'keepLtv', label: 'Beleihungsauslauf halten (Darlehen ∝ Preis)' },
  { value: 'keepEquity', label: 'Eigenkapital halten (Darlehen gleicht aus)' },
  { value: 'keepLoan', label: 'Darlehensbetrag halten (Eigenkapital gleicht aus)' },
];

export default function SolverPage() {
  const { active, hydrated } = useScenarios();
  const [draft, setDraft] = useState<CriteriaDraft>(DEFAULT_CRITERIA);
  const [paths, setPaths] = useState(2000);
  const [financing, setFinancing] = useState<FinancingMode>('keepLtv');
  const [withSensitivity, setWithSensitivity] = useState(true);
  const [sensPaths, setSensPaths] = useState(500);
  const [running, setRunning] = useState(false);
  const [progress, setProgress] = useState<Progress | null>(null);
  const [result, setResult] = useState<SolveResult | null>(null);
  const [table, setTable] = useState<Table | null>(null);
  const [error, setError] = useState<string | null>(null);
  const workerRef = useRef<Worker | null>(null);
  const reqId = useRef(0);

  const parsed = useMemo(() => scenarioInputSchema.safeParse(active.scenario), [active.scenario]);
  const criteria = useMemo(() => toCriteria(draft), [draft]);
  const invalidCriteria = criteria.some((c) =>
    Object.entries(c).some(([k, v]) => k !== 'kind' && !Number.isFinite(v as number)),
  );

  useEffect(() => () => workerRef.current?.terminate(), []);

  const stop = () => {
    workerRef.current?.terminate();
    workerRef.current = null;
    setRunning(false);
    setProgress(null);
  };

  const run = () => {
    if (!parsed.success || criteria.length === 0) return;
    workerRef.current?.terminate();
    const worker = new Worker(new URL('../../workers/solver.worker.ts', import.meta.url), {
      type: 'module',
    });
    workerRef.current = worker;
    const id = ++reqId.current;
    setRunning(true);
    setResult(null);
    setTable(null);
    setError(null);
    setProgress(null);
    worker.onmessage = (e: MessageEvent<SolverMessage>) => {
      const m = e.data;
      if (m.id !== id) return;
      if (m.type === 'progress') {
        setProgress(
          m.phase === 'solve'
            ? {
                phase: 'solve',
                evaluations: m.evaluations,
                price: m.price,
                criterionIndex: m.criterionIndex,
              }
            : { phase: 'sensitivity', done: m.done, total: m.total, evaluations: m.evaluations },
        );
      } else if (m.type === 'solved') {
        setResult(m.result);
        if (!withSensitivity) stop();
      } else if (m.type === 'sensitivity') {
        setTable(m.table);
        stop();
      } else {
        setError(m.message);
        stop();
      }
    };
    worker.onerror = (e) => {
      setError(e.message || 'Fehler im Rechen-Worker');
      stop();
    };
    const req: SolverRequest = {
      id,
      scenario: active.scenario,
      criteria,
      paths,
      financing,
      sensitivity: withSensitivity,
      sensitivityPaths: sensPaths,
    };
    worker.postMessage(req);
  };

  const offer = parsed.success ? parsed.data.purchase.price : null;

  return (
    <div className="space-y-8">
      <header>
        <p className="text-sm font-medium text-slate-500">Phase 4 · Maximaler Kaufpreis</p>
        <h1 className="mt-1 text-3xl font-semibold">Kaufpreis-Solver</h1>
        <p className="mt-2 max-w-3xl text-slate-600">
          Ermittelt den höchsten Kaufpreis, bei dem alle gewählten Zielkriterien für dein aktives
          Szenario <span className="font-medium">„{active.scenario.name}“</span>
          {offer !== null && <> (Angebotspreis {formatEur(offer)})</>} noch erfüllt sind.
        </p>
      </header>

      {hydrated && !parsed.success && (
        <p className="rounded border border-red-300 bg-red-50 px-4 py-3 text-sm text-red-800">
          Das aktive Szenario ist unvollständig oder ungültig. Bitte unter „Eingabe“ korrigieren.
        </p>
      )}

      <section className="rounded-lg border border-slate-200 bg-white p-5">
        <h2 className="text-lg font-semibold">Zielkriterien</h2>
        <p className="text-sm text-slate-500">
          Mehrere Kriterien werden kombiniert (alle müssen gelten).
        </p>
        <CriteriaBuilder value={draft} onChange={setDraft} disabled={running} />

        <div className="mt-4 grid gap-4 border-t border-slate-100 pt-4 text-sm md:grid-cols-3">
          <label className="block">
            <span className="text-slate-600">Monte-Carlo-Pfade je Auswertung</span>
            <select
              className="mt-1 block w-full rounded border border-slate-300 px-2 py-1"
              value={paths}
              disabled={running}
              onChange={(e) => setPaths(Number(e.target.value))}
            >
              {[500, 1000, 2000, 5000].map((n) => (
                <option key={n} value={n}>
                  {n.toLocaleString('de-DE')}
                </option>
              ))}
            </select>
          </label>
          <label className="block">
            <span className="text-slate-600">Finanzierung bei anderem Preis</span>
            <select
              className="mt-1 block w-full rounded border border-slate-300 px-2 py-1"
              value={financing}
              disabled={running}
              onChange={(e) => setFinancing(e.target.value as FinancingMode)}
            >
              {FINANCING.map((f) => (
                <option key={f.value} value={f.value}>
                  {f.label}
                </option>
              ))}
            </select>
          </label>
          <div>
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={withSensitivity}
                disabled={running}
                onChange={(e) => setWithSensitivity(e.target.checked)}
              />
              <span className="text-slate-600">Sensitivitätstabelle (27 Läufe)</span>
            </label>
            <label className="mt-1 flex items-center gap-2">
              <span className="text-slate-600">Pfade</span>
              <select
                className="rounded border border-slate-300 px-2 py-1"
                value={sensPaths}
                disabled={running || !withSensitivity}
                onChange={(e) => setSensPaths(Number(e.target.value))}
              >
                {[200, 500, 1000].map((n) => (
                  <option key={n} value={n}>
                    {n.toLocaleString('de-DE')}
                  </option>
                ))}
              </select>
            </label>
          </div>
        </div>

        <div className="mt-5 flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={run}
            disabled={running || !parsed.success || criteria.length === 0 || invalidCriteria}
            className="rounded bg-sky-700 px-4 py-2 font-medium text-white hover:bg-sky-800 disabled:cursor-not-allowed disabled:bg-slate-300"
          >
            Max. Kaufpreis berechnen
          </button>
          {running && (
            <button
              type="button"
              onClick={stop}
              className="rounded border border-slate-300 px-3 py-2 text-sm hover:bg-slate-50"
            >
              Abbrechen
            </button>
          )}
          {criteria.length === 0 && (
            <span className="text-sm text-slate-500">Mindestens ein Kriterium wählen.</span>
          )}
          {invalidCriteria && (
            <span className="text-sm text-red-700">Bitte alle Schwellenwerte ausfüllen.</span>
          )}
          {running && (
            <span className="text-sm text-slate-600" role="status" aria-live="polite">
              {progress === null
                ? 'Starte …'
                : progress.phase === 'solve'
                  ? `Suche: Auswertung ${progress.evaluations} · ${criterionLabel(
                      criteria[progress.criterionIndex]!,
                    )} · zuletzt ${formatEur(progress.price)}`
                  : `Sensitivität: ${progress.done}/${progress.total} Zellen · ${progress.evaluations} Auswertungen`}
            </span>
          )}
        </div>
        {running && progress?.phase === 'sensitivity' && (
          <div className="mt-2 h-1.5 w-full overflow-hidden rounded bg-slate-100">
            <div
              className="h-full bg-sky-600 transition-all"
              style={{ width: `${(100 * progress.done) / progress.total}%` }}
            />
          </div>
        )}
        {error && (
          <p className="mt-3 rounded border border-red-300 bg-red-50 px-3 py-2 text-sm text-red-800">
            {error}
          </p>
        )}
      </section>

      {result && (
        <section className="space-y-3">
          <h2 className="text-lg font-semibold">Ergebnis</h2>
          <SolverResultCard result={result} />
        </section>
      )}

      {result && withSensitivity && (
        <section className="space-y-3 rounded-lg border border-slate-200 bg-white p-5">
          <h2 className="text-lg font-semibold">Sensitivität des Max.-Kaufpreises</h2>
          <p className="text-sm text-slate-500">
            Zins: alle Darlehenszinsen, Anschlusszins und Zinsmodell (Start- und Langfristniveau)
            verschoben. Mietwachstum: reale Marktmietsteigerung verschoben. Exit-Faktor:
            Verkaufswert im Exit-Jahr (Vervielfältiger bzw. Wertsteigerung) relativ verändert.
          </p>
          {table ? (
            <SensitivityTable
              table={table}
              offerPrice={result.offerPrice}
              criterionLabels={result.maxPriceByCriterion.map((c) => c.label)}
            />
          ) : (
            <p className="text-sm text-slate-500">Wird berechnet …</p>
          )}
        </section>
      )}

      <aside className="rounded-lg border border-slate-200 bg-slate-50 p-4 text-sm text-slate-600">
        <h2 className="font-semibold text-slate-800">Methode & Genauigkeit</h2>
        <p className="mt-1">
          Je Kriterium wird der Kaufpreis per Intervallschachtelung (Bisektion, beschleunigt durch
          lineare Interpolation) gesucht, bis das Intervall höchstens <strong>500 €</strong> breit
          ist: Der ausgewiesene Preis erfüllt das Kriterium, ein um 500 € höherer nicht mehr. Alle
          Auswertungen nutzen <strong>Common Random Numbers</strong> – dieselben Zufallszahlen
          (Seed, Pfadanzahl) für jeden Preis. Dadurch unterscheiden sich zwei Preise nur durch den
          Preis, nicht durch Simulationsrauschen, und das Kriterium verläuft (nahezu) monoton. Die
          Monte-Carlo-Unsicherheit selbst bleibt: Mit anderem Seed oder mehr Pfaden kann sich das
          Ergebnis um mehr als 500 € verschieben. Nebenkosten skalieren über ihre Sätze,
          Sofortmaßnahmen bleiben gleich; bei Bodenrichtwert-Methode bleibt der Bodenwert absolut.
        </p>
      </aside>
    </div>
  );
}
