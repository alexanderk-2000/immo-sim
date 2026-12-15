'use client';

import { useMemo, useState } from 'react';
import {
  HISTORICAL_SCENARIOS,
  scenarioInputSchema,
  type GameSource,
  type HistoricalScenarioId,
} from '@immo-sim/engine';
import { DecisionLog } from '@/components/game/decision-log';
import { EventCard } from '@/components/game/event-card';
import { GameChart, GameKpis, GameResult, sourceLabel } from '@/components/game/game-dashboard';
import { RuleMode } from '@/components/game/rule-mode';
import { useGame } from '@/components/game/use-game';
import { ScenarioTabs, btnClass } from '@/components/results/scenario-tabs';
import { useScenarios } from '@/lib/scenario-store';

const primary =
  'rounded-md bg-slate-900 px-3 py-1.5 text-sm font-medium text-white hover:bg-slate-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-600 disabled:opacity-50';

type PickerKind = 'random' | 'p10' | 'p50' | 'p90' | 'historical';
const QUANTILE_PATHS = 1000;

function PathPicker({ onStart }: { onStart: (s: GameSource) => void }) {
  const [kind, setKind] = useState<PickerKind>('random');
  const [seed, setSeed] = useState(42);
  const [pathIndex, setPathIndex] = useState(1);
  const [scenarioId, setScenarioId] = useState<HistoricalScenarioId>('zinsanstieg-2022');
  const options: { k: PickerKind; label: string }[] = [
    { k: 'random', label: 'Zufall' },
    { k: 'p10', label: 'P10 (schlecht)' },
    { k: 'p50', label: 'P50 (median)' },
    { k: 'p90', label: 'P90 (gut)' },
    { k: 'historical', label: 'Historisch' },
  ];
  function start() {
    if (kind === 'random') onStart({ kind: 'random', seed, pathIndex: pathIndex - 1 });
    else if (kind === 'historical') onStart({ kind: 'historical', scenarioId });
    else
      onStart({
        kind: 'quantile',
        q: kind === 'p10' ? 0.1 : kind === 'p50' ? 0.5 : 0.9,
        seed,
        paths: QUANTILE_PATHS,
      });
  }
  return (
    <section className="space-y-3 rounded-lg border border-slate-200 bg-white p-4">
      <h2 className="font-semibold">Pfad wählen</h2>
      <div role="radiogroup" aria-label="Pfad" className="flex flex-wrap gap-2">
        {options.map((o) => (
          <button
            key={o.k}
            type="button"
            role="radio"
            aria-checked={kind === o.k}
            onClick={() => setKind(o.k)}
            className={`rounded-md px-3 py-1.5 text-sm ${
              kind === o.k
                ? 'bg-sky-700 text-white'
                : 'bg-slate-100 text-slate-800 hover:bg-slate-200'
            }`}
          >
            {o.label}
          </button>
        ))}
      </div>
      <div className="flex flex-wrap items-center gap-3 text-sm">
        {kind !== 'historical' && (
          <label className="flex items-center gap-1">
            Seed
            <input
              type="number"
              min={0}
              value={seed}
              onChange={(e) => setSeed(Math.max(0, Math.floor(Number(e.target.value) || 0)))}
              className="w-24 rounded border border-slate-300 px-2 py-1"
            />
          </label>
        )}
        {kind === 'random' && (
          <>
            <label className="flex items-center gap-1">
              Pfad-Nr.
              <input
                type="number"
                min={1}
                value={pathIndex}
                onChange={(e) => setPathIndex(Math.max(1, Math.floor(Number(e.target.value) || 1)))}
                className="w-24 rounded border border-slate-300 px-2 py-1"
              />
            </label>
            <button
              type="button"
              className={btnClass}
              onClick={() => setPathIndex(1 + Math.floor(Math.random() * 10_000))}
            >
              Würfeln
            </button>
          </>
        )}
        {kind === 'historical' && (
          <select
            aria-label="Historisches Szenario"
            value={scenarioId}
            onChange={(e) => setScenarioId(e.target.value as HistoricalScenarioId)}
            className="rounded border border-slate-300 px-2 py-1"
          >
            {HISTORICAL_SCENARIOS.map((h) => (
              <option key={h.id} value={h.id}>
                {h.label}
              </option>
            ))}
          </select>
        )}
        <button type="button" className={primary} onClick={start}>
          Spiel starten
        </button>
      </div>
      <p className="text-xs text-slate-500">
        {kind === 'historical'
          ? (HISTORICAL_SCENARIOS.find((h) => h.id === scenarioId)?.description ?? '') +
            ' Zeitreihen gerundet (Bundesbank, Destatis, Mietindizes), Status „unsicher/Annahme“.'
          : kind === 'random'
            ? 'Ein Pfad der Monte-Carlo-Simulation (gleiche Zufallszahlen wie dort).'
            : `Der Pfad, dessen Endvermögen dem Quantil unter ${QUANTILE_PATHS.toLocaleString('de-DE')} Monte-Carlo-Pfaden am nächsten liegt.`}
      </p>
    </section>
  );
}

export default function SpielPage() {
  const store = useScenarios();
  const [tab, setTab] = useState<'spiel' | 'regeln'>('spiel');
  const rawKey = JSON.stringify(store.active.scenario);
  const parsed = useMemo(() => scenarioInputSchema.safeParse(JSON.parse(rawKey)), [rawKey]);
  const scenario = parsed.success ? parsed.data : null;
  const game = useGame(store.active.id, scenario);

  if (!store.hydrated) return <p className="text-slate-500">Lade Szenario …</p>;

  const v = game.view;
  const s = game.state;
  const pending = s?.pendingEvents ?? [];
  const optional = v?.upcoming.filter((e) => !e.required) ?? [];

  return (
    <div className="space-y-6">
      <header>
        <p className="text-sm font-medium text-slate-500">Phase 3 · Spielmodus & Entscheidungen</p>
        <h1 className="mt-1 text-3xl font-semibold">Spielmodus</h1>
        <p className="mt-2 max-w-3xl text-slate-700">
          Erlebe die Haltedauer Jahr für Jahr auf einem Marktpfad: Zinsbindungsende, Mieterwechsel,
          fällige Bauteile – und entscheide, ob du hältst, verkaufst oder nachbeleihst.
        </p>
      </header>
      <ScenarioTabs />
      <div role="tablist" aria-label="Modus" className="flex gap-1 border-b border-slate-200">
        {(
          [
            ['spiel', 'Spiel'],
            ['regeln', 'Regel-Modus'],
          ] as const
        ).map(([k, label]) => (
          <button
            key={k}
            type="button"
            role="tab"
            aria-selected={tab === k}
            onClick={() => setTab(k)}
            className={`-mb-px border-b-2 px-4 py-2 text-sm font-medium ${
              tab === k
                ? 'border-sky-700 text-sky-800'
                : 'border-transparent text-slate-600 hover:text-slate-900'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {!scenario ? (
        <p role="alert" className="text-sm text-red-700">
          Das aktive Szenario ist unvollständig oder ungültig. Bitte unter „Eingabe“ korrigieren.
        </p>
      ) : tab === 'regeln' ? (
        <RuleMode scenario={scenario} />
      ) : (
        <>
          {game.error && (
            <p role="alert" className="text-sm text-red-700">
              {game.error}
            </p>
          )}
          {!s || !v ? (
            <PathPicker onStart={game.start} />
          ) : (
            <>
              <section className="flex flex-wrap items-center justify-between gap-3">
                <p className="text-sm text-slate-600">
                  {sourceLabel(s.source)} · Jahr{' '}
                  <strong data-testid="game-year">{s.currentYear}</strong> von{' '}
                  {s.input.simulation.horizonYears}
                  {s.currentYear > 0 && ` (${s.input.simulation.startYear + s.currentYear - 1})`}
                </p>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    className={primary}
                    disabled={s.ended || pending.length > 0}
                    onClick={() => game.next(1)}
                  >
                    Nächstes Jahr
                  </button>
                  <button
                    type="button"
                    className={btnClass}
                    disabled={s.ended || pending.length > 0}
                    onClick={() => game.next(5)}
                  >
                    5 Jahre vorspulen
                  </button>
                  <button
                    type="button"
                    className={btnClass}
                    disabled={s.history.length === 0}
                    onClick={game.back}
                  >
                    Zurück
                  </button>
                  <button type="button" className={btnClass} onClick={game.reset}>
                    Neues Spiel
                  </button>
                </div>
              </section>

              <GameResult v={v} />
              <GameKpis v={v} />

              {pending.length > 0 && (
                <section aria-labelledby="ev-h" className="space-y-3">
                  <h2 id="ev-h" className="text-lg font-semibold">
                    Ereignisse {s.input.simulation.startYear + s.currentYear}
                  </h2>
                  {pending.map((e) => (
                    <EventCard key={e.id} event={e} onChoose={game.choose} />
                  ))}
                </section>
              )}

              <section
                aria-label="Verlauf"
                className="rounded-lg border border-slate-200 bg-white p-3"
              >
                <GameChart v={v} />
                {v.yearsSoFar.length === 0 && (
                  <p className="p-6 text-center text-sm text-slate-500">
                    Das Diagramm wächst mit jedem gespielten Jahr.
                  </p>
                )}
              </section>

              {optional.map((e) => (
                <EventCard key={e.id} event={e} onChoose={game.choose} />
              ))}

              <section aria-labelledby="log-h" className="space-y-2">
                <h2 id="log-h" className="text-lg font-semibold">
                  Entscheidungsprotokoll
                </h2>
                <DecisionLog entries={s.decisions} />
              </section>
            </>
          )}
        </>
      )}
    </div>
  );
}
