'use client';

import dynamic from 'next/dynamic';
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useScenarios } from '@/lib/scenario-store';
import { formatNum, formatPct } from '@/lib/format';
import type { AnalyzeEvent } from '@/lib/twin/api-types';
import { applyAssessments, mapConditionToLife } from '@/lib/twin/components-map';
import { clampBalconyFactor, livingArea } from '@/lib/twin/geometry';
import { makeThumbnail, prepareImageForUpload } from '@/lib/twin/image-resize';
import { COMPONENT_LABELS_DE, ROOM_COLORS, fileRefId, type FloorPlanModel } from '@/lib/twin/model';
import { loadTwin, parseTwinJson, saveTwin } from '@/lib/twin/storage';
import { TwinPlan2D } from './TwinPlan2D';
import type { ViewerMode } from './TwinViewer';

const TwinViewer = dynamic(() => import('./TwinViewer'), {
  ssr: false,
  loading: () => (
    <div className="flex h-[560px] items-center justify-center rounded-lg border border-slate-200 bg-white text-sm text-slate-500">
      3D-Ansicht wird geladen …
    </div>
  ),
});

const MAX_FILES = 6;
const AREA_TOLERANCE = 0.03;

type RunState =
  | { kind: 'idle' }
  | { kind: 'running'; message: string; chars: number; startedAt: number }
  | { kind: 'error'; message: string };

const btn =
  'rounded-md px-3 py-1.5 text-sm font-medium disabled:cursor-not-allowed disabled:opacity-50';
const btnPrimary = `${btn} bg-sky-700 text-white hover:bg-sky-800`;
const btnSecondary = `${btn} border border-slate-300 bg-white text-slate-700 hover:bg-slate-50`;

const CONDITION_STYLE = {
  gut: 'bg-emerald-100 text-emerald-800',
  mittel: 'bg-amber-100 text-amber-800',
  schlecht: 'bg-rose-100 text-rose-800',
} as const;

export function TwinWorkbench() {
  const { hydrated, active, updateScenario } = useScenarios();
  const scenarioId = active.id;
  const scenario = active.scenario;

  const [plans, setPlans] = useState<File[]>([]);
  const [photos, setPhotos] = useState<File[]>([]);
  const [run, setRun] = useState<RunState>({ kind: 'idle' });
  const [model, setModel] = useState<FloorPlanModel | null>(null);
  const [balconyFactor, setBalconyFactor] = useState(0.25);
  const [thumbnails, setThumbnails] = useState<Record<string, string>>({});
  const [photoUrls, setPhotoUrls] = useState<Record<string, string>>({});
  const [selectedRoomId, setSelectedRoomId] = useState<string | null>(null);
  const [view, setView] = useState<'3d' | '2d'>('3d');
  const [mode, setMode] = useState<ViewerMode>('orbit');
  const [dollhouse, setDollhouse] = useState(false);
  const [showLabels, setShowLabels] = useState(true);
  const [levelId, setLevelId] = useState<string>('');
  const [notice, setNotice] = useState<string | null>(null);
  const importRef = useRef<HTMLInputElement>(null);
  const loadedFor = useRef<string | null>(null);

  // Load the stored twin of the active scenario.
  useEffect(() => {
    if (!hydrated || loadedFor.current === scenarioId) return;
    loadedFor.current = scenarioId;
    const stored = loadTwin(scenarioId);
    setModel(stored?.model ?? null);
    setBalconyFactor(stored?.balconyFactor ?? 0.25);
    setThumbnails(stored?.thumbnails ?? {});
    setSelectedRoomId(null);
    setNotice(null);
  }, [hydrated, scenarioId]);

  // Persist on change.
  useEffect(() => {
    if (!hydrated || loadedFor.current !== scenarioId) return;
    const ok = saveTwin(scenarioId, model ? { model, balconyFactor, thumbnails } : null);
    if (!ok)
      setNotice('Speichern im Browser fehlgeschlagen (Speicher voll?). Bitte JSON exportieren.');
  }, [hydrated, scenarioId, model, balconyFactor, thumbnails]);

  useEffect(() => {
    if (model && !model.levels.some((l) => l.id === levelId)) setLevelId(model.levels[0]!.id);
  }, [model, levelId]);

  useEffect(
    () => () => Object.values(photoUrls).forEach((u) => URL.revokeObjectURL(u)),
    [photoUrls],
  );

  const totalFiles = plans.length + photos.length;

  const addFiles = (kind: 'plan' | 'photo', list: FileList | null) => {
    if (!list) return;
    const incoming = Array.from(list);
    const room = MAX_FILES - totalFiles;
    if (incoming.length > room) {
      setNotice(
        `Höchstens ${MAX_FILES} Dateien pro Analyse – ${incoming.length - room} Datei(en) ignoriert.`,
      );
    }
    const accepted = incoming.slice(0, Math.max(0, room));
    if (kind === 'plan') setPlans((p) => [...p, ...accepted]);
    else setPhotos((p) => [...p, ...accepted]);
  };

  const generate = useCallback(async () => {
    setNotice(null);
    setRun({
      kind: 'running',
      message: 'Dateien werden vorbereitet …',
      chars: 0,
      startedAt: Date.now(),
    });
    try {
      const preparedPlans = await Promise.all(plans.map((f) => prepareImageForUpload(f, 'plan')));
      const preparedPhotos = await Promise.all(
        photos.map((f) => prepareImageForUpload(f, 'photo')),
      );
      const tooBig = [...preparedPlans, ...preparedPhotos].find((f) => f.size > 4 * 1024 * 1024);
      if (tooBig)
        throw new Error(`„${tooBig.name}“ ist auch nach dem Verkleinern größer als 4 MB.`);

      const form = new FormData();
      preparedPlans.forEach((f) => form.append('plans', f, f.name));
      preparedPhotos.forEach((f) => form.append('photos', f, f.name));

      setRun((r) => (r.kind === 'running' ? { ...r, message: 'Upload und Analyse …' } : r));
      const res = await fetch('/api/floorplan/analyze', { method: 'POST', body: form });
      if (!res.ok || !res.body) {
        const data = (await res.json().catch(() => null)) as { error?: string } | null;
        throw new Error(data?.error ?? `Serverfehler (${res.status}).`);
      }
      const result = await readEvents(res.body, (e) =>
        setRun((r) =>
          r.kind !== 'running'
            ? r
            : e.type === 'status'
              ? { ...r, message: e.message }
              : e.type === 'progress'
                ? { ...r, chars: e.outputChars }
                : r,
        ),
      );

      // Photo URLs: ids follow the upload order (plans first, then photos).
      const urls: Record<string, string> = {};
      const thumbs: Record<string, string> = {};
      await Promise.all(
        preparedPhotos.map(async (f, i) => {
          const id = fileRefId('photo', preparedPlans.length + i);
          urls[id] = URL.createObjectURL(f);
          const t = await makeThumbnail(f);
          if (t) thumbs[id] = t;
        }),
      );
      setPhotoUrls(urls);
      setThumbnails(thumbs);
      setModel(result);
      setSelectedRoomId(null);
      setRun({ kind: 'idle' });
    } catch (err) {
      setRun({ kind: 'error', message: err instanceof Error ? err.message : String(err) });
    }
  }, [plans, photos]);

  const area = useMemo(
    () => (model ? livingArea(model.rooms, { balconyFactor }) : null),
    [model, balconyFactor],
  );
  const scenarioArea =
    typeof scenario.property?.livingArea === 'number' ? scenario.property.livingArea : null;
  const areaDiff = area && scenarioArea ? (area.total - scenarioArea) / scenarioArea : null;
  const units = scenario.property?.units ?? [];
  const canApplyArea = !!area && area.total > 0 && units.length === 1;

  const applyArea = () => {
    if (!area || !canApplyArea) return;
    const total = Math.round(area.total * 100) / 100;
    updateScenario({
      ...scenario,
      property: {
        ...scenario.property,
        livingArea: total,
        units: units.map((u) => ({ ...u, livingArea: total })),
      },
    });
    setNotice(`Wohnfläche ${formatNum(total)} m² ins Szenario „${scenario.name}“ übernommen.`);
  };

  const applyComponents = () => {
    if (!model || model.components.length === 0) return;
    const components = applyAssessments(scenario.property?.components ?? [], model.components);
    updateScenario({ ...scenario, property: { ...scenario.property, components } });
    setNotice(
      `Bauteilzustand (${model.components.length} Bewertung(en)) ins Szenario „${scenario.name}“ übernommen. Kosten je m² bitte unter Eingabe prüfen.`,
    );
  };

  const exportJson = () => {
    if (!model) return;
    const blob = new Blob([JSON.stringify(model, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `immo-sim-zwilling-${scenarioId}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const importJson = async (file: File | undefined) => {
    if (!file) return;
    const res = parseTwinJson(await file.text());
    if (!res.ok) {
      setNotice(`Import fehlgeschlagen: ${res.message}`);
      return;
    }
    setModel(res.model);
    setThumbnails({});
    setPhotoUrls({});
    setSelectedRoomId(null);
    setNotice('Zwillingsmodell importiert.');
  };

  const selectedRoom = model?.rooms.find((r) => r.id === selectedRoomId) ?? null;
  const photoSrc = (id: string) => photoUrls[id] ?? thumbnails[id];
  const running = run.kind === 'running';

  return (
    <div className="space-y-6">
      <header>
        <p className="text-sm font-medium text-slate-500">Zusatzfunktion</p>
        <h1 className="mt-1 text-3xl font-semibold">3D-Zwilling</h1>
        <p className="mt-2 max-w-3xl text-slate-600">
          Aus Grundrissen und Fotos entsteht ein begehbares 3D-Modell der Wohnung mit Räumen,
          Wänden, Türen und Fenstern. Wohnfläche (WoFlV) und Bauteilzustand lassen sich ins aktive
          Szenario „{scenario.name}“ übernehmen.
        </p>
        <p className="mt-2 max-w-3xl rounded-md bg-amber-50 px-3 py-2 text-sm text-amber-900">
          Hinweis: Das Modell ist eine parametrische Rekonstruktion aus den Plänen, kein Aufmaß und
          keine Photogrammetrie. Maße und Flächen sind nur so genau wie die Bemaßung der Pläne; der
          Bauteilzustand beruht allein auf sichtbaren Merkmalen der Fotos.
        </p>
      </header>

      <section className="rounded-lg border border-slate-200 bg-white p-5">
        <h2 className="text-lg font-semibold">1. Unterlagen hochladen</h2>
        <div className="mt-4 grid gap-4 md:grid-cols-2">
          <DropZone
            label="Grundrisse"
            hint="PDF, JPG oder PNG – bemaßte Pläne liefern die besten Ergebnisse"
            accept="application/pdf,image/png,image/jpeg,image/webp"
            files={plans}
            onAdd={(l) => addFiles('plan', l)}
            onRemove={(i) => setPlans((p) => p.filter((_, k) => k !== i))}
            disabled={running}
            testId="twin-plans"
          />
          <DropZone
            label="Fotos"
            hint="JPG oder PNG – Räume, Fenster, Bad, Heizung, Fassade"
            accept="image/png,image/jpeg,image/webp"
            files={photos}
            onAdd={(l) => addFiles('photo', l)}
            onRemove={(i) => setPhotos((p) => p.filter((_, k) => k !== i))}
            disabled={running}
            testId="twin-photos"
          />
        </div>
        <div className="mt-4 flex flex-wrap items-center gap-3">
          <button
            type="button"
            className={btnPrimary}
            disabled={running || plans.length === 0}
            onClick={() => void generate()}
          >
            {running ? 'Zwilling wird erzeugt …' : 'Zwilling erzeugen'}
          </button>
          <span className="text-xs text-slate-500">
            {totalFiles}/{MAX_FILES} Dateien · je höchstens 4 MB (große Bilder werden vorher
            verkleinert)
          </span>
          <span className="flex-1" />
          <button type="button" className={btnSecondary} onClick={() => importRef.current?.click()}>
            JSON importieren
          </button>
          <button type="button" className={btnSecondary} onClick={exportJson} disabled={!model}>
            JSON exportieren
          </button>
          <input
            ref={importRef}
            type="file"
            accept="application/json,.json"
            className="hidden"
            onChange={(e) => {
              void importJson(e.target.files?.[0]);
              e.target.value = '';
            }}
          />
        </div>
        {running && <Progress run={run} />}
        {run.kind === 'error' && (
          <p role="alert" className="mt-3 rounded-md bg-rose-50 px-3 py-2 text-sm text-rose-800">
            {run.message}
          </p>
        )}
        {notice && (
          <p role="status" className="mt-3 rounded-md bg-sky-50 px-3 py-2 text-sm text-sky-900">
            {notice}
          </p>
        )}
      </section>

      {model && area && (
        <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_340px]">
          <section className="space-y-3">
            <div className="flex flex-wrap items-center gap-2">
              <Toggle
                options={[
                  ['3d', '3D'],
                  ['2d', '2D-Plan'],
                ]}
                value={view}
                onChange={(v) => setView(v as '3d' | '2d')}
              />
              {view === '3d' && (
                <>
                  <Toggle
                    options={[
                      ['orbit', 'Umkreisen'],
                      ['walk', 'Begehen'],
                    ]}
                    value={mode}
                    onChange={(v) => setMode(v as ViewerMode)}
                  />
                  <label className="flex items-center gap-1.5 text-sm text-slate-700">
                    <input
                      type="checkbox"
                      checked={dollhouse}
                      onChange={(e) => setDollhouse(e.target.checked)}
                    />
                    Wände niedrig
                  </label>
                  <label className="flex items-center gap-1.5 text-sm text-slate-700">
                    <input
                      type="checkbox"
                      checked={showLabels}
                      onChange={(e) => setShowLabels(e.target.checked)}
                    />
                    Beschriftung
                  </label>
                </>
              )}
              {view === '2d' && model.levels.length > 1 && (
                <select
                  className="rounded-md border border-slate-300 px-2 py-1 text-sm"
                  value={levelId}
                  onChange={(e) => setLevelId(e.target.value)}
                  aria-label="Geschoss"
                >
                  {model.levels.map((l) => (
                    <option key={l.id} value={l.id}>
                      {l.name}
                    </option>
                  ))}
                </select>
              )}
            </div>
            <div data-testid="twin-view">
              {view === '3d' ? (
                <TwinViewer
                  model={model}
                  selectedRoomId={selectedRoomId}
                  onSelectRoom={setSelectedRoomId}
                  mode={mode}
                  cutHeight={dollhouse ? 1.2 : null}
                  showLabels={showLabels}
                />
              ) : (
                <TwinPlan2D
                  model={model}
                  levelId={levelId || model.levels[0]!.id}
                  selectedRoomId={selectedRoomId}
                  onSelectRoom={setSelectedRoomId}
                />
              )}
            </div>
            {selectedRoom ? (
              <div className="rounded-lg border border-slate-200 bg-white p-4">
                <div className="flex items-baseline justify-between gap-2">
                  <h3 className="font-semibold">
                    {selectedRoom.name}{' '}
                    <span className="text-sm font-normal text-slate-500">
                      ({selectedRoom.type})
                    </span>
                  </h3>
                  <button
                    type="button"
                    className="text-sm text-sky-700 underline"
                    onClick={() => setSelectedRoomId(null)}
                  >
                    Auswahl aufheben
                  </button>
                </div>
                <p className="mt-1 text-sm text-slate-600">
                  Grundfläche {formatNum(selectedRoom.area)} m²
                  {selectedRoom.annotatedArea !== undefined &&
                    ` · laut Plan ${formatNum(selectedRoom.annotatedArea)} m²`}{' '}
                  · lichte Höhe {formatNum(selectedRoom.ceilingHeight)} m
                </p>
                <RoomPhotos
                  photos={model.photos.filter((p) => p.roomId === selectedRoom.id)}
                  src={photoSrc}
                />
              </div>
            ) : (
              <p className="text-sm text-slate-500">
                Raum anklicken, um Fläche und zugeordnete Fotos zu sehen.
              </p>
            )}
          </section>

          <aside className="space-y-4">
            <Panel title="Räume">
              <ul className="divide-y divide-slate-100 text-sm">
                {model.rooms.map((r) => {
                  const pr = area.perRoom.find((p) => p.id === r.id);
                  return (
                    <li key={r.id}>
                      <button
                        type="button"
                        onClick={() => setSelectedRoomId(r.id)}
                        className={`flex w-full items-center gap-2 px-1 py-1.5 text-left hover:bg-slate-50 ${
                          r.id === selectedRoomId ? 'bg-sky-50' : ''
                        }`}
                      >
                        <span
                          className="h-3 w-3 shrink-0 rounded-sm"
                          style={{ background: ROOM_COLORS[r.type] }}
                        />
                        <span className="flex-1 truncate">{r.name}</span>
                        <span className="tabular-nums">{formatNum(r.area)} m²</span>
                        {pr && pr.factor !== 1 && (
                          <span className="text-xs text-slate-500">×{formatPct(pr.factor)}</span>
                        )}
                      </button>
                    </li>
                  );
                })}
              </ul>
              <dl className="mt-3 space-y-1 border-t border-slate-200 pt-3 text-sm">
                <div className="flex justify-between">
                  <dt className="text-slate-600">Grundfläche gesamt</dt>
                  <dd className="tabular-nums">{formatNum(area.floorArea)} m²</dd>
                </div>
                <div className="flex justify-between font-semibold">
                  <dt>Wohnfläche (WoFlV)</dt>
                  <dd className="tabular-nums" data-testid="twin-living-area">
                    {formatNum(area.total)} m²
                  </dd>
                </div>
                <div className="flex justify-between">
                  <dt className="text-slate-600">Szenario-Wohnfläche</dt>
                  <dd className="tabular-nums">
                    {scenarioArea !== null ? `${formatNum(scenarioArea)} m²` : '–'}
                  </dd>
                </div>
              </dl>
              <label className="mt-3 block text-sm text-slate-700">
                Balkonanteil (§ 4 Nr. 4 WoFlV): {formatPct(balconyFactor)}
                <input
                  type="range"
                  min={0.25}
                  max={0.5}
                  step={0.05}
                  value={balconyFactor}
                  onChange={(e) => setBalconyFactor(clampBalconyFactor(Number(e.target.value)))}
                  className="mt-1 w-full"
                />
                <span className="text-xs text-slate-500">
                  In der Regel 25 %, höchstens 50 %. Räume mit lichter Höhe 1–2 m zählen zur Hälfte,
                  unter 1 m nicht.
                </span>
              </label>
              {areaDiff !== null && Math.abs(areaDiff) > AREA_TOLERANCE && (
                <p className="mt-3 rounded-md bg-amber-50 px-2 py-1.5 text-sm text-amber-900">
                  Abweichung zur Szenario-Wohnfläche: {areaDiff > 0 ? '+' : ''}
                  {formatPct(areaDiff)} (mehr als 3 %).
                </p>
              )}
              <button
                type="button"
                className={`${btnSecondary} mt-3 w-full`}
                onClick={applyArea}
                disabled={!canApplyArea}
              >
                Wohnfläche ins Szenario übernehmen
              </button>
              {units.length > 1 && (
                <p className="mt-1 text-xs text-slate-500">
                  MFH mit mehreren Einheiten: Wohnfläche bitte je Einheit unter Eingabe pflegen.
                </p>
              )}
            </Panel>

            <Panel title="Bauteilzustand">
              {model.components.length === 0 ? (
                <p className="text-sm text-slate-500">Keine Bauteile auf den Fotos beurteilbar.</p>
              ) : (
                <>
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="text-left text-xs text-slate-500">
                        <th className="pb-1 font-medium">Bauteil</th>
                        <th className="pb-1 font-medium">Zustand</th>
                        <th className="pb-1 pl-2 text-right font-medium">Alter</th>
                        <th className="pb-1 pl-2 text-right font-medium">Rest</th>
                      </tr>
                    </thead>
                    <tbody>
                      {model.components.map((c, i) => {
                        const m = mapConditionToLife(c);
                        return (
                          <tr
                            key={`${c.type}-${i}`}
                            className="border-t border-slate-100 align-top"
                          >
                            <td className="py-1.5">
                              {COMPONENT_LABELS_DE[c.type]}
                              <div className="text-xs text-slate-500">{c.evidence.note}</div>
                            </td>
                            <td className="py-1.5">
                              <span
                                className={`rounded px-1.5 py-0.5 text-xs ${CONDITION_STYLE[c.condition]}`}
                              >
                                {c.condition}
                              </span>
                            </td>
                            <td className="py-1.5 pl-2 text-right whitespace-nowrap tabular-nums">
                              {m.ageYears} J.
                            </td>
                            <td
                              className="py-1.5 pl-2 text-right whitespace-nowrap tabular-nums"
                              title={m.basis}
                            >
                              {m.remainingLifeYears} J.
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                  <p className="mt-2 text-xs text-slate-500">
                    Restnutzungsdauer = Anteil der typischen Lebensdauer je Zustand (gut 50–100 %,
                    mittel 20–50 %, schlecht 0–20 %); Kosten je m² bleiben aus dem Szenario
                    erhalten.
                  </p>
                  <button
                    type="button"
                    className={`${btnSecondary} mt-3 w-full`}
                    onClick={applyComponents}
                  >
                    Bauteilzustand ins Szenario übernehmen
                  </button>
                </>
              )}
            </Panel>

            <Panel title={`Hinweise (${model.meta.warnings.length})`}>
              <p className="text-xs text-slate-500">
                Quelle:{' '}
                {model.meta.source === 'claude'
                  ? `KI-Analyse (${model.meta.model})`
                  : model.meta.source === 'mock'
                    ? 'Mock-Daten'
                    : 'Import'}
                {' · '}Konfidenz:{' '}
                {{ low: 'niedrig', medium: 'mittel', high: 'hoch' }[model.meta.confidence]}
                {' · '}Maßstab: {model.scale.notes || model.scale.method}
              </p>
              {model.meta.warnings.length > 0 && (
                <ul className="mt-2 list-disc space-y-1 pl-4 text-sm text-slate-700">
                  {model.meta.warnings.map((w) => (
                    <li key={w}>{w}</li>
                  ))}
                </ul>
              )}
            </Panel>

            {model.photos.some((p) => !p.roomId) && (
              <Panel title="Nicht zugeordnete Fotos">
                <RoomPhotos photos={model.photos.filter((p) => !p.roomId)} src={photoSrc} />
              </Panel>
            )}
          </aside>
        </div>
      )}
    </div>
  );
}

async function readEvents(body: ReadableStream<Uint8Array>, onEvent: (e: AnalyzeEvent) => void) {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let result: FloorPlanModel | null = null;
  for (;;) {
    const { value, done } = await reader.read();
    if (value) buffer += decoder.decode(value, { stream: !done });
    const lines = buffer.split('\n');
    buffer = done ? '' : (lines.pop() ?? '');
    for (const line of lines) {
      if (!line.trim()) continue;
      const e = JSON.parse(line) as AnalyzeEvent;
      if (e.type === 'error') throw new Error(e.message);
      if (e.type === 'result') result = e.model;
      else onEvent(e);
    }
    if (done) break;
  }
  if (!result) throw new Error('Keine Antwort vom Server erhalten.');
  return result;
}

function Progress({ run }: { run: Extract<RunState, { kind: 'running' }> }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  const secs = Math.max(0, Math.round((now - run.startedAt) / 1000));
  return (
    <div className="mt-3" role="status" aria-live="polite">
      <div className="h-1.5 w-full overflow-hidden rounded bg-slate-100">
        <div className="h-full w-1/3 animate-pulse rounded bg-sky-600" />
      </div>
      <p className="mt-1 text-sm text-slate-600">
        {run.message} · {secs} s
        {run.chars > 0 && ` · ${formatNum(run.chars)} Zeichen Modellantwort`}
      </p>
    </div>
  );
}

function DropZone({
  label,
  hint,
  accept,
  files,
  onAdd,
  onRemove,
  disabled,
  testId,
}: {
  label: string;
  hint: string;
  accept: string;
  files: File[];
  onAdd: (l: FileList | null) => void;
  onRemove: (i: number) => void;
  disabled: boolean;
  testId: string;
}) {
  const [over, setOver] = useState(false);
  return (
    <div>
      <label
        className={`flex cursor-pointer flex-col items-center justify-center rounded-lg border-2 border-dashed px-4 py-6 text-center ${
          over ? 'border-sky-500 bg-sky-50' : 'border-slate-300 bg-slate-50 hover:bg-slate-100'
        }`}
        onDragOver={(e) => {
          e.preventDefault();
          setOver(true);
        }}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => {
          e.preventDefault();
          setOver(false);
          if (!disabled) onAdd(e.dataTransfer.files);
        }}
      >
        <span className="font-medium text-slate-800">{label}</span>
        <span className="mt-1 text-xs text-slate-500">{hint}</span>
        <span className="mt-2 text-xs text-sky-700 underline">
          Dateien wählen oder hierher ziehen
        </span>
        <input
          type="file"
          multiple
          accept={accept}
          className="sr-only"
          disabled={disabled}
          data-testid={testId}
          onChange={(e) => {
            onAdd(e.target.files);
            e.target.value = '';
          }}
        />
      </label>
      {files.length > 0 && (
        <ul className="mt-2 space-y-1 text-sm">
          {files.map((f, i) => (
            <li key={`${f.name}-${i}`} className="flex items-center gap-2">
              <span className="flex-1 truncate">{f.name}</span>
              <span className="text-xs text-slate-500">{formatNum(f.size / 1024 / 1024)} MB</span>
              <button
                type="button"
                className="text-xs text-rose-700 underline"
                onClick={() => onRemove(i)}
                disabled={disabled}
              >
                entfernen
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function RoomPhotos({
  photos,
  src,
}: {
  photos: FloorPlanModel['photos'];
  src: (id: string) => string | undefined;
}) {
  if (photos.length === 0)
    return <p className="mt-2 text-sm text-slate-500">Keine Fotos zugeordnet.</p>;
  return (
    <ul className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-3">
      {photos.map((p) => {
        const url = src(p.id);
        return (
          <li key={p.id} className="text-xs text-slate-600">
            {url ? (
              <img src={url} alt={p.caption} className="aspect-[4/3] w-full rounded object-cover" />
            ) : (
              <div className="flex aspect-[4/3] items-center justify-center rounded bg-slate-100 text-center">
                Foto nicht geladen
              </div>
            )}
            <p className="mt-1">{p.caption}</p>
            <p className="truncate text-slate-400">{p.fileName}</p>
          </li>
        );
      })}
    </ul>
  );
}

function Panel({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="rounded-lg border border-slate-200 bg-white p-4">
      <h2 className="mb-2 font-semibold">{title}</h2>
      {children}
    </section>
  );
}

function Toggle({
  options,
  value,
  onChange,
}: {
  options: [string, string][];
  value: string;
  onChange: (v: string) => void;
}) {
  return (
    <div className="inline-flex overflow-hidden rounded-md border border-slate-300" role="group">
      {options.map(([v, l]) => (
        <button
          key={v}
          type="button"
          aria-pressed={value === v}
          onClick={() => onChange(v)}
          className={`px-3 py-1 text-sm ${value === v ? 'bg-slate-800 text-white' : 'bg-white text-slate-700 hover:bg-slate-50'}`}
        >
          {l}
        </button>
      ))}
    </div>
  );
}
