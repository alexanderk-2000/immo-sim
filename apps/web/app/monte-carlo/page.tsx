import { ChartDemo } from '@/components/charts/demo';

export default function MonteCarloPage() {
  return (
    <div className="space-y-6">
      <header>
        <p className="text-sm font-medium text-slate-500">Phase 2 · Monte Carlo</p>
        <h1 className="mt-1 text-3xl font-semibold">Monte Carlo</h1>
        <p className="mt-2 max-w-3xl text-slate-600">
          Tausende korrelierte Markt-Pfade zeigen die Streuung von Cashflow, Eigenkapital und
          Endvermögen, die Wahrscheinlichkeit eines Nachschusses und ob die Immobilie den ETF
          schlägt. Die Simulation ist noch in Entwicklung.
        </p>
      </header>
      <section aria-labelledby="preview-h" className="space-y-4">
        <div className="flex items-center gap-3">
          <h2 id="preview-h" className="text-lg font-semibold">
            Vorschau mit Beispieldaten
          </h2>
          <span className="rounded bg-amber-100 px-2 py-0.5 text-xs font-medium text-amber-800">
            Synthetische Daten, keine Ergebnisse
          </span>
        </div>
        <ChartDemo />
      </section>
    </div>
  );
}
