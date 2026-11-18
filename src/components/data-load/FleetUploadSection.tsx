'use client';

import { useCallback, useRef, useState } from 'react';
import SettingsSection from '@/components/settings/SettingsSection';
import StatusBadge from '@/components/ui/StatusBadge';
import { toast } from '@/components/ui/Toast';
import StepIndicator from './StepIndicator';
import UploadDropzone from './UploadDropzone';
import ImportResultPanel from './ImportResultPanel';
import FleetMappingPanel, { IGNORE, type PreviewData } from './FleetMappingPanel';
import { type ApiResponse, getErrorMessage } from './uploadShared';
import LoaderGuide, { LoaderTemplateAction } from './LoaderGuide';
import { LOADER_STEP_LABELS, loaderSpec } from './loaders';
import { fmtCount, fmtInt } from '@/lib/format/number';
import Button from '@/components/ui/Button';
import { fetchFleetSheet } from './fleetSheetPull';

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

type Step = 'idle' | 'previewing' | 'mapping' | 'committing' | 'done';

interface CommitData {
  created: number;
  updated: number;
  skipped: number;
  errors: string[];
  syncedVehicles: number;
  normalizedNames?: number;
  /** Plates whose CCE-corrected Last Servicing outranked the sheet. */
  keptManualServicing?: string[];
  /** Date cells that were not a real date; stored as the text written. */
  unparsedDateCount?: number;
  unparsedDates?: Array<{ row: number; field: string; value: string }>;
}

const SPEC = loaderSpec('fleet');

/** One-line footnote under the result badges: cascade count plus the side effects worth knowing about. */
function ResultNote({ result }: { result: CommitData }) {
  const names = result.normalizedNames ?? 0;
  const kept = result.keptManualServicing ?? [];
  const unparsed = result.unparsedDateCount ?? 0;
  const unparsedTitle = (result.unparsedDates ?? []).map((c) => `Row ${c.row} ${c.field}: ${c.value}`).join('\n');
  return (
    <p className="text-xs text-neutral-600">
      {fmtCount(result.syncedVehicles, 'vehicle')} synced to the fleet listing.
      {names > 0 && <> {fmtCount(names, 'CCE/salesman name')} standardized to roster spelling.</>}
      {kept.length > 0 && (
        <span title={kept.join(', ')}> {fmtCount(kept.length, 'manual servicing correction')} kept (sheet date not newer).</span>
      )}
      {unparsed > 0 && (
        <span title={unparsedTitle}> {fmtCount(unparsed, 'date cell')} not a recognisable date — kept as written, not converted.</span>
      )}
    </p>
  );
}

/** Resolve the active step into a 0-based index for the step indicator. */
function stepIndex(step: Step): number {
  if (step === 'idle' || step === 'previewing') return 0;
  if (step === 'mapping' || step === 'committing') return 1;
  return 2;
}

export default function FleetUploadSection() {
  const [step, setStep] = useState<Step>('idle');
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<PreviewData | null>(null);
  // mapping: Excel header -> target field key (or IGNORE sentinel).
  const [mapping, setMapping] = useState<Record<string, string>>({});
  const [result, setResult] = useState<CommitData | null>(null);

  const inputRef = useRef<HTMLInputElement>(null);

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
      if (!res.ok) {
        const err: ApiResponse<PreviewData> = await res.json().catch(() => ({ success: false }) as ApiResponse<PreviewData>);
        throw new Error(err.error ?? 'Could not read that file');
      }
      const payload: ApiResponse<PreviewData> = await res.json();
      if (!payload.success || !payload.data) {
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

  /* ---- step 1b: pull the same workbook from the Google Sheet ----------- */

  const pullFromSheet = useCallback(async () => {
    setStep('previewing');
    setFile(null);
    try {
      await runPreview(await fetchFleetSheet());
    } catch (error: unknown) {
      toast.error(getErrorMessage(error, 'Could not pull the Google Sheet'));
      setStep('idle');
    }
  }, [runPreview]);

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
      if (!res.ok) {
        const err: ApiResponse<CommitData> = await res.json().catch(() => ({ success: false }) as ApiResponse<CommitData>);
        throw new Error(err.error ?? 'Import failed');
      }
      const payload: ApiResponse<CommitData> = await res.json();
      if (!payload.success || !payload.data) {
        throw new Error(payload.error ?? 'Import failed');
      }
      const data = payload.data;
      setResult(data);
      setStep('done');
      toast.success(
        `Imported · ${fmtInt(data.created)} created · ${fmtInt(data.updated)} updated${
          data.skipped ? ` · ${fmtInt(data.skipped)} skipped` : ''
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
    if (inputRef.current) inputRef.current.value = '';
  }, []);

  const backToUpload = useCallback(() => {
    setStep('idle');
    setPreview(null);
    setMapping({});
    if (inputRef.current) inputRef.current.value = '';
  }, []);

  /* ---- render ----------------------------------------------------------- */

  return (
    <SettingsSection title={SPEC.name} description={SPEC.loads} actions={<LoaderTemplateAction spec={SPEC} />}>
      <LoaderGuide spec={SPEC} />
      <StepIndicator labels={LOADER_STEP_LABELS} activeIndex={stepIndex(step)} />

      {/* STEP 1 — Upload -------------------------------------------------- */}
      {(step === 'idle' || step === 'previewing') && (
        <UploadDropzone
          previewing={step === 'previewing'}
          fileName={file?.name}
          idleSubtitle="Accepts .xlsx or .xls · the first sheet is read."
          previewingSubtitle="Detecting columns and matching them to fleet fields."
          inputAriaLabel="Choose a fleet spreadsheet to upload"
          inputRef={inputRef}
          onFileChosen={onFileChosen}
          extraAction={
            <Button type="button" variant="secondary" size="sm" onClick={pullFromSheet}>
              Pull from Google Sheet
            </Button>
          }
        />
      )}

      {/* STEP 2 — Map & Preview ------------------------------------------ */}
      {(step === 'mapping' || step === 'committing') && preview && (
        <FleetMappingPanel
          fileName={file?.name}
          preview={preview}
          mapping={mapping}
          onHeaderTargetChange={setHeaderTarget}
          committing={step === 'committing'}
          onCommit={runCommit}
          onBack={backToUpload}
        />
      )}

      {/* STEP 3 — Result -------------------------------------------------- */}
      {step === 'done' && result && (
        <ImportResultPanel
          fileName={file?.name}
          errors={result.errors}
          onReset={resetAll}
          badges={
            <>
              <StatusBadge tone="success">{fmtInt(result.created)} created</StatusBadge>
              <StatusBadge tone="info">{fmtInt(result.updated)} updated</StatusBadge>
              <StatusBadge tone={result.skipped > 0 ? 'warning' : 'neutral'}>{fmtInt(result.skipped)} skipped</StatusBadge>
            </>
          }
          note={<ResultNote result={result} />}
        />
      )}
    </SettingsSection>
  );
}
