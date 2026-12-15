'use client';

import Link from 'next/link';
import { useState } from 'react';
import { EXAMPLES, SAMPLE_DOCS_ZIP } from '@/lib/examples';
import { useScenarios } from '@/lib/scenario-store';
import { SmallButton } from '../form/fields';

/** Cards with the fictitious example properties; "Beispiel laden" adds one as a new scenario and activates it. */
export function ExamplePicker({ withLinks = false }: { withLinks?: boolean }) {
  const store = useScenarios();
  const [notice, setNotice] = useState<string | null>(null);

  function load(id: string) {
    const ex = EXAMPLES.find((e) => e.id === id);
    if (!ex) return;
    const { replaced } = store.loadExample(ex.scenario);
    setNotice(
      replaced
        ? `„${ex.title}“ geladen – das aktive Szenario wurde ersetzt (alle ${store.scenarios.length} Plätze belegt).`
        : `„${ex.title}“ als neues Szenario geladen und aktiviert.`,
    );
  }

  return (
    <div className="space-y-3">
      <ul className="grid gap-4 sm:grid-cols-3">
        {EXAMPLES.map((ex) => (
          <li
            key={ex.id}
            className="flex flex-col rounded-lg border border-slate-200 bg-white p-4"
            data-testid={`example-${ex.id}`}
          >
            <h3 className="font-semibold">{ex.title}</h3>
            <p className="mt-0.5 text-xs text-slate-500">{ex.facts}</p>
            <p className="mt-2 flex-1 text-sm text-slate-600">{ex.description}</p>
            <div className="mt-3 flex flex-wrap gap-2">
              <SmallButton onClick={() => load(ex.id)}>Beispiel laden</SmallButton>
              {withLinks ? (
                <Link
                  href="/basisfall"
                  className="rounded-md px-2 py-1 text-sm text-sky-700 underline"
                >
                  Zum Basisfall
                </Link>
              ) : null}
            </div>
          </li>
        ))}
      </ul>
      {notice ? (
        <p role="status" className="text-sm text-emerald-700">
          {notice}
        </p>
      ) : null}
      <p className="text-sm text-slate-600">
        Alle Beispiele sind fiktiv.{' '}
        <a href={SAMPLE_DOCS_ZIP} download className="text-sky-700 underline">
          Beispielunterlagen herunterladen (Leipzig, ZIP)
        </a>{' '}
        und im{' '}
        <Link href="/datenraum" className="text-sky-700 underline">
          Datenraum
        </Link>{' '}
        hochladen.
      </p>
    </div>
  );
}
