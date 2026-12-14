import Link from 'next/link';
import type { ReactNode } from 'react';

export function PagePlaceholder({
  title,
  phase,
  children,
  items,
}: {
  title: string;
  phase: string;
  children: ReactNode;
  items: string[];
}) {
  return (
    <div className="space-y-6">
      <header>
        <p className="text-sm font-medium text-slate-500">{phase}</p>
        <h1 className="mt-1 text-3xl font-semibold">{title}</h1>
      </header>
      <section className="rounded-lg border border-dashed border-slate-300 bg-white p-6">
        <p className="inline-block rounded bg-amber-100 px-2 py-0.5 text-xs font-medium text-amber-800">
          In Entwicklung
        </p>
        <p className="mt-3 text-slate-700">{children}</p>
        <h2 className="mt-5 text-sm font-semibold text-slate-900">Hier erscheint künftig</h2>
        <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-slate-600">
          {items.map((i) => (
            <li key={i}>{i}</li>
          ))}
        </ul>
        <p className="mt-5 text-sm text-slate-500">
          Die Rechenengine wird gerade gebaut. Bis dahin kannst du dein Szenario unter{' '}
          <Link href="/eingabe" className="text-sky-700 underline">
            Eingabe
          </Link>{' '}
          vorbereiten.
        </p>
      </section>
    </div>
  );
}
