'use client';

import { useState, type ReactNode } from 'react';
import { voucherFieldValueKey } from '@/lib/vehicleVouchers/registry';
import { earlierAnswer } from '@/lib/vehicleVouchers/stages';
import { GroupHeading, NowButton, StageAcknowledgement } from './StageParts';
import VoucherFieldInput from './VoucherFieldInput';
import SectionHead from './VoucherSectionHead';
import { detailKeyOf, hasClockFields, sectionProgress, type SectionProgress } from './formHelpers';
import { allOkPatch, sectionAnchorId, type SectionStage } from './voucherLegs';
import { fieldSpanClass } from './fieldSpan';
import type { VoucherFieldValue, VoucherFormData, VoucherSection, VoucherTemplate } from '@/lib/vehicleVouchers/types';
import { CspSection } from '@/components/security/Csp';


interface VoucherSectionCardProps {
  template: VoucherTemplate;
  section: VoucherSection;
  /** 1-based position — the printed vouchers number their blocks. */
  index: number;
  data: VoucherFormData;
  onChange: (key: string, value: VoucherFieldValue) => void;
  /** Several fields at once — the section's "All OK". */
  onChangeMany?: (patch: Record<string, VoucherFieldValue>) => void;
  stage?: SectionStage;
  /** Rise-in stagger, ms. */
  delayMs?: number;
  disabled?: boolean;
  readOnly?: boolean;
  /** This leg's signatures are complete — its fields are read-only server-side (SECTION_LOCKED). */
  locked?: boolean;
  /** Vehicle-condition block rendered under the fields (sections with `condition`). */
  conditionSlot?: ReactNode;
  /** A bespoke editor rendered instead of the generic field grid (e.g. the pre-open tyre grid). */
  fieldsSlot?: ReactNode;
  /** Condition items (readings, damage) counted into the progress ring. */
  extraProgress?: { filled: number; total: number };
  /** One line above the rows, e.g. that Close started from Open's answers. */
  note?: string;
  /** The group name is carried by a tab instead of a heading above the card. */
  hideGroup?: boolean;
  /**
   * A return stage the job has not reached yet ("Opens after RTR"): folded,
   * nothing on it can be filled, its vehicle condition is not shown.
   */
  closedLine?: string;
}

/** Left spine colour: green when every field is in, grey for a later leg, gold while working. */
function spineClass(progress: SectionProgress, stage: SectionStage): string {
  if (progress.complete) return 'bg-[var(--color-success)]';
  return stage === 'upcoming' ? 'bg-neutral-200' : 'bg-[var(--color-primary)]';
}

function withExtra(p: SectionProgress, extra?: { filled: number; total: number }): SectionProgress {
  if (!extra) return p;
  const filled = p.filled + extra.filled;
  const total = p.total + extra.total;
  return { filled, total, complete: total > 0 && filled === total };
}

/** "N tick fields still blank · ALL OK" — only when the block has enough tick fields to be worth it. */
function AllOkBar({ patch, onApply }: { patch: Record<string, string>; onApply: (patch: Record<string, string>) => void }) {
  const count = Object.keys(patch).length;
  if (count === 0) return null;
  return (
    <div role="status" className="flex items-center justify-between gap-3 bg-[var(--color-primary-50)] px-5 py-2">
      <span className="text-xs text-neutral-600">
        {count} {count === 1 ? 'check' : 'checks'} not answered yet
      </span>
      <button
        type="button"
        onClick={() => onApply(patch)}
        className="interactive rounded-md border border-[var(--color-primary)] bg-white px-3 py-1 text-mobile-label font-bold uppercase tracking-label text-[var(--color-primary-accessible)] hover:bg-[var(--color-primary)] hover:text-[var(--color-charcoal)]"
      >
        All OK
      </button>
    </div>
  );
}

interface SectionFieldsProps {
  template: VoucherTemplate;
  section: VoucherSection;
  data: VoucherFormData;
  onChange: (key: string, value: VoucherFieldValue) => void;
  disabled: boolean;
  readOnly: boolean;
}

/** Two-column grid like the paper columns; half fields pair up, full ones span. */
function SectionFields({ template, section, data, onChange, disabled, readOnly }: SectionFieldsProps) {
  return (
    <div className="grid grid-cols-2 gap-x-3 gap-y-4 p-4 pl-5 md:grid-cols-4 md:gap-x-4">
      {section.fields.map((field) => {
        const key = voucherFieldValueKey(section.key, field.key);
        const detailKey = detailKeyOf(section.key, field.key);
        const detail = data[detailKey];
        return (
          <div key={field.key} className={fieldSpanClass(field)}>
            <VoucherFieldInput
              field={field}
              value={data[key]}
              detail={typeof detail === 'string' ? detail : ''}
              hint={earlierAnswer(template, section, field, data) ?? undefined}
              onChange={(value) => onChange(key, value)}
              onDetailChange={(value) => onChange(detailKey, value)}
              disabled={disabled}
              readOnly={readOnly}
            />
          </div>
        );
      })}
    </div>
  );
}

interface SectionBodyProps extends SectionFieldsProps {
  upcoming: boolean;
  /** Why a folded leg is folded, in place of the fields. */
  foldedNote: string;
  okPatch: Record<string, string> | null;
  onChangeMany?: (patch: Record<string, VoucherFieldValue>) => void;
  conditionSlot?: ReactNode;
  fieldsSlot?: ReactNode;
  /** The stage is editable here — the "Now" stamp is offered. */
  editable: boolean;
  note?: string;
}

/** Below the title row: the "later visit" note, or the fields then the vehicle condition. */
function SectionBody({ conditionSlot, ...rest }: SectionBodyProps) {
  if (rest.upcoming || !conditionSlot) return <SectionFieldsBody {...rest} />;
  return (
    <>
      <SectionFieldsBody {...rest} />
      {conditionSlot}
    </>
  );
}

/** The "later visit" note, or the All-OK strip and the fields. */
/** A quiet, info-toned line — not an alert: nothing is wrong, the CCR just checks the rows. */
function SectionNote({ text }: { text?: string }) {
  if (!text) return null;
  return (
    <p className="m-0 flex items-start gap-2 bg-[var(--color-muted-bg)] px-5 py-2 text-mobile-support text-neutral-600">
      <svg aria-hidden className="mt-0.5 size-3.5 shrink-0 text-[var(--color-primary-accessible)]" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
        <path strokeLinecap="round" strokeLinejoin="round" d="M15.75 17.25v3.375c0 .621-.504 1.125-1.125 1.125h-9.75a1.125 1.125 0 01-1.125-1.125V7.875c0-.621.504-1.125 1.125-1.125H6.75m8.25 10.5h3.375c.621 0 1.125-.504 1.125-1.125V11.25c0-4.46-3.243-8.161-7.5-8.876a9.06 9.06 0 00-1.5-.124H9.375c-.621 0-1.125.504-1.125 1.125v3.5m7.5 10.375h-6.75a1.125 1.125 0 01-1.125-1.125v-9.25" />
      </svg>
      <span>{text}</span>
    </p>
  );
}

const UPCOMING_NOTE = 'Filled on the return visit, once this leg is signed.';

function SectionFieldsBody({ upcoming, foldedNote, okPatch, onChangeMany, editable, note, fieldsSlot, ...fields }: Omit<SectionBodyProps, 'conditionSlot'>) {
  if (upcoming) {
    return (
      <p className="border-t border-dashed border-[var(--color-warm-border)] px-5 py-3 text-xs text-neutral-500">
        {foldedNote}
      </p>
    );
  }
  if (fields.section.fields.length === 0) return null;
  return (
    <div className="border-t border-[var(--color-warm-border)]">
      {editable && onChangeMany && hasClockFields(fields.section) && <NowButton section={fields.section} onApply={onChangeMany} />}
      {okPatch && onChangeMany && <AllOkBar patch={okPatch} onApply={onChangeMany} />}
      <SectionNote text={editable ? note : undefined} />
      {fieldsSlot ?? <SectionFields {...fields} />}
      <StageAcknowledgement section={fields.section} />
    </div>
  );
}

/** Folded section: keep the condition block mounted (unsaved marks, its signing gate). */
function FoldedCondition({ show, slot }: { show: boolean; slot?: ReactNode }) {
  if (!show || !slot) return null;
  return <div hidden>{slot}</div>;
}

/** Shown on a signed leg of a voucher that is still being filled in. */
function LockedNote() {
  return (
    <p className="flex items-center gap-2 border-t border-[var(--color-warm-border)] bg-[var(--color-muted-bg)] px-5 py-2 text-xs text-neutral-600">
      <svg aria-hidden className="size-3.5 shrink-0 text-[var(--color-success)]" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
        <path strokeLinecap="round" strokeLinejoin="round" d="M16.5 10.5V6.75a4.5 4.5 0 10-9 0v3.75m-.75 11.25h10.5a2.25 2.25 0 002.25-2.25v-6.75a2.25 2.25 0 00-2.25-2.25H6.75a2.25 2.25 0 00-2.25 2.25v6.75a2.25 2.25 0 002.25 2.25z" />
      </svg>
      <span>
        <strong className="font-semibold text-[var(--color-charcoal)]">Signed — locked.</strong> These details were confirmed with the signature and can’t be changed.
      </span>
    </p>
  );
}

interface CardStateInput {
  readOnlyProp: boolean;
  locked: boolean;
  disabled: boolean;
  stage: SectionStage;
  canFillMany: boolean;
  /** A return stage the job has not reached — folds like a later leg and cannot be filled. */
  closed: boolean;
}

interface CardState {
  /** Fields cannot be edited: a finished record, or a leg already signed. */
  readOnly: boolean;
  /** The stage as shown — a finished record never folds a leg as "next visit". */
  stage: SectionStage;
  upcoming: boolean;
  editable: boolean;
  /** The "All OK" shortcut is on offer. */
  offersAllOk: boolean;
  /** The "signed — locked" note: a signed leg of a voucher still being filled in. */
  showLockedNote: boolean;
}

/** What one section card shows this render, from its props alone. */
function cardState({ readOnlyProp, locked, disabled, stage, canFillMany, closed }: CardStateInput): CardState {
  const readOnly = readOnlyProp || locked || closed;
  const shown: SectionStage = readOnlyProp && stage === 'upcoming' ? 'plain' : stage;
  const upcoming = shown === 'upcoming' || closed;
  const editable = !readOnly && !disabled;
  return {
    readOnly,
    stage: shown,
    upcoming,
    editable,
    offersAllOk: editable && !upcoming && canFillMany,
    showLockedNote: locked && !readOnlyProp,
  };
}

/**
 * One numbered block of the voucher. A gold spine on the left, the block's
 * title in the display face, a progress ring, and — on checklist-heavy blocks
 * — an "All OK" shortcut that answers only the still-blank tick fields.
 *
 * Rental vouchers stage their two legs: the leg for a later visit folds and
 * is tagged "Next visit" so the mirrored checklist never reads as a duplicate.
 * A signed/void record shows every leg in full — staging is for filling in.
 */
export default function VoucherSectionCard({
  template,
  section,
  index,
  data,
  onChange,
  onChangeMany,
  stage = 'plain',
  delayMs = 0,
  disabled = false,
  readOnly: readOnlyProp = false,
  locked = false,
  conditionSlot,
  fieldsSlot,
  extraProgress,
  note,
  hideGroup = false,
  closedLine,
}: VoucherSectionCardProps) {
  const closed = Boolean(closedLine);
  const { readOnly, stage: effectiveStage, upcoming, editable, offersAllOk, showLockedNote } = cardState({
    readOnlyProp, locked, disabled, stage, canFillMany: Boolean(onChangeMany), closed,
  });
  // Folded by default only while the leg is upcoming; a manual toggle wins,
  // and the leg unfolds on its own the render it becomes this visit's.
  const [manualOpen, setManualOpen] = useState<boolean | null>(null);
  const open = manualOpen ?? !upcoming;
  const progress = withExtra(sectionProgress(section, data), extraProgress);
  const okPatch = offersAllOk ? allOkPatch(section, data) : null;

  return (
    <>
      {!hideGroup && <GroupHeading group={section.group} />}
      <CspSection
        id={sectionAnchorId(section.key)}
        aria-labelledby={`${sectionAnchorId(section.key)}-title`}
        style={{ animationDelay: `${delayMs}ms` }}
        className={`animate-voucher-rise card relative scroll-mt-28 overflow-hidden ${upcoming ? 'border-dashed bg-[var(--color-muted-bg)]' : ''}`}
      >
        <span aria-hidden className={`absolute inset-y-0 left-0 w-1 ${spineClass(progress, closed ? 'upcoming' : effectiveStage)}`} />
        <SectionHead section={section} index={index} progress={progress} stage={effectiveStage} open={open} onToggle={() => setManualOpen(!open)} closedLine={closedLine} />
        {showLockedNote && <LockedNote />}
        {open && (
          <SectionBody
            upcoming={upcoming}
            foldedNote={closedLine ? `${closedLine} — nothing can be filled here yet.` : UPCOMING_NOTE}
            okPatch={okPatch}
            onChangeMany={onChangeMany}
            conditionSlot={conditionSlot}
            editable={editable}
            note={note}
            fieldsSlot={fieldsSlot}
            template={template}
            section={section}
            data={data}
            onChange={onChange}
            disabled={disabled}
            readOnly={readOnly}
          />
        )}
        <FoldedCondition show={!open && !upcoming} slot={conditionSlot} />
      </CspSection>
    </>
  );
}
