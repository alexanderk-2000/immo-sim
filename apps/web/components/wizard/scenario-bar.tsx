'use client';

import { useRef, useState } from 'react';
import { EXAMPLES } from '@/lib/examples';
import { MAX_SCENARIOS, useScenarios, type ImportIssue } from '@/lib/scenario-store';
import { SmallButton } from '../form/fields';

export function ScenarioBar() {
  const store = useScenarios();
  const fileRef = useRef<HTMLInputElement>(null);
  const [importIssues, setImportIssues] = useState<ImportIssue[] | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  async function onFile(file: File | undefined) {
    if (!file) return;
    const result = store.importJson(await file.text());
    if (result.ok) {
      setImportIssues(null);
      setNotice(`„${file.name}“ importiert.`);
    } else {
      setNotice(null);
      setImportIssues(result.issues);
    }
    if (fileRef.current) fileRef.current.value = '';
  }

  return (
    <div className="space-y-3 rounded-lg border border-slate-200 bg-white p-4">
      <div className="flex flex-wrap items-center gap-2">
        <div role="tablist" aria-label="Szenarien" className="flex flex-wrap gap-1">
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
        <span className="text-xs text-slate-500">
          {store.scenarios.length} von {MAX_SCENARIOS} Szenarien
        </span>
      </div>
      <div className="flex flex-wrap gap-2">
        <SmallButton disabled={!store.canAdd} onClick={() => store.addScenario()}>
          Szenario duplizieren
        </SmallButton>
        <SmallButton
          disabled={!store.canAdd}
          onClick={() => store.addScenario({ fromFixture: true })}
        >
          Neu aus Beispiel (Berlin-ETW)
        </SmallButton>
        <SmallButton
          danger
          disabled={store.scenarios.length <= 1}
          onClick={() => {
            if (window.confirm('Aktives Szenario wirklich löschen?'))
              store.removeScenario(store.activeId);
          }}
        >
          Szenario löschen
        </SmallButton>
        <SmallButton
          onClick={() => {
            if (window.confirm('Aktives Szenario auf das Beispiel zurücksetzen?'))
              store.resetActive();
          }}
        >
          Auf Beispiel zurücksetzen
        </SmallButton>
        <span className="mx-1 w-px bg-slate-200" aria-hidden />
        <SmallButton onClick={() => store.exportJson()}>JSON exportieren</SmallButton>
        <SmallButton onClick={() => fileRef.current?.click()}>JSON importieren</SmallButton>
        <input
          ref={fileRef}
          type="file"
          accept="application/json,.json"
          aria-label="JSON-Datei zum Import auswählen"
          className="sr-only"
          onChange={(e) => void onFile(e.target.files?.[0])}
        />
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-xs font-medium text-slate-600">Beispiel laden (fiktiv):</span>
        {EXAMPLES.map((ex) => (
          <SmallButton
            key={ex.id}
            onClick={() => {
              const { replaced } = store.loadExample(ex.scenario);
              setImportIssues(null);
              setNotice(
                replaced
                  ? `„${ex.title}“ geladen – aktives Szenario ersetzt (alle Plätze belegt).`
                  : `„${ex.title}“ als neues Szenario geladen.`,
              );
            }}
          >
            {ex.title}
          </SmallButton>
        ))}
      </div>
      {notice ? (
        <p role="status" className="text-sm text-emerald-700">
          {notice}
        </p>
      ) : null}
      {importIssues ? (
        <div
          role="alert"
          className="rounded-md border border-red-300 bg-red-50 p-3 text-sm text-red-800"
        >
          <p className="font-medium">Import fehlgeschlagen – {importIssues.length} Fehler:</p>
          <ul className="mt-1 list-disc space-y-0.5 pl-5">
            {importIssues.slice(0, 30).map((i, k) => (
              <li key={k}>
                <code className="rounded bg-red-100 px-1">{i.path}</code>: {i.message}
              </li>
            ))}
          </ul>
          {importIssues.length > 30 ? (
            <p className="mt-1">… und {importIssues.length - 30} weitere.</p>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
