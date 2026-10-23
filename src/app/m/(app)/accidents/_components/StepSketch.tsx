'use client';

import { useState } from 'react';
import { normalizeConditionPhoto } from '@/lib/mobile/image';
import { uploadSketch } from '@/lib/accidents/mobile/sync';
import { sketchPath } from '@/lib/accidents/mobile/files';
import AuthedImage from './AuthedImage';
import { AreaField, ChoiceField } from './Fields';
import SketchPad from './SketchPad';
import { patchSection, type StepProps } from './stepProps';

const MODES = [{ value: 'DRAWN', label: 'Draw it' }, { value: 'PHOTO', label: 'Photo of a paper sketch' }] as const;
type Mode = (typeof MODES)[number]['value'];

interface StepSketchProps extends StepProps {
  statementRef: string;
  /** A sketch is already on the server (or queued from this phone). */
  hasSketch: boolean;
  serverSketch: boolean;
  createQueued: boolean;
  onSketchSaved: (how: 'sent' | 'queued') => void;
}

function useSketchUpload(props: Pick<StepSketchProps, 'statementRef' | 'createQueued' | 'onSketchSaved'>) {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  async function send(blob: Blob, mode: Mode) {
    setBusy(true);
    setMessage('');
    try {
      const how = await uploadSketch(props.statementRef, blob, mode, { createQueued: props.createQueued });
      props.onSketchSaved(how);
      setMessage(how === 'sent' ? 'Sketch saved.' : 'Sketch saved on this phone — it sends when you are back online.');
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Could not save the sketch.');
    } finally {
      setBusy(false);
    }
  }
  return { busy, message, send };
}

function DrawPanel({ disabled, busy, hasSketch, onSave }: { disabled: boolean; busy: boolean; hasSketch: boolean; onSave: (blob: Blob) => void }) {
  const [drawn, setDrawn] = useState<Blob | null>(null);
  return (
    <>
      <SketchPad onChange={setDrawn} disabled={disabled} />
      <button
        type="button"
        disabled={disabled || !drawn || busy}
        onClick={() => drawn && onSave(drawn)}
        className="interactive min-h-11 rounded-lg bg-charcoal px-4 text-mobile-body font-semibold text-white disabled:opacity-50"
      >
        {busy ? 'Saving…' : hasSketch ? 'Replace the saved sketch' : 'Save sketch'}
      </button>
    </>
  );
}

function PhotoPanel({ disabled, busy, onPick }: { disabled: boolean; busy: boolean; onPick: (file: File | undefined) => void }) {
  return (
    <label className="interactive flex min-h-11 cursor-pointer items-center justify-center rounded-lg bg-charcoal px-4 text-mobile-body font-semibold text-white">
      {busy ? 'Saving…' : 'Take or choose a photo'}
      <input type="file" accept="image/*" capture="environment" className="sr-only" disabled={disabled || busy} onChange={(e) => onPick(e.target.files?.[0])} />
    </label>
  );
}

/** Step 5 — sketch plan (grid drawing or a photo of a paper sketch) and the story. */
export default function StepSketch(props: StepSketchProps) {
  const { form, set, errorAt, disabled, hasSketch, serverSketch, statementRef } = props;
  const s = form.sketch ?? {};
  const mode: Mode = s.mode ?? 'DRAWN';
  const upload = useSketchUpload(props);
  const put = (patch: Partial<NonNullable<typeof form.sketch>>) => patchSection(form, set, 'sketch', patch);
  const pickPhoto = async (file: File | undefined) => {
    if (file) await upload.send(await normalizeConditionPhoto(file), 'PHOTO');
  };
  return (
    <div className="flex flex-col gap-4">
      <ChoiceField label="Sketch plan" options={MODES} value={mode} onChange={(m) => put({ mode: m })} disabled={disabled} />
      {serverSketch && <AuthedImage path={sketchPath(statementRef)} alt="Saved sketch plan" className="w-full rounded-lg border border-[var(--color-warm-border)]" />}
      {mode === 'DRAWN'
        ? <DrawPanel disabled={disabled} busy={upload.busy} hasSketch={hasSketch} onSave={(b) => void upload.send(b, 'DRAWN')} />
        : <PhotoPanel disabled={disabled} busy={upload.busy} onPick={(f) => void pickPhoto(f)} />}
      <p role="status" className="m-0 min-h-5 text-mobile-support text-neutral-700">{upload.message || (hasSketch ? 'A sketch is saved.' : '')}</p>
      {errorAt('sketch.url') && <p className="m-0 text-mobile-support text-[var(--color-danger)]">Save a sketch or a photo of one.</p>}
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
