'use client';

import { useRef, useState } from 'react';
import { DOCUMENT_TYPE_LABELS, type DocumentInfo } from '@/lib/extraction/schema';
import { ACCEPT_ATTR, MAX_UPLOAD_BYTES, formatBytes } from '@/lib/extraction/limits';

export type UploadStatus = 'queued' | 'uploading' | 'done' | 'error';

export interface DataroomFile {
  localId: string;
  name: string;
  size: number;
  mimeType: string | null;
  status: UploadStatus;
  error?: string;
  fileId?: string;
}

const STATUS_STYLE: Record<UploadStatus, [string, string]> = {
  queued: ['Wartet', 'bg-slate-100 text-slate-700'],
  uploading: ['Lädt hoch …', 'bg-sky-100 text-sky-800'],
  done: ['Hochgeladen', 'bg-emerald-100 text-emerald-800'],
  error: ['Fehler', 'bg-red-100 text-red-800'],
};

export function UploadZone({
  files,
  documents,
  disabled,
  onAdd,
  onRemove,
  onRetry,
}: {
  files: DataroomFile[];
  documents: DocumentInfo[];
  disabled: boolean;
  onAdd: (files: File[]) => void;
  onRemove: (localId: string) => void;
  onRetry: (localId: string) => void;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);
  const docByName = new Map(documents.map((d) => [d.fileName, d]));

  return (
    <div className="space-y-3">
      <div
        onDragOver={(e) => {
          e.preventDefault();
          if (!disabled) setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragging(false);
          if (!disabled) onAdd([...e.dataTransfer.files]);
        }}
        className={`flex flex-col items-center justify-center gap-2 rounded-lg border-2 border-dashed p-8 text-center transition-colors ${
          dragging ? 'border-sky-500 bg-sky-50' : 'border-slate-300 bg-white'
        }`}
      >
        <p className="font-medium text-slate-800">Dokumente hierher ziehen</p>
        <p className="text-sm text-slate-500">
          Exposé, Teilungserklärung, WEG-Protokolle, Wirtschaftsplan, Hausgeldabrechnung,
          Energieausweis, Mietvertrag, Grundbuchauszug, Grundrisse, Fotos · PDF, JPG, PNG, WebP ·
          max. 4,5 MB je Datei
        </p>
        <button
          type="button"
          disabled={disabled}
          onClick={() => inputRef.current?.click()}
          className="mt-1 rounded-md border border-slate-300 bg-white px-3 py-1.5 text-sm font-medium text-slate-800 shadow-sm hover:bg-slate-100 focus-visible:outline-2 focus-visible:outline-sky-600 disabled:opacity-50"
        >
          Dateien auswählen
        </button>
        <input
          ref={inputRef}
          type="file"
          multiple
          accept={ACCEPT_ATTR}
          className="sr-only"
          data-testid="dataroom-file-input"
          aria-label="Dateien auswählen"
          onChange={(e) => {
            onAdd([...(e.target.files ?? [])]);
            e.target.value = '';
          }}
        />
      </div>

      {files.length > 0 ? (
        <ul className="divide-y divide-slate-200 rounded-lg border border-slate-200 bg-white text-sm">
          {files.map((f) => {
            const [label, cls] = STATUS_STYLE[f.status];
            const doc = docByName.get(f.name);
            return (
              <li key={f.localId} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2">
                <span className="min-w-0 flex-1 truncate font-medium" title={f.name}>
                  {f.name}
                </span>
                {doc ? (
                  <span
                    className="rounded bg-indigo-50 px-2 py-0.5 text-xs text-indigo-800"
                    title={doc.summary}
                  >
                    {DOCUMENT_TYPE_LABELS[doc.detectedType]}
                  </span>
                ) : null}
                <span className="text-xs text-slate-500 tabular-nums">{formatBytes(f.size)}</span>
                <span className={`rounded px-2 py-0.5 text-xs font-medium ${cls}`}>{label}</span>
                {f.status === 'error' && f.mimeType && f.size <= MAX_UPLOAD_BYTES ? (
                  <button
                    type="button"
                    onClick={() => onRetry(f.localId)}
                    className="text-xs text-sky-700 underline"
                  >
                    Erneut versuchen
                  </button>
                ) : null}
                <button
                  type="button"
                  disabled={disabled || f.status === 'uploading'}
                  onClick={() => onRemove(f.localId)}
                  aria-label={`${f.name} entfernen`}
                  className="text-xs text-slate-500 hover:text-red-700 disabled:opacity-40"
                >
                  Entfernen
                </button>
                {f.error ? <p className="w-full text-xs text-red-700">{f.error}</p> : null}
                {doc?.summary ? (
                  <p className="w-full text-xs text-slate-500">{doc.summary}</p>
                ) : null}
              </li>
            );
          })}
        </ul>
      ) : null}
    </div>
  );
}
