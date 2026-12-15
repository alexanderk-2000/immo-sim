'use client';

import { useState } from 'react';
import {
  valueOfFlexibility,
  type Action,
  type Comparator,
  type Condition,
  type FlexStats,
  type Rule,
  type ScenarioInput,
  type ValueOfFlexibility,
} from '@immo-sim/engine';
import { formatEur, formatPct } from '@/lib/format';

const btn =
  'rounded-md border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-800 hover:bg-slate-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-600 disabled:opacity-50';
const primary =
  'rounded-md bg-slate-900 px-3 py-1.5 text-sm font-medium text-white hover:bg-slate-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-600 disabled:opacity-50';
const input = 'rounded border border-slate-300 px-2 py-1 text-sm';

type CondKind = Exclude<Condition['kind'], 'all' | 'any' | 'refixThisYear'> | 'refixThisYear';
type ActKind = Action['kind'];

const COND_LABELS: Record<CondKind, string> = {
  followUpRate: 'Anschlusszins',
  refixThisYear: 'Zinsbindung endet in diesem Jahr',
  ltv: 'Beleihungsauslauf (LTV, Vorjahresende)',
  dscr: 'DSCR (Vorjahr)',
  cumulativeLiquidity: 'Kumulierte Liquidität (Vorjahresende, €)',
  year: 'Simulationsjahr',
  priceMultiple: 'Kaufpreisfaktor Markt',
};
const ACT_LABELS: Record<ActKind, string> = {
  maxSpecialRepayment: 'Maximale Sondertilgung',
  cashOutRefinance: 'Nachbeleihung auf Ziel-LTV',
  sell: 'Verkaufen',
  chooseFixedPeriod: 'Zinsbindung wählen',
};
/** Value input scaling: rates / LTV entered in %. */
const IN_PERCENT: Partial<Record<CondKind, boolean>> = { followUpRate: true, ltv: true };

interface Draft {
  cond: CondKind;
  op: Comparator;
  value: number;
  act: ActKind;
  targetLtv: number;
  term: 5 | 10 | 15 | 'variable';
}

const defaultDraft: Draft = {
  cond: 'followUpRate',
  op: '>',
  value: 5,
  act: 'maxSpecialRepayment',
  targetLtv: 60,
  term: 10,
};

function toRule(d: Draft, id: string): Rule {
  const when: Condition =
    d.cond === 'refixThisYear'
      ? { kind: 'refixThisYear' }
      : { kind: d.cond, op: d.op, value: IN_PERCENT[d.cond] ? d.value / 100 : d.value };
  const then: Action =
    d.act === 'cashOutRefinance'
      ? { kind: 'cashOutRefinance', targetLtv: d.targetLtv / 100 }
      : d.act === 'chooseFixedPeriod'
        ? { kind: 'chooseFixedPeriod', term: d.term }
        : { kind: d.act };
  return { id, when, then, label: describeRule(when, then) };
}

export function describeRule(when: Condition, then: Action): string {
  const c = (x: Condition): string => {
    if (x.kind === 'all') return x.conditions.map(c).join(' und ');
    if (x.kind === 'any') return x.conditions.map(c).join(' oder ');
    if (x.kind === 'refixThisYear') return COND_LABELS.refixThisYear;
    const v = IN_PERCENT[x.kind] ? formatPct(x.value) : x.value.toLocaleString('de-DE');
    return `${COND_LABELS[x.kind]} ${x.op} ${v}`;
  };
  const a =
    then.kind === 'cashOutRefinance'
      ? `${ACT_LABELS.cashOutRefinance} ${formatPct(then.targetLtv)}`
      : then.kind === 'chooseFixedPeriod'
        ? `${ACT_LABELS.chooseFixedPeriod}: ${then.term === 'variable' ? 'variabel' : `${then.term} J.`}`
        : ACT_LABELS[then.kind];
  return `Wenn ${c(when)} → ${a}`;
}

function StatsRow({ label, s }: { label: string; s: (k: keyof FlexStats) => number }) {
  return (
    <tr className="border-t border-slate-200">
      <th scope="row" className="py-1 pr-3 text-left font-medium">
        {label}
      </th>
      <td className="px-2 text-right tabular-nums">{formatEur(s('p10'))}</td>
      <td className="px-2 text-right tabular-nums">{formatEur(s('p50'))}</td>
      <td className="px-2 text-right tabular-nums">{formatEur(s('p90'))}</td>
      <td className="px-2 text-right tabular-nums">{formatEur(s('mean'))}</td>
      <td className="px-2 text-right tabular-nums">{formatEur(s('meanAdvantageVsEtf'))}</td>
      <td className="px-2 text-right tabular-nums">{formatPct(s('pTopUp'))}</td>
    </tr>
  );
}

export function RuleMode({ scenario }: { scenario: ScenarioInput }) {
  const [rules, setRules] = useState<Rule[]>([toRule(defaultDraft, 'r1')]);
  const [draft, setDraft] = useState<Draft>(defaultDraft);
  const [paths, setPaths] = useState(1000);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ v: ValueOfFlexibility; ms: number } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const set = <K extends keyof Draft>(k: K, v: Draft[K]) => setDraft((d) => ({ ...d, [k]: v }));

  function run() {
    setBusy(true);
    setError(null);
    // Let the browser paint the busy state before the (main-thread) computation.
    setTimeout(() => {
      try {
        const t0 = performance.now();
        const v = valueOfFlexibility(scenario, rules, { paths });
        setResult({ v, ms: performance.now() - t0 });
      } catch (e) {
        setError(e instanceof Error ? e.message : String(e));
      } finally {
        setBusy(false);
      }
    }, 30);
  }

  return (
    <div className="space-y-6" data-testid="rule-mode">
      <p className="text-sm text-slate-700">
        Regeln sind Realoptionen (Geltner/de Neufville): Sie entscheiden zu Beginn jedes Jahres nur
        mit Informationen, die dann bekannt sind (Stand Vorjahresende, Marktdaten des Jahres). Der
        „Wert der Flexibilität“ vergleicht Monte-Carlo-Läufe mit und ohne Regeln auf denselben
        Zufallspfaden (Common Random Numbers).
      </p>

      <section className="space-y-3 rounded-lg border border-slate-200 bg-white p-4">
        <h3 className="font-semibold">Regel hinzufügen</h3>
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <span>Wenn</span>
          <select
            aria-label="Bedingung"
            className={input}
            value={draft.cond}
            onChange={(e) => set('cond', e.target.value as CondKind)}
          >
            {(Object.keys(COND_LABELS) as CondKind[]).map((k) => (
              <option key={k} value={k}>
                {COND_LABELS[k]}
              </option>
            ))}
          </select>
          {draft.cond !== 'refixThisYear' && (
            <>
              <select
                aria-label="Vergleich"
                className={input}
                value={draft.op}
                onChange={(e) => set('op', e.target.value as Comparator)}
              >
                {(['>', '>=', '<', '<='] as Comparator[]).map((o) => (
                  <option key={o}>{o}</option>
                ))}
              </select>
              <input
                aria-label="Schwellenwert"
                type="number"
                step="any"
                className={`${input} w-24`}
                value={draft.value}
                onChange={(e) => set('value', Number(e.target.value))}
              />
              {IN_PERCENT[draft.cond] && <span>%</span>}
            </>
          )}
          <span>dann</span>
          <select
            aria-label="Aktion"
            className={input}
            value={draft.act}
            onChange={(e) => set('act', e.target.value as ActKind)}
          >
            {(Object.keys(ACT_LABELS) as ActKind[]).map((k) => (
              <option key={k} value={k}>
                {ACT_LABELS[k]}
              </option>
            ))}
          </select>
          {draft.act === 'cashOutRefinance' && (
            <label className="flex items-center gap-1">
              Ziel-LTV
              <input
                type="number"
                className={`${input} w-20`}
                value={draft.targetLtv}
                onChange={(e) => set('targetLtv', Number(e.target.value))}
              />
              %
            </label>
          )}
          {draft.act === 'chooseFixedPeriod' && (
            <select
              aria-label="Zinsbindung"
              className={input}
              value={String(draft.term)}
              onChange={(e) =>
                set(
                  'term',
                  e.target.value === 'variable'
                    ? 'variable'
                    : (Number(e.target.value) as 5 | 10 | 15),
                )
              }
            >
              <option value="5">5 Jahre</option>
              <option value="10">10 Jahre</option>
              <option value="15">15 Jahre</option>
              <option value="variable">variabel</option>
            </select>
          )}
          <button
            type="button"
            className={btn}
            onClick={() => setRules((r) => [...r, toRule(draft, `r${Date.now()}`)])}
          >
            Hinzufügen
          </button>
        </div>
        {rules.length === 0 ? (
          <p className="text-sm text-slate-500">Keine Regeln – der Vergleich ergibt 0.</p>
        ) : (
          <ol className="list-decimal space-y-1 pl-5 text-sm">
            {rules.map((r) => (
              <li key={r.id}>
                {r.label ?? describeRule(r.when, r.then)}{' '}
                <button
                  type="button"
                  className="ml-2 text-xs text-red-700 underline"
                  onClick={() => setRules((rs) => rs.filter((x) => x.id !== r.id))}
                >
                  entfernen
                </button>
              </li>
            ))}
          </ol>
        )}
        <p className="text-xs text-slate-500">
          Je Aktionsart gilt die erste zutreffende Regel. „Anschlusszins“ = Zins der laufenden
          Anschlussbindung (vor der ersten Anschlussbindung nie erfüllt).
        </p>
      </section>

      <section className="space-y-3">
        <div className="flex flex-wrap items-center gap-3 text-sm">
          <label className="flex items-center gap-2">
            Pfade
            <select
              className={input}
              value={paths}
              onChange={(e) => setPaths(Number(e.target.value))}
            >
              {[200, 500, 1000, 2000].map((n) => (
                <option key={n} value={n}>
                  {n.toLocaleString('de-DE')}
                </option>
              ))}
            </select>
          </label>
          <button type="button" className={primary} disabled={busy} onClick={run}>
            {busy ? 'Berechne …' : 'Wert der Flexibilität berechnen'}
          </button>
        </div>
        {error && (
          <p role="alert" className="text-sm text-red-700">
            {error}
          </p>
        )}
        {result && (
          <div className="space-y-2" data-testid="flex-result">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-xs text-slate-500">
                  <th className="text-left font-medium">Endvermögen Immobilie</th>
                  <th className="px-2 text-right font-medium">P10</th>
                  <th className="px-2 text-right font-medium">P50</th>
                  <th className="px-2 text-right font-medium">P90</th>
                  <th className="px-2 text-right font-medium">Mittel</th>
                  <th className="px-2 text-right font-medium">Vorteil ggü. ETF (Ø)</th>
                  <th className="px-2 text-right font-medium">P(Nachschuss)</th>
                </tr>
              </thead>
              <tbody>
                <StatsRow label="ohne Regeln" s={(k) => result.v.without[k]} />
                <StatsRow label="mit Regeln" s={(k) => result.v.with[k]} />
                <StatsRow label="Wert der Flexibilität (Δ)" s={(k) => result.v.delta[k]} />
              </tbody>
            </table>
            <p className="text-sm text-slate-700">
              Gepaarte Differenz im Mittel {formatEur(result.v.meanPairedDelta)} ±{' '}
              {formatEur(1.96 * result.v.standardError)} (95 %-Intervall); Regeln griffen auf{' '}
              {formatPct(result.v.shareFired)} der Pfade. Rechenzeit{' '}
              {Math.round(result.ms).toLocaleString('de-DE')} ms.
            </p>
            <p className="text-xs text-slate-500">
              Endvermögen = Netto-Verkaufserlös nach Steuern im Exit-Jahr. Sondertilgungen erhöhen
              ihn, kosten aber Liquidität – fairer ist der Vorteil gegenüber dem ETF-Vergleich
              (VOFI), in dem dieselben Zahlungen am Kapitalmarkt angelegt werden.
            </p>
          </div>
        )}
      </section>
    </div>
  );
}
