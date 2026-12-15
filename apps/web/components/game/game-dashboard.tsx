'use client';

import { useMemo } from 'react';
import { historicalScenario, type GameState, type GameView } from '@immo-sim/engine';
import { LineChart } from '@/components/charts';
import { formatEur, formatPct } from '@/lib/format';

function Tile({ label, value, negative }: { label: string; value: string; negative?: boolean }) {
  return (
    <div className="rounded-lg border border-slate-200 bg-white p-3">
      <dt className="text-xs font-medium text-slate-500">{label}</dt>
      <dd
        className={`mt-1 text-lg font-semibold tabular-nums ${negative ? 'text-red-700' : 'text-slate-900'}`}
      >
        {value}
      </dd>
    </div>
  );
}

export function GameKpis({ v }: { v: GameView }) {
  const k = v.kpis;
  if (!k)
    return (
      <p className="text-sm text-slate-600">
        Eigenkapitaleinsatz beim Kauf: {formatEur(v.equity0)}. Starte mit „Nächstes Jahr“.
      </p>
    );
  return (
    <dl className="grid grid-cols-2 gap-3 md:grid-cols-4" data-testid="game-kpis">
      <Tile label={`Miete (eff.) ${k.calendarYear}`} value={formatEur(k.effectiveRent)} />
      <Tile
        label="Cashflow vor Steuern"
        value={formatEur(k.cashFlowBeforeTax)}
        negative={k.cashFlowBeforeTax < 0}
      />
      <Tile
        label="Cashflow nach Steuern"
        value={formatEur(k.cashFlowAfterTax)}
        negative={k.cashFlowAfterTax < 0}
      />
      <Tile label="Restschuld" value={formatEur(k.outstandingDebt)} />
      <Tile label="Marktwert" value={formatEur(k.marketValue)} />
      <Tile label="Nettovermögen (Wert − Schuld)" value={formatEur(k.netWorth)} />
      <Tile
        label="Kumulierte Liquidität"
        value={formatEur(k.cumulativeLiquidity)}
        negative={k.cumulativeLiquidity < 0}
      />
      <Tile
        label="Marktzins / LTV"
        value={`${formatPct(k.marketRate)} / ${k.ltv === null ? '–' : formatPct(k.ltv)}`}
      />
    </dl>
  );
}

export function GameChart({ v }: { v: GameView }) {
  const ys = v.yearsSoFar;
  const x = useMemo(() => ys.map((y) => y.calendarYear), [ys]);
  const series = useMemo(
    () => [
      { name: 'Marktwert', data: ys.map((y) => y.marketValue) },
      { name: 'Restschuld', data: ys.map((y) => y.outstandingDebt) },
      { name: 'Nettovermögen', data: ys.map((y) => y.netWorth) },
      { name: 'Kum. Liquidität', data: ys.map((y) => y.cumulativeLiquidity), dashed: true },
    ],
    [ys],
  );
  if (ys.length === 0) return null;
  return (
    <LineChart
      ariaLabel="Entwicklung von Marktwert, Restschuld, Nettovermögen und kumulierter Liquidität"
      x={x}
      series={series}
      xLabel="Jahr"
      height={300}
    />
  );
}

export function sourceLabel(s: GameState['source']): string {
  switch (s.kind) {
    case 'random':
      return `Zufallspfad #${s.pathIndex + 1} (Seed ${s.seed})`;
    case 'quantile':
      return `P${Math.round(s.q * 100)}-Pfad aus ${s.paths.toLocaleString('de-DE')} Pfaden`;
    case 'historical':
      return `Historisch: ${historicalScenario(s.scenarioId).label}`;
  }
}

export function GameResult({ v }: { v: GameView }) {
  const r = v.result;
  if (!r) return null;
  return (
    <section
      className="rounded-lg border border-emerald-300 bg-emerald-50 p-4 text-sm"
      data-testid="game-result"
    >
      <h3 className="font-semibold">Spielende – Verkauf nach {r.exitYear} Jahren</h3>
      <ul className="mt-2 grid gap-1 sm:grid-cols-2">
        <li>Netto-Verkaufserlös nach Steuern: {formatEur(r.netSaleProceedsAfterTax)}</li>
        <li>Steuer auf Veräußerung (§ 23 EStG): {formatEur(r.saleTax)}</li>
        <li>IRR nach Steuern: {r.irrAfterTax === null ? '–' : formatPct(r.irrAfterTax)}</li>
        <li>ETF-Vergleichsvermögen (VOFI): {formatEur(r.terminalWealthEtf)}</li>
        <li>Min. kumulierte Liquidität: {formatEur(r.minCumulativeLiquidity)}</li>
        <li>Max. Nachschuss in einem Jahr: {formatEur(r.maxShortfall)}</li>
      </ul>
    </section>
  );
}
