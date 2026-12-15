'use client';

import Link from 'next/link';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ApiErrorBody, ExtractResponse, UploadResponse } from '@/lib/extraction/api-types';
import { applyProposals, type ApplyError } from '@/lib/extraction/apply';
import { fieldLabel, findField } from '@/lib/extraction/fields';
import {
  MAX_PARALLEL_UPLOADS,
  MAX_TOTAL_BYTES,
  MAX_UPLOAD_BYTES,
  TOO_LARGE_MESSAGE,
  UNSUPPORTED_TYPE_MESSAGE,
  detectMime,
} from '@/lib/extraction/limits';
import type { Extraction } from '@/lib/extraction/schema';
import { SAMPLE_DOCS_ZIP } from '@/lib/examples';
import { useScenarios } from '@/lib/scenario-store';
import { ComponentsPanel, MissingPanel, RisksPanel, WegPanel } from './insights';
import { ReviewTable } from './review-table';
import { UploadZone, type DataroomFile } from './upload-zone';

type ExtractState =
  | { kind: 'idle' }
  | { kind: 'running'; startedAt: number }
  | { kind: 'error'; message: string; noKey: boolean }
  | { kind: 'done'; response: ExtractResponse };

interface ApplyOutcome {
  target: string;
  applied: number;
  errors: ApplyError[];
}

const newLocalId = () => Math.random().toString(36).slice(2, 10);

async function readError(res: Response): Promise<ApiErrorBody> {
  try {
    const body = (await res.json()) as Partial<ApiErrorBody>;
    return { error: body.error ?? `Fehler ${res.status}`, code: body.code };
  } catch {
    return {
      error:
        res.status === 413
          ? TOO_LARGE_MESSAGE
          : `Fehler ${res.status} – der Server hat keine verwertbare Antwort geliefert.`,
    };
  }
}

function defaultAccepted(result: Extraction): Set<number> {
  return new Set(
    result.proposals
      .map((p, i) => (p.confidence !== 'niedrig' && findField(p.path) ? i : -1))
      .filter((i) => i >= 0),
  );
}

export function Dataroom() {
  const { active, hydrated, updateScenario, addScenario, canAdd } = useScenarios();
  const [files, setFiles] = useState<DataroomFile[]>([]);
  const [hints, setHints] = useState('');
  const [extract, setExtract] = useState<ExtractState>({ kind: 'idle' });
  const [accepted, setAccepted] = useState<Set<number>>(new Set());
  const [outcome, setOutcome] = useState<ApplyOutcome | null>(null);
  const [noKey, setNoKey] = useState(false);
  const [now, setNow] = useState(0);
  const blobs = useRef(new Map<string, File>());

  // Upload queue: at most MAX_PARALLEL_UPLOADS requests at a time, one file per request.
  useEffect(() => {
    const running = files.filter((f) => f.status === 'uploading').length;
    const next = files
      .filter((f) => f.status === 'queued')
      .slice(0, Math.max(0, MAX_PARALLEL_UPLOADS - running));
    if (next.length === 0) return;
    const ids = new Set(next.map((f) => f.localId));
    setFiles((fs) => fs.map((f) => (ids.has(f.localId) ? { ...f, status: 'uploading' } : f)));
    for (const f of next) {
      const blob = blobs.current.get(f.localId);
      if (!blob) continue;
      const form = new FormData();
      form.append('file', blob, f.name);
      void fetch('/api/dataroom/upload', { method: 'POST', body: form })
        .then(async (res) => {
          if (!res.ok) {
            const err = await readError(res);
            if (err.code === 'no_api_key') setNoKey(true);
            return { status: 'error' as const, error: err.error };
          }
          const body = (await res.json()) as UploadResponse;
          return { status: 'done' as const, fileId: body.fileId, mimeType: body.mimeType };
        })
        .catch(() => ({ status: 'error' as const, error: 'Netzwerkfehler beim Hochladen.' }))
        .then((patch) =>
          setFiles((fs) => fs.map((x) => (x.localId === f.localId ? { ...x, ...patch } : x))),
        );
    }
  }, [files]);

  useEffect(() => {
    if (extract.kind !== 'running') return;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [extract.kind]);

  const addFiles = useCallback((list: File[]) => {
    const entries: DataroomFile[] = list.map((file) => {
      const localId = newLocalId();
      const mimeType = detectMime(file.name, file.type);
      blobs.current.set(localId, file);
      const error = !mimeType
        ? UNSUPPORTED_TYPE_MESSAGE
        : file.size > MAX_UPLOAD_BYTES
          ? TOO_LARGE_MESSAGE
          : undefined;
      return {
        localId,
        name: file.name,
        size: file.size,
        mimeType,
        status: error ? 'error' : 'queued',
        error,
      };
    });
    setFiles((fs) => [...fs, ...entries]);
  }, []);

  const uploaded = files.filter((f) => f.status === 'done' && f.fileId);
  const busy = files.some((f) => f.status === 'uploading' || f.status === 'queued');
  const totalBytes = uploaded.reduce((s, f) => s + f.size, 0);
  const result = extract.kind === 'done' ? extract.response.result : null;

  async function runExtraction() {
    setOutcome(null);
    setExtract({ kind: 'running', startedAt: Date.now() });
    setNow(Date.now());
    try {
      const res = await fetch('/api/dataroom/extract', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          files: uploaded.map((f) => ({
            fileId: f.fileId,
            name: f.name,
            mimeType: f.mimeType,
            size: f.size,
          })),
          hints: hints.trim() || undefined,
          referenceYear: active.scenario.simulation?.startYear,
        }),
      });
      if (!res.ok) {
        const err = await readError(res);
        const isNoKey = err.code === 'no_api_key';
        if (isNoKey) setNoKey(true);
        setExtract({ kind: 'error', message: err.error, noKey: isNoKey });
        return;
      }
      const response = (await res.json()) as ExtractResponse;
      setAccepted(defaultAccepted(response.result));
      setExtract({ kind: 'done', response });
    } catch {
      setExtract({
        kind: 'error',
        message: 'Netzwerkfehler oder Zeitüberschreitung bei der Analyse.',
        noKey: false,
      });
    }
  }

  const acceptedProposals = useMemo(
    () => (result ? result.proposals.filter((_, i) => accepted.has(i)) : []),
    [result, accepted],
  );

  function apply(mode: 'active' | 'new') {
    if (!result) return;
    const { scenario, errors } = applyProposals(active.scenario, acceptedProposals);
    if (mode === 'active') {
      updateScenario(scenario);
      setOutcome({
        target: `aktives Szenario „${scenario.name}“`,
        applied: acceptedProposals.length,
        errors,
      });
      return;
    }
    const id = addScenario();
    if (!id) return;
    const named = { ...scenario, name: `${active.scenario.name} (Datenraum)` };
    updateScenario(named, id);
    setOutcome({
      target: `neues Szenario „${named.name}“`,
      applied: acceptedProposals.length,
      errors,
    });
  }

  const elapsed =
    extract.kind === 'running' ? Math.max(0, Math.round((now - extract.startedAt) / 1000)) : 0;

  return (
    <div className="space-y-6">
      <header>
        <p className="text-sm font-medium text-slate-500">Datenraum & Exposé</p>
        <h1 className="mt-1 text-3xl font-semibold">Datenraum</h1>
        <p className="mt-2 max-w-3xl text-slate-600">
          Lade die Unterlagen zum Objekt hoch. Claude liest sie und schlägt Eingaben für dein
          Szenario vor – jeweils mit Quelle und wörtlichem Zitat. Du prüfst jeden Wert und
          übernimmst nur, was passt.
        </p>
        <p className="mt-3 max-w-3xl rounded-md bg-sky-50 px-3 py-2 text-xs text-sky-900">
          Datenschutz: Die Dokumente werden zur Analyse an die Anthropic API (Claude) übertragen und
          dort bis zu 24 Stunden gespeichert, danach automatisch gelöscht. Lade keine Unterlagen
          hoch, zu deren Weitergabe du nicht berechtigt bist (z. B. personenbezogene Mieterdaten
          ggf. vorher schwärzen).
        </p>
        <p className="mt-3 text-sm text-slate-600">
          Zum Ausprobieren:{' '}
          <a href={SAMPLE_DOCS_ZIP} download className="text-sky-700 underline">
            Beispielunterlagen herunterladen
          </a>{' '}
          (fiktive Leipzig-ETW, ZIP – vor dem Hochladen entpacken; Szenario „Leipzig-ETW“ über die
          Startseite laden).
        </p>
      </header>

      {noKey ? <NoKeyNotice /> : null}

      <section aria-labelledby="dr-upload" className="space-y-3">
        <h2 id="dr-upload" className="text-lg font-semibold">
          1. Dokumente hochladen
        </h2>
        <UploadZone
          files={files}
          documents={result?.documents ?? []}
          disabled={extract.kind === 'running'}
          onAdd={addFiles}
          onRemove={(id) => {
            blobs.current.delete(id);
            setFiles((fs) => fs.filter((f) => f.localId !== id));
          }}
          onRetry={(id) =>
            setFiles((fs) =>
              fs.map((f) =>
                f.localId === id && f.size <= MAX_UPLOAD_BYTES
                  ? { ...f, status: 'queued', error: undefined }
                  : f,
              ),
            )
          }
        />
      </section>

      <section aria-labelledby="dr-extract" className="space-y-3">
        <h2 id="dr-extract" className="text-lg font-semibold">
          2. Daten extrahieren
        </h2>
        <label className="block text-sm">
          <span className="font-medium text-slate-800">Hinweise (optional)</span>
          <textarea
            value={hints}
            onChange={(e) => setHints(e.target.value)}
            rows={2}
            placeholder="z. B. „Es geht um WE 12 im 2. OG links“ oder „MFH mit 6 Einheiten“"
            className="mt-1 w-full rounded-md border border-slate-300 px-2.5 py-1.5 text-sm"
          />
        </label>
        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={runExtraction}
            disabled={
              uploaded.length === 0 ||
              busy ||
              extract.kind === 'running' ||
              totalBytes > MAX_TOTAL_BYTES
            }
            className="rounded-md bg-sky-700 px-4 py-2 text-sm font-medium text-white shadow-sm hover:bg-sky-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-600 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {extract.kind === 'running' ? 'Analysiere …' : 'Daten extrahieren'}
          </button>
          <span className="text-sm text-slate-600" role="status" aria-live="polite">
            {extract.kind === 'running'
              ? `Claude liest ${uploaded.length} Dokument(e) … ${Math.floor(elapsed / 60)}:${String(elapsed % 60).padStart(2, '0')} – große Datenräume brauchen einige Minuten.`
              : busy
                ? 'Warte auf Uploads …'
                : uploaded.length === 0
                  ? 'Noch keine Dokumente hochgeladen.'
                  : `${uploaded.length} Dokument(e) bereit.`}
          </span>
        </div>
        {totalBytes > MAX_TOTAL_BYTES ? (
          <p className="text-sm text-red-700">
            Zusammen mehr als 32 MB – je Analyse sind max. 32 MB bzw. 600 PDF-Seiten möglich. Bitte
            Dokumente entfernen und in mehreren Durchläufen analysieren.
          </p>
        ) : null}
        {extract.kind === 'error' && !extract.noKey ? (
          <p role="alert" className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-800">
            {extract.message}
          </p>
        ) : null}
      </section>

      {extract.kind === 'done' && result ? (
        <section aria-labelledby="dr-review" className="space-y-4">
          <div className="flex flex-wrap items-baseline gap-3">
            <h2 id="dr-review" className="text-lg font-semibold">
              3. Vorschläge prüfen
            </h2>
            {extract.response.demo ? (
              <span className="rounded bg-fuchsia-100 px-2 py-0.5 text-xs font-semibold text-fuchsia-800">
                Demo – simulierte Werte, keine echte Analyse
              </span>
            ) : (
              <span className="text-xs text-slate-500">
                Modell: {extract.response.model}
                {extract.response.servedByFallback ? ' (Fallback)' : ''}
              </span>
            )}
          </div>
          <p className="text-sm text-slate-600">
            Vorausgewählt sind Werte mit Konfidenz „hoch“ und „mittel“. Klick auf die Quelle zeigt
            das Zitat. Verglichen wird mit dem aktiven Szenario „
            {hydrated ? active.scenario.name : '…'}“.
          </p>
          <ReviewTable
            proposals={result.proposals}
            accepted={accepted}
            scenario={active.scenario}
            onToggle={(i) =>
              setAccepted((s) => {
                const n = new Set(s);
                if (n.has(i)) n.delete(i);
                else n.add(i);
                return n;
              })
            }
            onToggleAll={(on) =>
              setAccepted(
                on
                  ? new Set(
                      result.proposals
                        .map((p, i) => (findField(p.path) ? i : -1))
                        .filter((i) => i >= 0),
                    )
                  : new Set(),
              )
            }
          />
          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={() => apply('active')}
              disabled={accepted.size === 0}
              className="rounded-md bg-sky-700 px-4 py-2 text-sm font-medium text-white shadow-sm hover:bg-sky-800 disabled:opacity-50"
            >
              In aktives Szenario übernehmen ({accepted.size})
            </button>
            <button
              type="button"
              onClick={() => apply('new')}
              disabled={accepted.size === 0 || !canAdd}
              title={canAdd ? undefined : 'Maximal 3 Szenarien – bitte zuerst eines löschen.'}
              className="rounded-md border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-800 shadow-sm hover:bg-slate-100 disabled:opacity-50"
            >
              Als neues Szenario anlegen
            </button>
          </div>
          {outcome ? <OutcomeNotice outcome={outcome} /> : null}

          <div className="grid gap-4 md:grid-cols-2">
            <RisksPanel risks={result.risks} />
            <div className="space-y-4">
              <MissingPanel missing={result.missing} />
              <WegPanel figures={result.wegFigures} />
              <ComponentsPanel components={result.components} />
            </div>
          </div>
        </section>
      ) : null}
    </div>
  );
}

function OutcomeNotice({ outcome }: { outcome: ApplyOutcome }) {
  const ok = outcome.errors.length === 0;
  return (
    <div
      role="status"
      className={`rounded-md px-3 py-2 text-sm ${ok ? 'bg-emerald-50 text-emerald-900' : 'bg-amber-50 text-amber-900'}`}
    >
      <p>
        {outcome.applied} Wert(e) ins {outcome.target} übernommen.{' '}
        <Link href="/eingabe" className="font-medium underline">
          Zur Eingabe
        </Link>
      </p>
      {!ok ? (
        <>
          <p className="mt-1">Bitte im Assistenten prüfen:</p>
          <ul className="mt-1 list-disc pl-5">
            {outcome.errors.map((e, i) => (
              <li key={i}>
                {findField(e.path) ? fieldLabel(e.path) : <code>{e.path}</code>}: {e.message}
              </li>
            ))}
          </ul>
        </>
      ) : null}
    </div>
  );
}

function NoKeyNotice() {
  return (
    <div
      role="alert"
      className="rounded-lg border border-amber-300 bg-amber-50 p-4 text-sm text-amber-950"
    >
      <p className="font-semibold">ANTHROPIC_API_KEY ist nicht gesetzt</p>
      <p className="mt-1">
        Die Dokumentenanalyse braucht einen API-Schlüssel der Claude API auf dem Server. So richtest
        du ihn ein:
      </p>
      <ol className="mt-2 list-decimal space-y-1 pl-5">
        <li>
          Schlüssel in der Anthropic Console unter „API Keys“ erstellen (console.anthropic.com).
        </li>
        <li>
          Vercel: Projekt → Settings → Environment Variables → <code>ANTHROPIC_API_KEY</code>{' '}
          hinzufügen (Production und Preview), danach neu deployen.
        </li>
        <li>
          Lokal: <code>ANTHROPIC_API_KEY=…</code> in <code>apps/web/.env.local</code> eintragen und
          den Dev-Server neu starten. Zum Testen ohne Schlüssel: <code>DATAROOM_MOCK=1</code>{' '}
          (Demo-Daten).
        </li>
      </ol>
    </div>
  );
}
