'use client';

import { useMemo } from 'react';
import type { PathResult } from '@immo-sim/engine';
import { balanceOption, cashflowOption, exitOption } from './chart-options';
import { ResultChart } from './result-chart';

export function BasisCharts({
  result,
  printable = false,
  height = 300,
}: {
  result: PathResult;
  printable?: boolean;
  height?: number;
}) {
  const cf = useMemo(() => cashflowOption(result), [result]);
  const bal = useMemo(() => balanceOption(result), [result]);
  const ex = useMemo(() => exitOption(result), [result]);
  const card = 'break-inside-avoid rounded-lg border border-slate-200 bg-white p-4';
  return (
    <div className="grid gap-4 lg:grid-cols-2 print:grid-cols-1">
      <figure className={card}>
        <figcaption className="mb-1 text-sm font-semibold">
          Cashflow vor/nach Steuern und kumulierte Liquidität
        </figcaption>
        <ResultChart
          option={cf}
          height={height}
          printable={printable}
          ariaLabel="Balken: Cashflow vor und nach Steuern je Jahr; Linie: kumulierte Liquidität"
        />
      </figure>
      <figure className={card}>
        <figcaption className="mb-1 text-sm font-semibold">
          Restschuld, Marktwert und Nettovermögen
        </figcaption>
        <ResultChart
          option={bal}
          height={height}
          printable={printable}
          ariaLabel="Linien: Restschuld, Marktwert und Nettovermögen je Jahr"
        />
      </figure>
      <figure className={`${card} lg:col-span-2 print:col-span-1`}>
        <figcaption className="mb-1 text-sm font-semibold">
          Exit-Matrix: Endvermögen und IRR je Verkaufsjahr
          {result.summary.bestExitYear !== null && (
            <span className="ml-2 font-normal text-slate-500">
              (bester Exit: Jahr {result.summary.bestExitYear}, grün markiert)
            </span>
          )}
        </figcaption>
        <ResultChart
          option={ex}
          height={height}
          printable={printable}
          ariaLabel="Balken: Nettoendvermögen der Immobilie je Verkaufsjahr; Linien: ETF-Endvermögen und EK-IRR"
        />
      </figure>
    </div>
  );
}
