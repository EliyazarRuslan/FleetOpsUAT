'use client';

import { useId, useState } from 'react';
import Dialog from '@/components/ui/Dialog';
import MobilePhotoPicker from '@/components/mobile/MobilePhotoPicker';
import { normalizeConditionPhoto } from '@/lib/mobile/image';
import type { PickedPhoto } from '@/lib/mobile/photoUpload';
import { LIMITS } from '@/lib/vehicleCondition/schemas';
import type { ConditionRole, DiagramType } from '@/lib/vehicleCondition/types';
import { cn } from '@/lib/utils';
import { DamageTypeChips, NoteField, SeverityToggle } from './MarkFields';
import MarkPhotoTiles from './MarkPhotoTiles';
import PreExistingChoice from './PreExistingChoice';
import { VIEW_LABEL, zoneLabel, type MarkView } from './markModel';
import type { MarkPatch } from './useConditionMarks';
import type { MarkPhoto } from './useMarkPhotos';

export interface MarkSheetProps {
  mark: MarkView | null;
  number: number;
  diagramType: DiagramType;
  photos: readonly MarkPhoto[];
  onAddPhotos: (markId: string, picked: PickedPhoto[]) => void;
  onRemovePhoto: (clientPhotoId: string) => void;
  /** Apply the edit; the parent closes the sheet. */
  onSave: (id: string, patch: MarkPatch) => void;
  onDelete: (id: string) => void;
  onClose: () => void;
  /** The leg's role: a CHECK_OUT carries marks from the pre-open check, a CHECK_IN from check-out. */
  role?: ConditionRole;
  /** The role of the record the carried marks came from, when known — it names them better than the leg's own role. */
  carriedRole?: ConditionRole;
}

const AT_CHECK_OUT = { heading: 'Recorded at check-out', since: 'check-out' };
const AT_PRE_OPEN = { heading: 'Recorded at pre-open check', since: 'the pre-open check' };
const AT_CHECK_IN = { heading: 'Recorded at check-in', since: 'check-in' };

/**
 * Where a carried ("already there") mark was recorded. By the record it came
 * from when that is known (a check-in: the customer's car going back out on an
 * exchange); else by the leg's role (preopen Task 4.15).
 */
function carriedFrom(role: ConditionRole | undefined, carriedRole: ConditionRole | undefined) {
  if (carriedRole === 'CHECK_IN') return AT_CHECK_IN;
  if (carriedRole === 'CHECK_OUT') return AT_CHECK_OUT;
  return role === 'CHECK_OUT' ? AT_PRE_OPEN : AT_CHECK_OUT;
}

/**
 * Bottom sheet for one mark: what the damage is, how bad, a note and photos.
 * A Major mark wants at least one photo — Save still works, the pin then
 * carries "needs photo" and signing is gated later. A mark carried over from
 * check-out (or, on a rental open leg, the pre-open check) only asks "Still
 * there" or "Repaired".
 */
export default function MarkSheet(props: MarkSheetProps) {
  const { mark, number, diagramType, onClose } = props;
  const titleId = useId();
  if (!mark) return null;
  const zone = zoneLabel(diagramType, mark);
  const origin = carriedFrom(props.role, props.carriedRole);
  return (
    <Dialog isOpen onClose={onClose} variant="sheet-bottom" size="sm" ariaLabelledBy={titleId} className="max-h-[92dvh] overflow-hidden">
      <div className="mx-auto mt-2.5 h-1 w-10 shrink-0 rounded-xs bg-[var(--color-neutral-300)] sm:hidden" aria-hidden />
      <header className="flex items-start gap-3 border-b border-[var(--color-warm-border)] px-5 pb-3 pt-3">
        <span aria-hidden className="mt-0.5 flex size-9 shrink-0 items-center justify-center rounded-full bg-charcoal font-mono text-mobile-support font-bold text-white">
          {number}
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-mobile-label font-semibold uppercase tracking-eyebrow text-[var(--color-primary-accessible)]">
            {mark.fromBaseline ? origin.heading : `Mark ${number} · ${VIEW_LABEL[mark.view]} view`}
          </p>
          <h2 id={titleId} className="truncate text-mobile-body font-semibold text-charcoal">
            {zone}
          </h2>
        </div>
        <button type="button" onClick={onClose} aria-label="Close" className="interactive -mr-2 flex size-11 shrink-0 items-center justify-center rounded-full text-neutral-600">
          <svg aria-hidden className="size-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
            <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
          </svg>
        </button>
      </header>
      {mark.fromBaseline ? (
        <PreExistingChoice mark={mark} since={origin.since} onChoose={(status) => props.onSave(mark.id, { status })} />
      ) : (
        <MarkForm key={mark.id} {...props} mark={mark} />
      )}
    </Dialog>
  );
}

function MarkForm({ mark, number, photos, onAddPhotos, onRemovePhoto, onSave, onDelete }: MarkSheetProps & { mark: MarkView }) {
  const ids = { type: useId(), severity: useId(), note: useId(), photo: useId() };
  // Only the CCR's edits live here; anything untouched reads through to the mark.
  const [edits, setEdits] = useState<MarkPatch>({});
  const damageType = edits.damageType ?? mark.damageType;
  const severity = edits.severity ?? mark.severity;
  const note = edits.note ?? mark.note;
  const edit = (patch: MarkPatch) => setEdits((e) => ({ ...e, ...patch }));
  const needsPhoto = severity === 'MAJOR' && photos.filter((p) => p.state !== 'refused').length === 0;

  return (
    <>
      <div className="flex flex-1 flex-col gap-5 overflow-y-auto px-5 py-4">
        <section className="flex flex-col gap-2">
          <h3 id={ids.type} className="label-section text-neutral-600">Damage</h3>
          <DamageTypeChips value={damageType} onChange={(t) => edit({ damageType: t })} labelId={ids.type} />
        </section>
        <section className="flex flex-col gap-2">
          <h3 id={ids.severity} className="label-section text-neutral-600">How bad</h3>
          <SeverityToggle value={severity} onChange={(v) => edit({ severity: v })} labelId={ids.severity} />
        </section>
        <section aria-describedby={needsPhoto ? ids.photo : undefined} className="flex flex-col gap-2">
          <MobilePhotoPicker
            label="Photos"
            value={[]}
            onChange={(picked) => onAddPhotos(mark.id, picked)}
            allowVideo={false}
            prepareImage={normalizeConditionPhoto}
            picks={<MarkPhotoTiles photos={photos} markNumber={number} onRemove={onRemovePhoto} />}
          />
          <p
            id={ids.photo}
            role={needsPhoto ? 'alert' : undefined}
            className={cn(
              'text-mobile-label',
              needsPhoto ? 'rounded-md bg-[var(--status-danger-bg)] px-2 py-1.5 font-semibold text-[var(--status-danger-fg)]' : 'text-neutral-600',
            )}
          >
            {needsPhoto
              ? 'Major damage needs at least one photo. You can save now — the mark stays flagged until a photo is added.'
              : 'Close-up first, then one from further back.'}
          </p>
        </section>
        <NoteField id={ids.note} value={note} max={LIMITS.NOTE_MAX} onChange={(v) => edit({ note: v })} />
      </div>
      <footer className="flex shrink-0 items-center gap-3 border-t border-[var(--color-warm-border)] px-5 pb-[max(1rem,env(safe-area-inset-bottom))] pt-3">
        <button
          type="button"
          onClick={() => onDelete(mark.id)}
          className="interactive flex h-12 items-center gap-1.5 rounded-md px-3 text-mobile-support font-semibold text-[var(--status-danger-fg)]"
        >
          <svg aria-hidden className="size-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
            <path strokeLinecap="round" strokeLinejoin="round" d="M6 7h12M9 7V5h6v2m-8 0l1 12h8l1-12" />
          </svg>
          Delete
        </button>
        <button
          type="button"
          onClick={() => {
            onSave(mark.id, { damageType, severity, note: note.trim() });
          }}
          className="interactive ml-auto h-12 flex-1 rounded-md bg-[var(--color-primary)] px-6 text-mobile-body font-semibold text-charcoal hover:bg-[var(--color-primary-dark)]"
        >
          {needsPhoto ? 'Save · needs photo' : 'Save mark'}
        </button>
      </footer>
    </>
  );
}
