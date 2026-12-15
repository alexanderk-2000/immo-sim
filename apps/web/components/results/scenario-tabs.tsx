'use client';

import { useScenarios } from '@/lib/scenario-store';

export function ScenarioTabs() {
  const store = useScenarios();
  if (store.scenarios.length < 2) return null;
  return (
    <div role="tablist" aria-label="Szenario wählen" className="flex flex-wrap gap-1 print:hidden">
      {store.scenarios.map((s, i) => (
        <button
          key={s.id}
          role="tab"
          type="button"
          aria-selected={s.id === store.activeId}
          onClick={() => store.setActive(s.id)}
          className={`rounded-md px-3 py-1.5 text-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-600 ${
            s.id === store.activeId
              ? 'bg-slate-900 text-white'
              : 'bg-slate-100 text-slate-800 hover:bg-slate-200'
          }`}
        >
          {i + 1}. {s.scenario.name || 'Ohne Namen'}
        </button>
      ))}
    </div>
  );
}

export const btnClass =
  'rounded-md border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-800 hover:bg-slate-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-600 disabled:opacity-50';
