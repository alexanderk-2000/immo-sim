'use client';

import Link from 'next/link';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  scenarioInputSchema,
  summarizeMonteCarlo,
  type McDriver,
  type MonteCarloResult,
  type MonteCarloSummary,
  type ScenarioInput,
} from '@immo-sim/engine';
import { LineChart } from '@/components/charts';
import { InvalidScenario } from '@/components/results/invalid-scenario';
import { btnClass } from '@/components/results/scenario-tabs';
import { formatEur, formatNum, formatPct } from '@/lib/format';
import { disposeMcWorkers, runMonteCarloInWorkers, warmUpMcWorkers } from '@/lib/mc-client';
import { pathKey } from '@/lib/paths';
import { useScenarios } from '@/lib/scenario-store';
import { BinnedHistogram, SignedFanChart, TornadoChart } from './mc-charts';

const DRIVER_LABELS: Record<McDriver, string> = {
  interestAtRefix: 'Marktzins bei Ende der Zinsbindung (Ø)',
  inflation: 'Inflation (Ø p. a.)',
  rentGrowth: 'Marktmietwachstum (Ø p. a.)',
  terminalMultiple: 'Kaufpreisfaktor bei Verkauf',
  turnovers: 'Mieterwechsel (Anzahl)',
  capexTotal: 'Instandhaltung & Sonderumlagen (Summe)',
  etfReturn: 'ETF-Rendite (Ø p. a.)',
};

const fmtEur = (v: number) => (Number.isFinite(v) ? formatEur(v) : '–');
const fmtPct = (v: number) => (Number.isFinite(v) ? formatPct(v) : '–');
const fmtInt = new Intl.NumberFormat('de-DE', { maximumFractionDigits: 0 });

interface RunState {
  key: string;
  input: ScenarioInput;
  result: MonteCarloResult;
  summary: MonteCarloSummary;
  ms: number;
  workers: number;
}

function Tile({ label, value, tip }: { label: string; value: string; tip?: string }) {
  return (
    <div title={tip} className="rounded-lg border border-slate-200 bg-white p-3">
      <dt className="text-xs font-medium text-slate-500">{label}</dt>
      <dd className="mt-1 text-xl font-semibold tabular-nums text-slate-900">{value}</dd>
      {tip ? <p className="mt-1 text-xs text-slate-500">{tip}</p> : null}
    </div>
  );
}

function Section({
  id,
  title,
  children,
  note,
}: {
  id: string;
  title: string;
  children: React.ReactNode;
  note?: React.ReactNode;
}) {
  return (
    <section aria-labelledby={id} className="rounded-lg border border-slate-200 bg-white p-4">
      <h2 id={id} className="text-lg font-semibold">
        {title}
      </h2>
      {note ? <p className="mt-1 text-sm text-slate-600">{note}</p> : null}
      <div className="mt-3">{children}</div>
    </section>
  );
}

/** Last simulation year in which any path is still invested (fan charts end there). */
function lastActiveYear(s: MonteCarloSummary): number {
  const p50 = s.fan.netWorth.series[2] ?? [];
  let last = 0;
  p50.forEach((v, t) => {
    if (Number.isFinite(v)) last = t + 1;
  });
  return Math.max(1, last);
}

export default function MonteCarloPage() {
  const store = useScenarios();
  const raw = store.active.scenario;
  const key = useMemo(() => JSON.stringify(raw), [raw]);
  const parsed = useMemo(() => scenarioInputSchema.safeParse(JSON.parse(key) as unknown), [key]);

  const [paths, setPaths] = useState(10_000);
  const [seed, setSeed] = useState<number | null>(null);
  const [buffer, setBuffer] = useState(10_000);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [run, setRun] = useState<RunState | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  useEffect(
    () => () => {
      abortRef.current?.abort();
      disposeMcWorkers();
    },
    [],
  );

  // Warm up the worker pool once per page visit with the first valid scenario.
  const warmed = useRef(false);
  useEffect(() => {
    if (warmed.current || !store.hydrated || !parsed.success) return;
    warmed.current = true;
    warmUpMcWorkers(parsed.data);
  }, [store.hydrated, parsed]);

  if (!store.hydrated) return <p className="text-slate-500">Lade Szenario …</p>;

  const input = parsed.success ? parsed.data : null;
  const effectiveSeed = seed ?? input?.simulation.seed ?? 0;
  const running = progress !== null;

  async function start() {
    if (!input) return;
    abortRef.current?.abort();
    const ac = new AbortController();
    abortRef.current = ac;
    setError(null);
    setProgress({ done: 0, total: paths });
    try {
      const out = await runMonteCarloInWorkers(
        input,
        { paths, seed: effectiveSeed, signal: ac.signal },
        (done, total) => setProgress({ done, total }),
      );
      const summary = summarizeMonteCarlo(out.result, input, { tornado: out.tornado });
      setRun({ key, input, result: out.result, summary, ms: out.ms, workers: out.workers });
    } catch (e) {
      if (!(e instanceof DOMException && e.name === 'AbortError'))
        setError(e instanceof Error ? e.message : String(e));
    } finally {
      if (abortRef.current === ac) {
        abortRef.current = null;
        setProgress(null);
      }
    }
  }

  function cancel() {
    abortRef.current?.abort();
  }

  return (
    <div className="space-y-6">
      <header>
        <p className="text-sm font-medium text-slate-500">Phase 2 · Monte Carlo</p>
        <h1 className="mt-1 text-3xl font-semibold">Monte Carlo</h1>
        <p className="mt-2 max-w-3xl text-slate-600">
          Tausende korrelierte Markt-Pfade (Zins, Inflation, Marktmiete, Kaufpreisfaktor) plus
          objektbezogene Zufallsereignisse (Mieterwechsel, Leerstand, Mietausfall, Bauteilkosten und
          -ausfälle, Sonderumlagen) und ein zufälliger ETF-Verlauf zeigen die Streuung der
          Ergebnisse für das aktive Szenario „{raw.name || 'Szenario'}“.
        </p>
      </header>

      {!parsed.success ? (
        <InvalidScenario
          name={raw.name}
          issues={parsed.error.issues.map((i) => ({
            path: pathKey(i.path as (string | number)[]) || '(Wurzel)',
            message: i.message,
          }))}
        />
      ) : (
        <section
          aria-label="Simulation starten"
          className="flex flex-wrap items-end gap-4 rounded-lg border border-slate-200 bg-white p-4"
        >
          <label className="text-sm">
            <span className="block font-medium text-slate-700">Pfade</span>
            <input
              type="number"
              min={100}
              max={100_000}
              step={1000}
              value={paths}
              onChange={(e) =>
                setPaths(Math.min(100_000, Math.max(100, Math.round(Number(e.target.value) || 0))))
              }
              className="mt-1 w-32 rounded-md border border-slate-300 px-2 py-1 tabular-nums"
            />
          </label>
          <label className="text-sm">
            <span className="block font-medium text-slate-700">Seed</span>
            <input
              type="number"
              min={0}
              step={1}
              value={effectiveSeed}
              onChange={(e) => setSeed(Math.max(0, Math.round(Number(e.target.value) || 0)))}
              className="mt-1 w-32 rounded-md border border-slate-300 px-2 py-1 tabular-nums"
            />
          </label>
          <button
            type="button"
            onClick={start}
            disabled={running}
            className="rounded-md bg-sky-700 px-4 py-1.5 text-sm font-medium text-white hover:bg-sky-800 disabled:opacity-50"
          >
            Simulation starten
          </button>
          {running ? (
            <button type="button" className={btnClass} onClick={cancel}>
              Abbrechen
            </button>
          ) : null}
          <div className="min-w-60 flex-1 text-sm text-slate-600" aria-live="polite">
            {running ? (
              <>
                <progress
                  className="h-2 w-full"
                  max={progress.total}
                  value={progress.done}
                  aria-label="Fortschritt"
                />
                <span>
                  {fmtInt.format(progress.done)} / {fmtInt.format(progress.total)} Pfade
                </span>
              </>
            ) : run ? (
              <span data-testid="mc-timing">
                {fmtInt.format(run.result.paths)} Pfade × {run.result.years} Jahre in{' '}
                {formatNum(run.ms / 1000)} s ({run.workers} Web Worker)
                {run.key !== key ? ' – Szenario seitdem geändert, bitte neu starten.' : ''}
              </span>
            ) : (
              <span>
                Gleicher Seed ⇒ identische Ergebnisse (Common Random Numbers, unabhängig von der
                Anzahl Worker).
              </span>
            )}
          </div>
        </section>
      )}

      {error ? (
        <p
          role="alert"
          className="rounded-md border border-red-300 bg-red-50 p-3 text-sm text-red-900"
        >
          Simulation fehlgeschlagen: {error}
        </p>
      ) : null}

      <Methodology />

      {run ? <Results run={run} buffer={buffer} setBuffer={setBuffer} /> : null}
    </div>
  );
}

function Methodology() {
  return (
    <aside
      aria-label="Methodik"
      className="rounded-lg border border-sky-200 bg-sky-50 p-4 text-sm text-slate-700"
    >
      <p className="font-semibold text-slate-900">Methodik und Lesehilfe</p>
      <ul className="mt-2 list-disc space-y-1 pl-5">
        <li>
          <b>Hauptkennzahl ist die Verteilung des Endvermögens</b> (VOFI): Investor A kauft die
          Immobilie, Investor B legt dasselbe Eigenkapital in einen ETF und zahlt jeden Nachschuss
          von A ebenfalls ein bzw. entnimmt jeden Überschuss. Verglichen wird das Vermögen nach
          Steuern im Verkaufsjahr.
        </li>
        <li>
          Die <b>IRR-Verteilung ist nur ergänzend</b>: Der Mittelwert der simulierten IRRs ist nicht
          die IRR der mittleren Zahlungsreihe (Jensen-Ungleichung, die IRR ist nichtlinear in den
          Cashflows). Für Entscheidungen das Endvermögen bzw. seine Perzentile verwenden.
        </li>
        <li>
          Annahmen der Zufallsereignisse: Mieterwechsel je Einheit und Jahr Bernoulli(p);
          Leerstandsdauer und Mietausfallquote lognormal um den Eingabewert (Streuung 0,5 im
          Logarithmus, Erwartungswert erhalten); Bauteilkosten lognormal; vorzeitiger Ausfall
          Weibull mit Skala = Restnutzungsdauer; Sonderumlage (nur ETW) Bernoulli × €/m² ×
          Wohnfläche; ETF-Rendite lognormal, unkorreliert mit den Marktfaktoren.
        </li>
        <li>
          Der Tornado ist eine deterministische Ein-Faktor-Sensitivität des Basisfalls; die
          Spearman-Tabelle misst den Rangzusammenhang der Pfad-Treiber mit dem Endvermögensvorteil
          (ρ²-Anteile sind nur eine Ranghilfe, keine Varianzzerlegung).
        </li>
      </ul>
      <p className="mt-2">
        Parameter der Marktprozesse und Ereignisse unter{' '}
        <Link href="/eingabe" className="font-medium text-sky-800 underline">
          Eingabe
        </Link>{' '}
        bzw.{' '}
        <Link href="/annahmen" className="font-medium text-sky-800 underline">
          Annahmen
        </Link>
        .
      </p>
    </aside>
  );
}

function Results({
  run,
  buffer,
  setBuffer,
}: {
  run: RunState;
  buffer: number;
  setBuffer: (v: number) => void;
}) {
  const { summary: s, result: r } = run;
  const years = lastActiveYear(s);
  const x = useMemo(
    () => Array.from({ length: years }, (_, t) => r.startYear + t),
    [years, r.startYear],
  );
  const bands = (f: MonteCarloSummary['fan']['netWorth']) => ({
    p5: f.series[0]!.slice(0, years),
    p25: f.series[1]!.slice(0, years),
    p50: f.series[2]!.slice(0, years),
    p75: f.series[3]!.slice(0, years),
    p95: f.series[4]!.slice(0, years),
  });
  const pBuffer = useMemo(() => {
    let n = 0;
    let hit = 0;
    for (const v of r.minCumulativeLiquidity) {
      if (Number.isNaN(v)) continue;
      n++;
      if (v < -buffer) hit++;
    }
    return n > 0 ? hit / n : Number.NaN;
  }, [r, buffer]);
  const t = s.terminal;
  const pctFmt = (v: number) => `${formatNum(v * 100)} %`;

  return (
    <div className="space-y-6" data-testid="mc-results">
      <dl className="grid grid-cols-2 gap-3 md:grid-cols-3 lg:grid-cols-4">
        <Tile
          label="P(Immobilie > ETF)"
          value={fmtPct(s.pPropertyBeatsEtf)}
          tip="Anteil der Pfade mit höherem Endvermögen nach Steuern als der ETF-Sparplan"
        />
        <Tile
          label="Endvermögensvorteil P50"
          value={fmtEur(t.advantage.p50)}
          tip={`P10 ${fmtEur(t.advantage.p10)} · P90 ${fmtEur(t.advantage.p90)}`}
        />
        <Tile
          label="P(Nachschuss)"
          value={fmtPct(s.pTopUp)}
          tip="Kumulierte Liquidität irgendwann < 0"
        />
        <div className="rounded-lg border border-slate-200 bg-white p-3">
          <dt className="text-xs font-medium text-slate-500">P(Nachschuss über Puffer)</dt>
          <dd className="mt-1 text-xl font-semibold tabular-nums text-slate-900">
            {fmtPct(pBuffer)}
          </dd>
          <label className="mt-1 flex items-center gap-2 text-xs text-slate-500">
            Puffer €
            <input
              type="number"
              min={0}
              step={1000}
              value={buffer}
              onChange={(e) => setBuffer(Math.max(0, Number(e.target.value) || 0))}
              className="w-24 rounded border border-slate-300 px-1 py-0.5 tabular-nums"
              aria-label="Liquiditätspuffer in Euro"
            />
          </label>
        </div>
        <Tile
          label="Max. Unterdeckung P90"
          value={fmtEur(s.maxShortfall.p90)}
          tip="Tiefster Stand der kumulierten Liquidität je Pfad, 90-%-Quantil"
        />
        <Tile
          label="Endvermögen Immobilie P50"
          value={fmtEur(t.property.p50)}
          tip={`P10 ${fmtEur(t.property.p10)} · P90 ${fmtEur(t.property.p90)}`}
        />
        <Tile
          label="Endvermögen ETF P50"
          value={fmtEur(t.etf.p50)}
          tip={`P10 ${fmtEur(t.etf.p10)} · P90 ${fmtEur(t.etf.p90)}`}
        />
        <Tile
          label="IRR nach Steuern P50 (ergänzend)"
          value={fmtPct(s.irr.p50)}
          tip={`P10 ${fmtPct(s.irr.p10)} · P90 ${fmtPct(s.irr.p90)}`}
        />
      </dl>

      <Section
        id="terminal-h"
        title="Endvermögen nach Steuern im Verkaufsjahr"
        note={
          t.property.sd < 1e-6 * Math.max(1, Math.abs(t.property.mean))
            ? 'Hinweis: Das Endvermögen der Immobilie streut hier nicht, weil der Marktwert mit fester Wertsteigerung („growth“) angesetzt ist und die laufenden Cashflows im VOFI-Vergleich vom ETF-Investor gespiegelt werden. Die Unsicherheit steckt dann vollständig in der Differenz. Für einen marktabhängigen Wert den Wertansatz „Kaufpreisfaktor“ wählen.'
            : undefined
        }
      >
        <div className="overflow-x-auto">
          <table className="w-full text-sm tabular-nums">
            <thead>
              <tr className="border-b border-slate-200 text-left text-slate-500">
                <th className="py-1 pr-4 font-medium">Kennzahl</th>
                {['P5', 'P10', 'P25', 'P50', 'P75', 'P90', 'P95', 'Mittelwert'].map((h) => (
                  <th key={h} className="py-1 pr-4 text-right font-medium">
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {(
                [
                  ['Immobilie', t.property],
                  ['ETF-Sparplan', t.etf],
                  ['Differenz Immobilie − ETF', t.advantage],
                ] as const
              ).map(([label, v]) => (
                <tr key={label} className="border-b border-slate-100">
                  <th scope="row" className="py-1 pr-4 text-left font-medium">
                    {label}
                  </th>
                  {[v.p5, v.p10, v.p25, v.p50, v.p75, v.p90, v.p95, v.mean].map((n, i) => (
                    <td key={i} className="py-1 pr-4 text-right">
                      {fmtEur(n)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <BinnedHistogram
          ariaLabel="Histogramm des Endvermögens: Immobilie gegenüber ETF"
          edges={s.histograms.terminalProperty.edges}
          xLabel="Endvermögen nach Steuern (€)"
          series={[
            { name: 'Immobilie', counts: s.histograms.terminalProperty.counts },
            { name: 'ETF-Sparplan', counts: s.histograms.terminalEtf.counts },
          ]}
          height={300}
        />
      </Section>

      <div className="grid gap-6 lg:grid-cols-2">
        <Section
          id="fan-nw-h"
          title="Nettovermögen in der Immobilie"
          note="Marktwert − Restschuld; Bänder P5–P95 und P25–P75, Linie = Median."
        >
          <SignedFanChart
            ariaLabel="Fächerdiagramm Nettovermögen"
            x={x}
            bands={bands(s.fan.netWorth)}
          />
        </Section>
        <Section id="fan-debt-h" title="Restschuld">
          <SignedFanChart
            ariaLabel="Fächerdiagramm Restschuld"
            x={x}
            bands={bands(s.fan.outstandingDebt)}
          />
        </Section>
        <Section
          id="fan-liq-h"
          title="Kumulierte Liquidität nach Steuern"
          note="Werte unter 0 bedeuten Nachschuss aus privaten Mitteln."
        >
          <SignedFanChart
            ariaLabel="Fächerdiagramm kumulierte Liquidität"
            x={x}
            bands={bands(s.fan.cumulativeLiquidity)}
          />
        </Section>
        <Section
          id="dscr-h"
          title="P(DSCR < 1) je Jahr"
          note="Anteil der Pfade, deren Nettomieteinnahmen den Kapitaldienst nicht decken."
        >
          <LineChart
            ariaLabel="Wahrscheinlichkeit DSCR unter 1 je Jahr"
            x={x}
            yUnit="%"
            series={[
              {
                name: 'P(DSCR < 1)',
                data: s.pDscrBelow1
                  .slice(0, years)
                  .map((p) => (Number.isFinite(p) ? p * 100 : NaN)),
              },
            ]}
          />
        </Section>
      </div>

      <Section
        id="irr-h"
        title="IRR nach Steuern (ergänzend)"
        note="Mittelwert der IRRs ≠ IRR der mittleren Cashflows (Jensen-Ungleichung) – nur als Ergänzung zur Endvermögensverteilung lesen."
      >
        <BinnedHistogram
          ariaLabel="Histogramm der IRR nach Steuern"
          edges={s.histograms.irr.edges}
          xLabel="IRR nach Steuern"
          valueFormat={pctFmt}
          series={[{ name: 'IRR', counts: s.histograms.irr.counts }]}
          height={260}
        />
      </Section>

      <div className="grid gap-6 lg:grid-cols-2">
        <Section
          id="tornado-h"
          title="Tornado: Endvermögensvorteil (Basisfall)"
          note="Deterministische Ein-Faktor-Sensitivität: Änderung von (Immobilie − ETF) gegenüber dem Basisfall."
        >
          <TornadoChart ariaLabel="Tornado-Diagramm" rows={s.tornado} height={280} />
        </Section>
        <Section
          id="spearman-h"
          title="Rangkorrelation der Pfad-Treiber"
          note="Spearman-ρ mit dem Endvermögensvorteil (Immobilie − ETF) über alle Pfade."
        >
          <table className="w-full text-sm tabular-nums">
            <thead>
              <tr className="border-b border-slate-200 text-left text-slate-500">
                <th className="py-1 pr-4 font-medium">Treiber</th>
                <th className="py-1 pr-4 text-right font-medium">ρ</th>
                <th className="py-1 text-right font-medium">Anteil ρ²</th>
              </tr>
            </thead>
            <tbody>
              {s.spearman.map((i) => (
                <tr key={i.name} className="border-b border-slate-100">
                  <th scope="row" className="py-1 pr-4 text-left font-normal">
                    {DRIVER_LABELS[i.name as McDriver] ?? i.name}
                  </th>
                  <td className="py-1 pr-4 text-right">{formatNum(i.rho)}</td>
                  <td className="py-1 text-right">{fmtPct(i.rSquaredShare)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Section>
      </div>
    </div>
  );
}
