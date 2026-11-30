'use client';

import { useCallback, useRef, useState } from 'react';
import SettingsSection from '@/components/settings/SettingsSection';
import StatusBadge from '@/components/ui/StatusBadge';
import { toast } from '@/components/ui/Toast';
import StepIndicator from './StepIndicator';
import UploadDropzone from './UploadDropzone';
import ImportResultPanel from './ImportResultPanel';
import FixedReviewPanel, { type PreviewData } from './FixedReviewPanel';
import LoaderGuide, { LoaderTemplateAction } from './LoaderGuide';
import { LOADER_STEP_LABELS, type LoaderSpec } from './loaders';
import { fmtInt } from '@/lib/format/number';
import { type ApiResponse, getErrorMessage } from './uploadShared';
import { fetchSheet } from './fleetSheetPull';
import Button from '@/components/ui/Button';

/* ----------------------------------------------------------------------------
 * FixedUploadSection — 3-step upload for fixed-format ops workbooks
 * (Replacement Pool / Vehicle Availability). Unlike FleetUploadSection there
 * is no column-mapping step: the sheet layout is a fixed contract, so the flow
 * is upload → review parsed counts → import.
 *
 *   idle       → pick / drop a .xlsx file
 *   previewing → POST {endpointBase}/preview (loading)
 *   review     → per-sheet counts + sample rows
 *   committing → POST {endpointBase}/commit (loading)
 *   done       → result panel
 * -------------------------------------------------------------------------- */

type Step = 'idle' | 'previewing' | 'review' | 'committing' | 'done';

interface CommitCount {
  label: string;
  value: number;
  tone: 'success' | 'info' | 'warning' | 'danger' | 'neutral';
}

interface CommitData {
  results: CommitCount[];
  errors: string[];
}

interface Props {
  /** Name, what it loads, steps, template and sheet names (see loaders.ts). */
  spec: LoaderSpec;
  /** e.g. "/api/replacements/upload" — /preview and /commit are appended. */
  endpointBase: string;
  /** Short line shown in the review step describing the import semantics. */
  commitNote: string;
}

function stepIndex(step: Step): number {
  if (step === 'idle' || step === 'previewing') return 0;
  if (step === 'review' || step === 'committing') return 1;
  return 2;
}

export default function FixedUploadSection({ spec, endpointBase, commitNote }: Props) {
  const [step, setStep] = useState<Step>('idle');
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<PreviewData | null>(null);
  const [result, setResult] = useState<CommitData | null>(null);

  const inputRef = useRef<HTMLInputElement>(null);

  const runPreview = useCallback(async (picked: File) => {
    setStep('previewing');
    setFile(picked);
    setPreview(null);
    setResult(null);
    try {
      const form = new FormData();
      form.append('file', picked);
      const res = await fetch(`${endpointBase}/preview`, { method: 'POST', body: form });
      if (!res.ok) {
        const err: ApiResponse<PreviewData> = await res.json().catch(() => ({ success: false }) as ApiResponse<PreviewData>);
        throw new Error(err.error ?? 'Could not read that file');
      }
      const payload: ApiResponse<PreviewData> = await res.json();
      if (!payload.success || !payload.data) {
        throw new Error(payload.error ?? 'Could not read that file');
      }
      setPreview(payload.data);
      setStep('review');
    } catch (error: unknown) {
      toast.error(getErrorMessage(error, 'Preview failed'));
      setStep('idle');
      setFile(null);
    }
  }, [endpointBase]);

  const onFileChosen = useCallback(
    (files: FileList | null) => {
      const picked = files?.[0];
      if (!picked) return;
      void runPreview(picked);
    },
    [runPreview],
  );

  /* step 1b: pull the same workbook from this loader's Google Sheet */
  const pullFromSheet = useCallback(async () => {
    setStep('previewing');
    setFile(null);
    try {
      await runPreview(await fetchSheet(`${endpointBase}/google-sheet`, spec.name));
    } catch (error: unknown) {
      toast.error(getErrorMessage(error, 'Could not pull the Google Sheet'));
      setStep('idle');
    }
  }, [endpointBase, runPreview, spec.name]);

  const runCommit = useCallback(async () => {
    if (!file) return;
    setStep('committing');
    try {
      const form = new FormData();
      form.append('file', file);
      const res = await fetch(`${endpointBase}/commit`, { method: 'POST', body: form });
      if (!res.ok) {
        const err: ApiResponse<CommitData> = await res.json().catch(() => ({ success: false }) as ApiResponse<CommitData>);
        throw new Error(err.error ?? 'Import failed');
      }
      const payload: ApiResponse<CommitData> = await res.json();
      if (!payload.success || !payload.data) {
        throw new Error(payload.error ?? 'Import failed');
      }
      setResult(payload.data);
      setStep('done');
      toast.success(
        `Imported · ${payload.data.results.map((r) => `${fmtInt(r.value)} ${r.label}`).join(' · ')}`,
      );
    } catch (error: unknown) {
      toast.error(getErrorMessage(error, 'Import failed'));
      setStep('review');
    }
  }, [file, endpointBase]);

  const resetAll = useCallback(() => {
    setStep('idle');
    setFile(null);
    setPreview(null);
    setResult(null);
    if (inputRef.current) inputRef.current.value = '';
  }, []);

  return (
    <SettingsSection title={spec.name} description={spec.loads} actions={<LoaderTemplateAction spec={spec} />}>
      <LoaderGuide spec={spec} />
      <StepIndicator labels={LOADER_STEP_LABELS} activeIndex={stepIndex(step)} />

      {/* STEP 1 — Upload */}
      {(step === 'idle' || step === 'previewing') && (
        <UploadDropzone
          previewing={step === 'previewing'}
          fileName={file?.name}
          idleSubtitle="Accepts .xlsx or .xls · sheet layout must match the ops workbook."
          previewingSubtitle="Parsing the fixed sheet layout."
          inputAriaLabel={`Choose a spreadsheet for the ${spec.name.toLowerCase()} load`}
          inputRef={inputRef}
          onFileChosen={onFileChosen}
          extraAction={
            <Button type="button" variant="secondary" size="sm" onClick={pullFromSheet}>
              Pull from Google Sheet
            </Button>
          }
        />
      )}

      {/* STEP 2 — Review */}
      {(step === 'review' || step === 'committing') && preview && (
        <FixedReviewPanel
          fileName={file?.name}
          preview={preview}
          commitNote={commitNote}
          committing={step === 'committing'}
          onCommit={runCommit}
          onBack={resetAll}
        />
      )}

      {/* STEP 3 — Result */}
      {step === 'done' && result && (
        <ImportResultPanel
          fileName={file?.name}
          errors={result.errors}
          onReset={resetAll}
          badges={result.results.map((r) => (
            <StatusBadge key={r.label} tone={r.tone}>{fmtInt(r.value)} {r.label}</StatusBadge>
          ))}
        />
      )}
    </SettingsSection>
  );
}
