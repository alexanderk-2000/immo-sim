import type { ScenarioInput } from '@immo-sim/engine';
import { formatEur, formatPct } from '@/lib/format';
import { relevantConfig, tariffWarning } from './config-notes';

const STATUS_LABEL = {
  verified: 'verifiziert',
  uncertain: 'unsicher',
  assumption: 'Annahme',
} as const;
const STATUS_TONE = {
  verified: 'bg-emerald-100 text-emerald-800',
  uncertain: 'bg-amber-100 text-amber-900',
  assumption: 'bg-slate-200 text-slate-800',
} as const;

function keyAssumptions(s: ScenarioInput, exitYear: number): [string, string][] {
  const loanTotal = s.financing.tranches.reduce((a, t) => a + t.principal, 0);
  const firstRate = s.financing.tranches[0];
  const valuation =
    s.exit.valuation.mode === 'growth'
      ? `Wertsteigerung ${formatPct(s.exit.valuation.annualAppreciation)} p. a.`
      : `${s.exit.valuation.multiple}-fache Jahresmiete`;
  return [
    ['Kaufpreis', formatEur(s.purchase.price)],
    ['Darlehen gesamt', formatEur(loanTotal)],
    ['Zins 1. Tranche', firstRate ? formatPct(firstRate.interestRate) : '–'],
    [
      'Haltedauer',
      s.exit.holdingPeriod === 'optimal' ? `optimal (Jahr ${exitYear})` : `${exitYear} Jahre`,
    ],
    ['Verkaufswert', valuation],
    ['Verkaufskosten', formatPct(s.exit.saleCostRate)],
    [
      'AfA-Methode',
      s.investor.depreciation.method === 'linear' ? 'linear' : 'degressiv § 7 Abs. 5a EStG',
    ],
    ['Veranlagung', s.investor.assessment === 'single' ? 'Einzel' : 'Zusammen (Splitting)'],
    ['Übriges zvE (Start)', formatEur(s.investor.otherTaxableIncome.start)],
    [
      'ETF-Rendite / TER',
      `${formatPct(s.benchmark.expectedReturn)} / ${formatPct(s.benchmark.ter)}`,
    ],
    ['Betriebskostenwachstum', formatPct(s.operatingCosts.costGrowthRate)],
    ['Startjahr', String(s.simulation.startYear)],
  ];
}

export function AssumptionsPanel({
  scenario,
  exitYear,
  showSources = true,
}: {
  scenario: ScenarioInput;
  exitYear: number;
  showSources?: boolean;
}) {
  const warning = tariffWarning(scenario, exitYear);
  const notes = relevantConfig(scenario, exitYear);
  const flagged = notes.filter((n) => n.meta.status !== 'verified');
  return (
    <div className="space-y-4">
      {warning && (
        <div
          role="alert"
          className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900"
        >
          <p className="font-semibold">{warning.headline}</p>
          <p className="mt-1">{warning.detail}</p>
        </div>
      )}
      <p className="text-xs text-slate-500">
        Deterministischer Basisfall: erwartete Marktpfade, erwarteter Leerstand statt simulierter
        Mieterwechsel, keine Zufallsereignisse. Alle Werte stammen aus den Eingaben bzw. den
        versionierten Konfigurationsdateien der Engine.
      </p>
      <dl className="grid grid-cols-2 gap-x-6 gap-y-1 text-sm md:grid-cols-3">
        {keyAssumptions(scenario, exitYear).map(([k, v]) => (
          <div key={k} className="flex justify-between gap-2 border-b border-slate-100 py-0.5">
            <dt className="text-slate-500">{k}</dt>
            <dd className="text-right font-medium tabular-nums">{v}</dd>
          </div>
        ))}
      </dl>
      {showSources && (
        <div>
          <h3 className="text-sm font-semibold">
            Steuer- und Rechtsparameter ({notes.length}, davon {flagged.length} nicht verifiziert)
          </h3>
          <ul className="mt-2 space-y-1.5 text-xs">
            {(flagged.length ? flagged : notes).map((n, i) => (
              <li key={`${n.label}-${i}`} className="break-inside-avoid">
                <span
                  className={`mr-2 rounded px-1.5 py-0.5 font-medium ${STATUS_TONE[n.meta.status]}`}
                >
                  {STATUS_LABEL[n.meta.status]}
                </span>
                <span className="font-medium">{n.label}</span>
                <span className="text-slate-500"> – {n.meta.source}</span>
                {n.meta.note && <p className="mt-0.5 pl-1 text-slate-600">{n.meta.note}</p>}
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
