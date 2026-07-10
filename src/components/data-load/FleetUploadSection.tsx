'use client';

import { useCallback, useMemo, useRef, useState } from 'react';
import SettingsSection from '@/components/settings/SettingsSection';
import Button from '@/components/ui/Button';
import StatusBadge from '@/components/ui/StatusBadge';
import { toast } from '@/components/ui/Toast';
import { cn } from '@/lib/utils';

/* ----------------------------------------------------------------------------
 * FleetUploadSection — guided 3-step dynamic Excel upload for the Fleet table.
 *
 * Flow (state machine):
 *   idle       → pick / drop a .xlsx file
 *   previewing → POST /api/fleet/upload/preview (loading)
 *   mapping    → review the suggested header → field mapping + preview rows
 *   committing → POST /api/fleet/upload/commit (loading)
 *   done       → result panel (created / updated / skipped / errors)
 *
 * The selected File is held in state so the commit step can re-send the exact
 * same workbook alongside the (possibly edited) mapping. No server code is
 * imported — every interaction is a plain `fetch` against the API contract.
 * -------------------------------------------------------------------------- */

const IGNORE = '__ignore__';
const REQUIRED_KEY = 'vehicle_no';

const PREVIEW_ROW_LIMIT = 10;

type Step = 'idle' | 'previewing' | 'mapping' | 'committing' | 'done';

interface TargetField {
  key: string;
  label: string;
  required: boolean;
  type: string;
}

interface PreviewData {
  headers: string[];
  suggestedMapping: Record<string, string | null>;
  targetFields: TargetField[];
  sampleRows: Record<string, unknown>[];
  totalRows: number;
  newCount: number;
  updateCount: number;
}

interface CommitData {
  created: number;
  updated: number;
  skipped: number;
  errors: string[];
  syncedVehicles: number;
}

interface ApiResponse<T> {
  success: boolean;
  data?: T;
  error?: string;
}

const ACCEPT = '.xlsx,.xls';

const STEP_META: ReadonlyArray<{ id: Exclude<Step, 'previewing' | 'committing'>; label: string }> = [
  { id: 'idle', label: 'Upload' },
  { id: 'mapping', label: 'Map & Preview' },
  { id: 'done', label: 'Result' },
];

/** Resolve the active step into a 0-based index for the step indicator. */
function stepIndex(step: Step): number {
  if (step === 'idle' || step === 'previewing') return 0;
  if (step === 'mapping' || step === 'committing') return 1;
  return 2;
}

function getErrorMessage(error: unknown, fallback: string): string {
  return error instanceof Error ? error.message : fallback;
}

/** Render an unknown cell value as a readable string for the preview table. */
function formatCell(value: unknown): string {
  if (value == null) return '';
  if (typeof value === 'object') return JSON.stringify(value);
  return String(value);
}

export default function FleetUploadSection() {
  const [step, setStep] = useState<Step>('idle');
  const [file, setFile] = useState<File | null>(null);
  const [dragging, setDragging] = useState(false);
  const [preview, setPreview] = useState<PreviewData | null>(null);
  // mapping: Excel header -> target field key (or IGNORE sentinel).
  const [mapping, setMapping] = useState<Record<string, string>>({});
  const [result, setResult] = useState<CommitData | null>(null);
  const [errorsOpen, setErrorsOpen] = useState(false);

  const inputRef = useRef<HTMLInputElement>(null);

  /* ---- derived state ---------------------------------------------------- */

  // The header (if any) currently mapped to the required vehicle_no field.
  const vehicleNoMapped = useMemo(
    () => Object.values(mapping).some((target) => target === REQUIRED_KEY),
    [mapping],
  );

  // Target fields keyed for quick label/required lookups in the preview head.
  const fieldByKey = useMemo(() => {
    const map = new Map<string, TargetField>();
    for (const f of preview?.targetFields ?? []) map.set(f.key, f);
    return map;
  }, [preview]);

  // Headers that resolve to a real (non-ignored) target, preserving order.
  const mappedHeaders = useMemo(
    () => (preview?.headers ?? []).filter((h) => mapping[h] && mapping[h] !== IGNORE),
    [preview, mapping],
  );

  const downloadTemplate = useCallback(() => {
    // API route serves the .xlsx as a file download — open in a new context so
    // the current page state (mid-flow mapping/preview) is never discarded.
    window.open('/api/fleet/upload/template', '_blank', 'noopener,noreferrer');
  }, []);

  /* ---- step 1: pick + preview ------------------------------------------ */

  const runPreview = useCallback(async (picked: File) => {
    setStep('previewing');
    setFile(picked);
    setPreview(null);
    setResult(null);
    try {
      const form = new FormData();
      form.append('file', picked);
      const res = await fetch('/api/fleet/upload/preview', { method: 'POST', body: form });
      const payload: ApiResponse<PreviewData> = await res.json();
      if (!res.ok || !payload.success || !payload.data) {
        throw new Error(payload.error ?? 'Could not read that file');
      }
      const data = payload.data;
      // Seed the editable mapping from the server's suggestion. Headers with no
      // suggestion fall back to the explicit "ignore" sentinel so every select
      // is controlled from the start.
      const seeded: Record<string, string> = {};
      for (const header of data.headers) {
        seeded[header] = data.suggestedMapping[header] ?? IGNORE;
      }
      setPreview(data);
      setMapping(seeded);
      setStep('mapping');
    } catch (error: unknown) {
      const msg = getErrorMessage(error, 'Preview failed');
      toast.error(msg);
      // Stay actionable: drop back to the upload step so the user can retry.
      setStep('idle');
      setFile(null);
    }
  }, []);

  const onFileChosen = useCallback(
    (files: FileList | null) => {
      const picked = files?.[0];
      if (!picked) return;
      void runPreview(picked);
    },
    [runPreview],
  );

  const onDrop = useCallback(
    (e: React.DragEvent<HTMLDivElement>) => {
      e.preventDefault();
      setDragging(false);
      onFileChosen(e.dataTransfer.files);
    },
    [onFileChosen],
  );

  /* ---- step 2: edit mapping -------------------------------------------- */

  const setHeaderTarget = useCallback((header: string, target: string) => {
    setMapping((prev) => ({ ...prev, [header]: target }));
  }, []);

  /* ---- step 3: commit --------------------------------------------------- */

  const runCommit = useCallback(async () => {
    if (!file || !preview) return;
    setStep('committing');
    try {
      // Only forward real mappings; the ignore sentinel is stripped so the
      // server receives a clean Record<header, targetKey>.
      const cleanMapping: Record<string, string> = {};
      for (const [header, target] of Object.entries(mapping)) {
        if (target && target !== IGNORE) cleanMapping[header] = target;
      }
      const form = new FormData();
      form.append('file', file);
      form.append('mapping', JSON.stringify(cleanMapping));
      const res = await fetch('/api/fleet/upload/commit', { method: 'POST', body: form });
      const payload: ApiResponse<CommitData> = await res.json();
      if (!res.ok || !payload.success || !payload.data) {
        throw new Error(payload.error ?? 'Import failed');
      }
      const data = payload.data;
      setResult(data);
      setErrorsOpen(false);
      setStep('done');
      toast.success(
        `Imported · ${data.created} created · ${data.updated} updated${
          data.skipped ? ` · ${data.skipped} skipped` : ''
        }`,
      );
    } catch (error: unknown) {
      const msg = getErrorMessage(error, 'Import failed');
      toast.error(msg);
      // Keep the mapping intact so the user can adjust and retry.
      setStep('mapping');
    }
  }, [file, preview, mapping]);

  /* ---- resets ----------------------------------------------------------- */

  const resetAll = useCallback(() => {
    setStep('idle');
    setFile(null);
    setPreview(null);
    setMapping({});
    setResult(null);
    setErrorsOpen(false);
    if (inputRef.current) inputRef.current.value = '';
  }, []);

  const backToUpload = useCallback(() => {
    setStep('idle');
    setPreview(null);
    setMapping({});
    if (inputRef.current) inputRef.current.value = '';
  }, []);

  /* ---- render ----------------------------------------------------------- */

  const activeIndex = stepIndex(step);
  const busy = step === 'previewing' || step === 'committing';

  return (
    <SettingsSection
      eyebrow="Integrations"
      title="Fleet Excel Upload"
      description="Upload a vehicle spreadsheet, map its columns to fleet fields, then import. New vehicles are created and existing ones updated by vehicle number."
      actions={
        <Button
          type="button"
          variant="command"
          size="sm"
          onClick={downloadTemplate}
          icon={
            <svg className="size-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5} aria-hidden>
              <path strokeLinecap="round" strokeLinejoin="round" d="M3 16.5v2.25A2.25 2.25 0 005.25 21h13.5A2.25 2.25 0 0021 18.75V16.5M16.5 12L12 16.5m0 0L7.5 12m4.5 4.5V3" />
            </svg>
          }
        >
          Download template
        </Button>
      }
    >
      {/* Step indicator -------------------------------------------------- */}
      <ol className="flex items-center gap-2" aria-label="Upload progress">
        {STEP_META.map((meta, i) => {
          const state = i < activeIndex ? 'done' : i === activeIndex ? 'current' : 'upcoming';
          return (
            <li key={meta.id} className="flex items-center gap-2 min-w-0">
              <span
                className={cn(
                  'flex size-6 shrink-0 items-center justify-center rounded-full text-[11px] font-semibold transition-colors',
                  state === 'done' && 'bg-emerald-100 text-emerald-700',
                  state === 'current' && 'bg-[var(--color-primary)] text-charcoal',
                  state === 'upcoming' && 'bg-neutral-100 text-neutral-400',
                )}
                aria-current={state === 'current' ? 'step' : undefined}
              >
                {state === 'done' ? (
                  <svg className="size-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5} aria-hidden>
                    <path strokeLinecap="round" strokeLinejoin="round" d="M4.5 12.75l6 6 9-13.5" />
                  </svg>
                ) : (
                  i + 1
                )}
              </span>
              <span
                className={cn(
                  'text-xs font-medium truncate',
                  state === 'current' ? 'text-charcoal' : 'text-neutral-400',
                )}
              >
                {meta.label}
              </span>
              {i < STEP_META.length - 1 && <span aria-hidden className="hidden sm:block h-px w-8 bg-neutral-200" />}
            </li>
          );
        })}
      </ol>

      {/* STEP 1 — Upload -------------------------------------------------- */}
      {(step === 'idle' || step === 'previewing') && (
        <div
          onDragOver={(e) => {
            e.preventDefault();
            if (!busy) setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={busy ? undefined : onDrop}
          className={cn(
            'card flex flex-col items-center justify-center gap-3 px-6 py-12 text-center transition-colors border-2 border-dashed',
            dragging ? 'border-[var(--color-primary)] bg-[#FDF3E1]' : 'border-neutral-300 bg-neutral-50',
          )}
        >
          <div className="flex size-12 items-center justify-center rounded-xl bg-neutral-100">
            {step === 'previewing' ? (
              <svg className="size-6 animate-spin text-[var(--color-primary-dark)]" viewBox="0 0 24 24" fill="none" aria-hidden>
                <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="3" />
                <path className="opacity-90" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" />
              </svg>
            ) : (
              <svg className="size-6 text-charcoal" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5} aria-hidden>
                <path strokeLinecap="round" strokeLinejoin="round" d="M3 16.5v2.25A2.25 2.25 0 005.25 21h13.5A2.25 2.25 0 0021 18.75V16.5M7.5 8.25L12 3.75m0 0l4.5 4.5M12 3.75v12.75" />
              </svg>
            )}
          </div>
          {step === 'previewing' ? (
            <div>
              <p className="text-sm font-semibold text-charcoal">Reading {file?.name ?? 'workbook'}…</p>
              <p className="text-xs text-neutral-500 mt-0.5">Detecting columns and matching them to fleet fields.</p>
            </div>
          ) : (
            <>
              <div>
                <p className="text-sm font-semibold text-charcoal">Drag &amp; drop your spreadsheet here</p>
                <p className="text-xs text-neutral-500 mt-0.5">Accepts .xlsx or .xls · the first sheet is read.</p>
              </div>
              <Button type="button" variant="primary" size="sm" onClick={() => inputRef.current?.click()}>
                Choose file
              </Button>
            </>
          )}
          <input
            ref={inputRef}
            type="file"
            accept={ACCEPT}
            onChange={(e) => onFileChosen(e.target.files)}
            className="sr-only"
            aria-label="Choose a fleet spreadsheet to upload"
            disabled={busy}
          />
        </div>
      )}

      {/* STEP 2 — Map & Preview ------------------------------------------ */}
      {(step === 'mapping' || step === 'committing') && preview && (
        <div className="space-y-4">
          {/* Summary line */}
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 rounded-lg border border-[var(--color-warm-border)] bg-[#FDFBF8] px-4 py-3 text-sm">
            <span className="font-semibold text-charcoal">{file?.name}</span>
            <span className="text-neutral-400" aria-hidden>·</span>
            <span className="text-neutral-600">{preview.totalRows.toLocaleString()} rows</span>
            <span className="text-neutral-400" aria-hidden>·</span>
            <span className="text-emerald-700">{preview.newCount.toLocaleString()} new</span>
            <span className="text-neutral-400" aria-hidden>·</span>
            <span className="text-sky-700">{preview.updateCount.toLocaleString()} will update</span>
          </div>

          {/* Required-field guard */}
          {!vehicleNoMapped && (
            <div className="flex items-start gap-3 rounded-lg border border-amber-200 bg-amber-50/60 px-4 py-3" role="alert">
              <svg className="size-5 shrink-0 text-amber-600" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8} aria-hidden>
                <path strokeLinecap="round" strokeLinejoin="round" d="M12 9v3.75m-9.303 3.376c-.866 1.5.217 3.374 1.948 3.374h14.71c1.73 0 2.813-1.874 1.948-3.374L13.949 3.378c-.866-1.5-3.032-1.5-3.898 0L2.697 16.126ZM12 15.75h.007v.008H12v-.008Z" />
              </svg>
              <p className="text-xs text-amber-800">
                Map one column to <span className="font-semibold">Vehicle No</span> before importing — it&rsquo;s the key
                used to match existing vehicles.
              </p>
            </div>
          )}

          {/* Mapping table — the centerpiece */}
          <div className="card overflow-hidden p-0">
            <div className="border-b border-neutral-100 bg-neutral-50/60 px-4 py-2.5">
              <p className="text-xs font-semibold uppercase tracking-[0.06em] text-neutral-500">Column mapping</p>
            </div>
            <div className="divide-y divide-neutral-100">
              {preview.headers.map((header) => {
                const target = mapping[header] ?? IGNORE;
                const selectId = `map-${header}`;
                const isRequiredMatch = target === REQUIRED_KEY;
                return (
                  <div key={header} className="flex flex-col gap-2 px-4 py-3 sm:flex-row sm:items-center sm:gap-4">
                    <div className="flex min-w-0 flex-1 items-center gap-2">
                      <label htmlFor={selectId} className="truncate text-sm font-medium text-charcoal">
                        {header}
                      </label>
                    </div>
                    <svg className="hidden size-4 shrink-0 text-neutral-300 sm:block" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5} aria-hidden>
                      <path strokeLinecap="round" strokeLinejoin="round" d="M13.5 4.5L21 12m0 0l-7.5 7.5M21 12H3" />
                    </svg>
                    <div className="flex flex-1 items-center gap-2">
                      <select
                        id={selectId}
                        value={target}
                        onChange={(e) => setHeaderTarget(header, e.target.value)}
                        disabled={step === 'committing'}
                        className={cn(
                          'h-9 w-full rounded-lg border bg-white px-3 text-sm text-charcoal',
                          'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-primary)] focus-visible:ring-offset-1',
                          'disabled:opacity-50',
                          isRequiredMatch ? 'border-[var(--color-primary)]' : 'border-neutral-200',
                        )}
                      >
                        <option value={IGNORE}>— Ignore —</option>
                        {preview.targetFields.map((f) => (
                          <option key={f.key} value={f.key}>
                            {f.label}
                            {f.required ? ' (required)' : ''}
                          </option>
                        ))}
                      </select>
                      {isRequiredMatch && <StatusBadge tone="info" size="sm">Key</StatusBadge>}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Preview of sample rows under the chosen mapping */}
          {mappedHeaders.length > 0 && (
            <div className="card overflow-hidden p-0">
              <div className="border-b border-neutral-100 bg-neutral-50/60 px-4 py-2.5">
                <p className="text-xs font-semibold uppercase tracking-[0.06em] text-neutral-500">
                  Preview · first {Math.min(preview.sampleRows.length, PREVIEW_ROW_LIMIT)} rows
                </p>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b border-neutral-100 text-left">
                      {mappedHeaders.map((header) => {
                        const field = fieldByKey.get(mapping[header]);
                        return (
                          <th key={header} className="whitespace-nowrap px-4 py-2 text-xs font-semibold text-charcoal">
                            {field?.label ?? mapping[header]}
                            {field?.required && <span className="ml-1 text-amber-600">*</span>}
                            <span className="ml-1.5 font-normal text-neutral-400">({header})</span>
                          </th>
                        );
                      })}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-neutral-50">
                    {/* Content-derived key — sample rows are an immutable snapshot with no id column. */}
                    {preview.sampleRows.slice(0, PREVIEW_ROW_LIMIT).map((row) => (
                      <tr key={JSON.stringify(row)} className="hover:bg-neutral-50/50">
                        {mappedHeaders.map((header) => (
                          <td key={header} className="whitespace-nowrap px-4 py-2 text-neutral-600">
                            {formatCell(row[header]) || <span className="text-neutral-300">—</span>}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* Actions */}
          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              variant="primary"
              onClick={runCommit}
              loading={step === 'committing'}
              disabled={!vehicleNoMapped || step === 'committing'}
            >
              {step === 'committing' ? 'Importing…' : `Import ${preview.totalRows.toLocaleString()} rows`}
            </Button>
            <Button type="button" variant="command" onClick={backToUpload} disabled={step === 'committing'}>
              Back
            </Button>
          </div>
        </div>
      )}

      {/* STEP 3 — Result -------------------------------------------------- */}
      {step === 'done' && result && (
        <div className="space-y-4">
          <div className="card flex flex-col gap-4 p-5">
            <div className="flex items-center gap-3">
              <div className="flex size-10 items-center justify-center rounded-lg bg-emerald-100 shrink-0">
                <svg className="size-5 text-emerald-700" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8} aria-hidden>
                  <path strokeLinecap="round" strokeLinejoin="round" d="M9 12.75L11.25 15 15 9.75M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
                </svg>
              </div>
              <div>
                <p className="text-sm font-semibold text-charcoal">Import complete</p>
                <p className="text-xs text-neutral-500 mt-0.5">{file?.name}</p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <StatusBadge tone="success">{result.created} created</StatusBadge>
              <StatusBadge tone="info">{result.updated} updated</StatusBadge>
              <StatusBadge tone={result.skipped > 0 ? 'warning' : 'neutral'}>{result.skipped} skipped</StatusBadge>
              {result.errors.length > 0 && (
                <StatusBadge tone="danger">{result.errors.length} error{result.errors.length > 1 ? 's' : ''}</StatusBadge>
              )}
            </div>

            <p className="text-xs text-neutral-600">
              {result.syncedVehicles.toLocaleString()} vehicle{result.syncedVehicles === 1 ? '' : 's'} synced to the fleet
              listing.
            </p>

            {result.errors.length > 0 && (
              <div className="rounded-lg border border-red-200 bg-red-50/50">
                <button
                  type="button"
                  onClick={() => setErrorsOpen((o) => !o)}
                  aria-expanded={errorsOpen}
                  className="flex w-full items-center justify-between px-4 py-2.5 text-left text-xs font-semibold text-red-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-400 rounded-lg"
                >
                  <span>{result.errors.length} row{result.errors.length > 1 ? 's' : ''} could not be imported</span>
                  <svg
                    className={cn('size-4 transition-transform', errorsOpen && 'rotate-180')}
                    fill="none"
                    viewBox="0 0 24 24"
                    stroke="currentColor"
                    strokeWidth={2}
                    aria-hidden
                  >
                    <path strokeLinecap="round" strokeLinejoin="round" d="M19.5 8.25l-7.5 7.5-7.5-7.5" />
                  </svg>
                </button>
                {errorsOpen && (
                  <ul className="max-h-48 space-y-1 overflow-y-auto border-t border-red-200 px-4 py-2.5">
                    {result.errors.map((err) => (
                      <li key={err} className="text-xs text-red-700">
                        {err}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}
          </div>

          <Button type="button" variant="command" onClick={resetAll}>
            Upload another
          </Button>
        </div>
      )}
    </SettingsSection>
  );
}
