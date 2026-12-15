'use client';

import { useState } from 'react';
import { GAME_ASSUMPTIONS, type GameChoice, type GameEvent, type LoanTerm } from '@immo-sim/engine';

const A = GAME_ASSUMPTIONS.value;
import { formatEur, formatPct } from '@/lib/format';

const primary =
  'rounded-md bg-slate-900 px-3 py-1.5 text-sm font-medium text-white hover:bg-slate-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-600 disabled:opacity-50';
const secondary =
  'rounded-md border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-800 hover:bg-slate-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-600 disabled:opacity-50';

export const termLabel = (t: LoanTerm | 'scenario') =>
  t === 'variable' ? 'variabel' : t === 'scenario' ? 'Szenario-Regel' : `${t} Jahre`;

function Card({
  title,
  badge,
  children,
}: {
  title: string;
  badge: string;
  children: React.ReactNode;
}) {
  return (
    <article
      className="space-y-3 rounded-lg border border-amber-300 bg-amber-50 p-4"
      data-testid="event-card"
    >
      <header className="flex items-baseline justify-between gap-2">
        <h3 className="font-semibold text-slate-900">{title}</h3>
        <span className="rounded bg-amber-200 px-2 py-0.5 text-xs font-medium text-amber-900">
          {badge}
        </span>
      </header>
      {children}
    </article>
  );
}

export function EventCard({
  event,
  onChoose,
}: {
  event: GameEvent;
  onChoose: (eventId: string, choice: GameChoice) => void;
}) {
  const [special, setSpecial] = useState(0);
  const [discount, setDiscount] = useState(A.quickRelet.defaultDiscount);
  const [deferYears, setDeferYears] = useState(1);
  const [targetLtv, setTargetLtv] = useState(A.defaultTargetLtv);
  const [refiTerm, setRefiTerm] = useState<5 | 10 | 15>(10);
  const choose = (c: GameChoice) => onChoose(event.id, c);

  switch (event.kind) {
    case 'refix':
      return (
        <Card
          title={`Zinsbindungsende ${event.trancheLabel} (${event.month}/${event.calendarYear})`}
          badge="Entscheidung nötig"
        >
          <p className="text-sm text-slate-700">
            Restschuld zu Jahresbeginn {formatEur(event.outstandingDebt)}. Ohne Entscheidung gilt
            die Anschlussregel des Szenarios ({formatPct(event.scenarioRate)}). Zum Ende der
            Zinsbindung kann die Bank frei gewechselt werden; ein Kündigungsrecht besteht nach § 489
            Abs. 1 Nr. 1 BGB. Variabel: kurzfristiger Marktzins, jedes Jahr neu (Zinsrisiko).
          </p>
          <label className="flex items-center gap-2 text-sm">
            Sondertilgung zum Jahresende (max. {formatEur(event.maxSpecialRepayment)} lt. Vertrag):
            <input
              type="number"
              min={0}
              step={1000}
              value={special}
              onChange={(e) => setSpecial(Math.max(0, Number(e.target.value) || 0))}
              className="w-28 rounded border border-slate-300 px-2 py-1"
            />
          </label>
          <div className="flex flex-wrap gap-2">
            {event.offers.map((o) => (
              <button
                key={String(o.term)}
                type="button"
                className={primary}
                onClick={() =>
                  choose({
                    kind: 'refix',
                    term: o.term,
                    ...(special > 0 ? { specialRepayment: special } : {}),
                  })
                }
              >
                {termLabel(o.term)} · {formatPct(o.rate)}
              </button>
            ))}
            <button
              type="button"
              className={secondary}
              onClick={() =>
                choose({
                  kind: 'refix',
                  term: 'scenario',
                  ...(special > 0 ? { specialRepayment: special } : {}),
                })
              }
            >
              Szenario-Regel · {formatPct(event.scenarioRate)}
            </button>
          </div>
          <p className="text-xs text-slate-500">
            Kürzere Bindung = niedrigerer Zins, aber früheres Zinsänderungsrisiko. Die Sondertilgung
            ist auf das vertragliche Sondertilgungsrecht gekappt und senkt Liquidität und
            Restschuld.
          </p>
        </Card>
      );
    case 'turnover':
      return (
        <Card
          title={`Mieterwechsel ${event.unitLabel} (1.7.${event.calendarYear})`}
          badge="Entscheidung nötig"
        >
          <p className="text-sm text-slate-700">
            Der Mieter kündigt. Neuvermietung zur maximal zulässigen Miete
            {event.rentControlArea
              ? ' (Mietpreisbremse: ortsübliche Vergleichsmiete + 10 %, § 556d BGB)'
              : ' (Marktmiete)'}{' '}
            mit erwartetem Leerstand von {event.vacancyMonths.toFixed(1)} Monaten – oder schnelle
            Vermietung mit Abschlag und ca. {event.quickVacancyMonths.toFixed(1)} Monaten Leerstand.
          </p>
          <label className="flex items-center gap-2 text-sm">
            Abschlag:
            <input
              type="range"
              min={event.discountRange[0]}
              max={event.discountRange[1]}
              step={0.01}
              value={discount}
              onChange={(e) => setDiscount(Number(e.target.value))}
            />
            <span className="tabular-nums">{formatPct(discount)}</span>
          </label>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              className={primary}
              onClick={() => choose({ kind: 'turnover', mode: 'maxRent' })}
            >
              Max. zulässige Miete
            </button>
            <button
              type="button"
              className={secondary}
              onClick={() => choose({ kind: 'turnover', mode: 'quick', discount })}
            >
              Schnell vermieten (−{formatPct(discount)})
            </button>
          </div>
          <p className="text-xs text-slate-500">
            Ein Abschlag wirkt bis zum nächsten Mieterwechsel nach: spätere Mieterhöhungen (§ 558
            BGB, Kappungsgrenze) setzen auf der niedrigeren Miete auf.
          </p>
        </Card>
      );
    case 'component':
      return (
        <Card
          title={`Bauteil fällig: ${event.label} (${event.calendarYear})`}
          badge="Entscheidung nötig"
        >
          <p className="text-sm text-slate-700">
            Erneuerung kostet (Ihr Anteil) {formatEur(event.cost)}
            {event.paidFromWegReserve
              ? ' – Gemeinschaftseigentum, Zahlung aus der Erhaltungsrücklage (Beschluss der Eigentümerversammlung, § 19 Abs. 2 Nr. 2 WEG); reicht die Rücklage nicht, folgt eine Sonderumlage.'
              : ' – direkt zu zahlen; als Erhaltungsaufwand sofort abziehbar (ggf. § 6 Abs. 1 Nr. 1a EStG beachten).'}
          </p>
          {event.canDefer && (
            <label className="flex items-center gap-2 text-sm">
              Aufschieben um
              <select
                value={deferYears}
                onChange={(e) => setDeferYears(Number(e.target.value))}
                className="rounded border border-slate-300 px-2 py-1"
              >
                {[1, 2, 3].map((y) => (
                  <option key={y} value={y}>
                    {y} {y === 1 ? 'Jahr' : 'Jahre'}
                  </option>
                ))}
              </select>
            </label>
          )}
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              className={primary}
              onClick={() => choose({ kind: 'component', mode: 'renew' })}
            >
              Jetzt erneuern
            </button>
            {event.canDefer && (
              <button
                type="button"
                className={secondary}
                onClick={() => choose({ kind: 'component', mode: 'defer', years: deferYears })}
              >
                Aufschieben ({deferYears} J.)
              </button>
            )}
            {event.canModernize && (
              <button
                type="button"
                className={secondary}
                onClick={() => choose({ kind: 'component', mode: 'modernize' })}
              >
                Energetisch modernisieren (+{formatEur(event.modernizationExtraCost)})
              </button>
            )}
          </div>
          <ul className="list-disc space-y-1 pl-5 text-xs text-slate-500">
            {event.canDefer && (
              <li>
                Aufschieben: je Jahr {formatPct(A.deferral.damageProbabilityPerYear)} Risiko eines
                Folgeschadens – dann Kosten × {A.deferral.damageCostFactor.toLocaleString('de-DE')}{' '}
                und Mietminderung {formatPct(A.deferral.damageRentLossRate)} bis zur Erneuerung (§
                536 BGB).
              </li>
            )}
            {event.canModernize && (
              <li>
                Modernisierung: Mehrkosten sind Herstellungsaufwand (AfA); Umlage 8 % p. a. auf die
                Miete (§ 559 Abs. 1 BGB, ca. {formatEur(event.modernizationAnnualLevy)}/Jahr vor
                Kappung nach § 559 Abs. 3a BGB), Erhaltungsanteil nicht umlagefähig (§ 559 Abs. 2
                BGB).
              </li>
            )}
          </ul>
        </Card>
      );
    case 'annual':
      return (
        <article className="space-y-3 rounded-lg border border-slate-200 bg-white p-4">
          <h3 className="font-semibold text-slate-900">
            Jahresende {event.calendarYear}: halten, verkaufen oder refinanzieren?
          </h3>
          <p className="text-sm text-slate-700">
            Marktwert {formatEur(event.marketValue)}, Restschuld {formatEur(event.outstandingDebt)}
            {event.ltv !== null ? `, Beleihungsauslauf ${formatPct(event.ltv)}` : ''}. Verkauf
            innerhalb von 10 Jahren nach Anschaffung ist steuerpflichtig (§ 23 Abs. 1 Nr. 1 EStG).
          </p>
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <button
              type="button"
              className={secondary}
              onClick={() => choose({ kind: 'annual', mode: 'sell' })}
            >
              Verkaufen
            </button>
            <span className="text-slate-400">|</span>
            <label className="flex items-center gap-1">
              Ziel-LTV
              <input
                type="number"
                min={0.1}
                max={1}
                step={0.05}
                value={targetLtv}
                onChange={(e) => setTargetLtv(Number(e.target.value))}
                className="w-20 rounded border border-slate-300 px-2 py-1"
              />
            </label>
            <select
              aria-label="Zinsbindung der Nachbeleihung"
              value={refiTerm}
              onChange={(e) => setRefiTerm(Number(e.target.value) as 5 | 10 | 15)}
              className="rounded border border-slate-300 px-2 py-1"
            >
              {event.refinanceOffers.map((o) => (
                <option key={o.term} value={o.term}>
                  {o.term} J. · {formatPct(o.rate)}
                </option>
              ))}
            </select>
            <button
              type="button"
              className={secondary}
              onClick={() =>
                choose({ kind: 'annual', mode: 'refinance', targetLtv, term: refiTerm })
              }
            >
              Nachbeleihen
            </button>
          </div>
          {event.ltv !== null && event.ltv >= targetLtv && (
            <p className="text-xs text-amber-800">
              Hinweis: Der aktuelle LTV liegt bereits über dem Ziel – es würde nichts ausgezahlt.
            </p>
          )}
          <p className="text-xs text-slate-500">
            Nachbeleihung: neues Annuitätendarlehen ({formatPct(A.cashOutRepaymentRate)}{' '}
            Anfangstilgung) bis zum Ziel-LTV, Auszahlung zum 1.1. des Folgejahres. Zinsen nur
            abziehbar, wenn das Geld für die Immobilie verwendet wird (§ 9 Abs. 1 Satz 3 Nr. 1 EStG)
            – hier angenommen: private Verwendung, nicht abziehbar.
          </p>
        </article>
      );
  }
}
