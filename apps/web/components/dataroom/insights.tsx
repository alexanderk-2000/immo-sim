import type { ReactNode } from 'react';
import { COMPONENT_TYPE_LABELS, type ComponentType } from '@/lib/extraction/fields';
import { WEG_FIGURE_LABELS, type Extraction } from '@/lib/extraction/schema';
import { ConfidenceBadge, sourceLabel } from './review-table';

const eur = new Intl.NumberFormat('de-DE', { style: 'currency', currency: 'EUR' });
const pct = new Intl.NumberFormat('de-DE', { maximumFractionDigits: 3 });

function Card({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="rounded-lg border border-slate-200 bg-white p-4">
      <h3 className="text-sm font-semibold text-slate-900">{title}</h3>
      <div className="mt-2 text-sm">{children}</div>
    </section>
  );
}

export function RisksPanel({ risks }: { risks: Extraction['risks'] }) {
  return (
    <Card title={`Risiken (${risks.length})`}>
      {risks.length === 0 ? (
        <p className="text-slate-500">Keine Risiken in den Dokumenten gefunden.</p>
      ) : (
        <ul className="space-y-3">
          {risks.map((r, i) => (
            <li key={i}>
              <div className="flex items-center gap-2">
                <ConfidenceBadge value={r.severity} />
                <span className="font-medium">{r.title}</span>
              </div>
              <p className="mt-0.5 text-slate-700">{r.detail}</p>
              <p className="text-xs text-slate-500" title={`„${r.source.quote}“`}>
                Quelle: {sourceLabel(r.source)}
              </p>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

export function MissingPanel({ missing }: { missing: string[] }) {
  return (
    <Card title="Nicht in den Dokumenten gefunden">
      {missing.length === 0 ? (
        <p className="text-slate-500">–</p>
      ) : (
        <ul className="list-disc space-y-0.5 pl-5 text-slate-700">
          {missing.map((m) => (
            <li key={m}>{m}</li>
          ))}
        </ul>
      )}
      <p className="mt-2 text-xs text-slate-500">
        Diese Eingaben bitte selbst recherchieren und im Assistenten ergänzen.
      </p>
    </Card>
  );
}

export function WegPanel({ figures }: { figures: Extraction['wegFigures'] }) {
  if (figures.length === 0) return null;
  return (
    <Card title="WEG-Kennzahlen">
      <dl className="grid grid-cols-[1fr_auto] gap-x-4 gap-y-1">
        {figures.map((f, i) => {
          const meta = WEG_FIGURE_LABELS[f.key];
          return (
            <div
              key={i}
              className="contents"
              title={`${sourceLabel(f.source)}: „${f.source.quote}“`}
            >
              <dt className="text-slate-600">
                {meta.label}
                {f.period ? <span className="text-xs text-slate-400"> · {f.period}</span> : null}
              </dt>
              <dd className="text-right tabular-nums">
                {meta.kind === 'share'
                  ? `${pct.format(f.value * 1000)}/1.000`
                  : eur.format(f.value)}
              </dd>
            </div>
          );
        })}
      </dl>
    </Card>
  );
}

export function ComponentsPanel({ components }: { components: Extraction['components'] }) {
  if (components.length === 0) return null;
  return (
    <Card title="Bauteile">
      <ul className="space-y-1.5">
        {components.map((c, i) => (
          <li key={i} title={`${sourceLabel(c.source)}: „${c.source.quote}“`}>
            <span className="font-medium">
              {c.type === 'other' ? c.label : COMPONENT_TYPE_LABELS[c.type as ComponentType]}
            </span>
            {c.type !== 'other' && c.label ? (
              <span className="text-slate-500"> ({c.label})</span>
            ) : null}
            {c.lastRenewalYear ? <span> · erneuert/eingebaut {c.lastRenewalYear}</span> : null}
            {c.condition ? (
              <span className="block text-xs text-slate-600">{c.condition}</span>
            ) : null}
          </li>
        ))}
      </ul>
    </Card>
  );
}
