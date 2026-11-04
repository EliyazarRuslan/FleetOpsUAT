'use client';

import { useState } from 'react';
import Button from '@/components/ui/Button';
import { AreaField, ChoiceField } from '@/app/m/(app)/accidents/_components/Fields';
import SketchPad from '@/app/m/(app)/accidents/_components/SketchPad';
import { patchSection, type StepProps } from '@/app/m/(app)/accidents/_components/stepProps';
import { fileHref } from '@/app/(dashboard)/accidents/_lib/incidentApi';
import { useSketchUpload, type SketchMode } from '../_lib/useStatementFiles';
import type { WebDraft } from '../_lib/useWebDraft';

const MODES = [{ value: 'DRAWN', label: 'Draw it' }, { value: 'PHOTO', label: 'Photo of a paper sketch' }] as const;

interface WebStepSketchProps extends StepProps {
  caseId: string;
  reportId: string;
  draft: Pick<WebDraft, 'inLine'>;
  hasSketch: boolean;
  onSketchSaved: () => void;
}

function DrawPanel({ disabled, busy, hasSketch, onSave }: { disabled: boolean; busy: boolean; hasSketch: boolean; onSave: (blob: Blob) => void }) {
  const [drawn, setDrawn] = useState<Blob | null>(null);
  return (
    <div className="flex flex-col gap-3">
      <SketchPad onChange={setDrawn} disabled={disabled} />
      <Button variant="primary" className="w-fit" disabled={disabled || !drawn} loading={busy} onClick={() => drawn && onSave(drawn)}>
        {hasSketch ? 'Replace the saved sketch' : 'Save sketch'}
      </Button>
    </div>
  );
}

function PhotoPanel({ disabled, busy, onPick }: { disabled: boolean; busy: boolean; onPick: (file: File | undefined) => void }) {
  return (
    <label className="interactive flex min-h-11 w-fit cursor-pointer items-center rounded-md border border-[var(--color-warm-border)] bg-surface-raised px-4 text-sm font-semibold text-ink focus-within:ring-2 focus-within:ring-ink">
      {busy ? 'Saving…' : 'Choose a photo of the sketch'}
      <input type="file" accept="image/*" className="sr-only" disabled={disabled || busy} onChange={(ev) => onPick(ev.target.files?.[0])} />
    </label>
  );
}

/** Step 5 on the web — sketch (drawn on the grid pad or a photo) and the driver's account. */
export default function WebStepSketch(props: WebStepSketchProps) {
  const { form, set, errorAt, disabled, hasSketch, caseId, reportId } = props;
  const s = form.sketch ?? {};
  const mode: SketchMode = s.mode ?? 'DRAWN';
  const upload = useSketchUpload(caseId, reportId, props.draft, props.onSketchSaved);
  const put = (patch: Partial<NonNullable<typeof form.sketch>>) => patchSection(form, set, 'sketch', patch);
  return (
    <div className="flex flex-col gap-4">
      <ChoiceField label="Sketch plan" options={MODES} value={mode} onChange={(m) => put({ mode: m })} disabled={disabled} />
      {hasSketch && (
        // eslint-disable-next-line @next/next/no-img-element -- access-checked file route; next/image cannot proxy it
        <img
          src={`${fileHref.sketch(caseId, reportId)}?v=${upload.version}`}
          alt="Saved sketch plan"
          className="w-full max-w-xl rounded-lg border border-[var(--color-warm-border)] bg-surface-raised"
        />
      )}
      {!disabled && (mode === 'DRAWN'
        ? <DrawPanel disabled={disabled} busy={upload.busy} hasSketch={hasSketch} onSave={(b) => void upload.send(b, 'DRAWN')} />
        : <PhotoPanel disabled={disabled} busy={upload.busy} onPick={(f) => f && void upload.send(f, 'PHOTO')} />)}
      <p role="status" className="m-0 min-h-5 text-sm text-neutral-700">{upload.message || (hasSketch ? 'A sketch is saved.' : '')}</p>
      {errorAt('sketch.url') && <p role="alert" className="m-0 text-sm text-[var(--status-danger-fg)]">Save a sketch or a photo of one.</p>}
      <AreaField
        label="Describe circumstance of the accident"
        rows={6}
        value={s.circumstances}
        onChange={(circumstances) => put({ circumstances })}
        required
        maxLength={4000}
        hint="In the driver's words: what happened, in order"
        error={errorAt('sketch.circumstances')}
        disabled={disabled}
      />
    </div>
  );
}
