import type { DecisionLogEntry } from '@immo-sim/engine';
import { formatEur, formatPct } from '@/lib/format';
import { termLabel } from './event-card';

export function describeDecision(d: DecisionLogEntry): string {
  const e = d.event;
  const c = d.choice;
  if (e.kind === 'refix' && c.kind === 'refix') {
    const rate =
      c.term === 'scenario'
        ? e.scenarioRate
        : (e.offers.find((o) => o.term === c.term)?.rate ?? e.scenarioRate);
    const st = c.specialRepayment ? `, Sondertilgung ${formatEur(c.specialRepayment)}` : '';
    return `Zinsbindung ${e.trancheLabel}: ${termLabel(c.term)} zu ${formatPct(rate)}${st}`;
  }
  if (e.kind === 'turnover' && c.kind === 'turnover') {
    return c.mode === 'quick'
      ? `Mieterwechsel ${e.unitLabel}: schnell vermietet (−${formatPct(c.discount)})`
      : `Mieterwechsel ${e.unitLabel}: max. zulässige Miete`;
  }
  if (e.kind === 'component' && c.kind === 'component') {
    if (c.mode === 'defer') return `${e.label}: um ${c.years} J. aufgeschoben`;
    if (c.mode === 'modernize') return `${e.label}: erneuert + energetisch modernisiert`;
    return `${e.label}: erneuert (${formatEur(e.cost)})`;
  }
  if (c.kind === 'annual') {
    if (c.mode === 'sell') return 'Verkauf zum Jahresende';
    if (c.mode === 'refinance')
      return `Nachbeleihung auf ${formatPct(c.targetLtv)} LTV, ${c.term} J. Zinsbindung`;
    return 'Halten';
  }
  return d.eventId;
}

export function DecisionLog({ entries }: { entries: DecisionLogEntry[] }) {
  if (entries.length === 0)
    return <p className="text-sm text-slate-500">Noch keine Entscheidungen getroffen.</p>;
  return (
    <ol className="space-y-1 text-sm" data-testid="decision-log">
      {entries.map((d) => (
        <li key={d.eventId} className="flex gap-3">
          <span className="w-12 shrink-0 tabular-nums text-slate-500">{d.calendarYear}</span>
          <span>{describeDecision(d)}</span>
        </li>
      ))}
    </ol>
  );
}
