'use client';

import { useState } from 'react';
import { voucherFieldValueKey } from '@/lib/vehicleVouchers/registry';
import VoucherFieldInput from './VoucherFieldInput';
import { detailKeyOf, sectionProgress, type SectionProgress } from './formHelpers';
import { allOkPatch, sectionAnchorId, type SectionStage } from './voucherLegs';
import type { VoucherFieldValue, VoucherFormData, VoucherSection } from '@/lib/vehicleVouchers/types';

interface VoucherSectionCardProps {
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
}

const STAGE_TAG: Record<SectionStage, { text: string; cls: string } | null> = {
  active: { text: 'This visit', cls: 'bg-[var(--color-primary)] text-[var(--color-charcoal)]' },
  upcoming: { text: 'Next visit', cls: 'bg-neutral-100 text-neutral-500' },
  done: { text: 'Signed', cls: 'bg-[var(--color-success)] text-white' },
  plain: null,
};

/** Left spine colour: green when every field is in, grey for a later leg, gold while working. */
function spineClass(progress: SectionProgress, stage: SectionStage): string {
  if (progress.complete) return 'bg-[var(--color-success)]';
  return stage === 'upcoming' ? 'bg-neutral-200' : 'bg-[var(--color-primary)]';
}

/** Sub-line under the title: fields filled, or how many signatures the block carries. */
function subline(section: VoucherSection, progress: SectionProgress): string {
  if (progress.total > 0) return `${progress.filled} of ${progress.total} filled`;
  const n = section.signatures.length;
  return `${n} signature${n === 1 ? '' : 's'}`;
}

/** Small ring that fills with the section's progress. */
function ProgressRing({ progress, index }: { progress: SectionProgress; index: number }) {
  const r = 15;
  const c = 2 * Math.PI * r;
  const pct = progress.total === 0 ? 0 : progress.filled / progress.total;
  const complete = progress.total > 0 && progress.complete;
  return (
    <span className="relative flex size-10 shrink-0 items-center justify-center">
      <svg className="absolute inset-0 -rotate-90" viewBox="0 0 36 36" aria-hidden>
        <circle cx="18" cy="18" r={r} fill="none" stroke="var(--color-warm-border)" strokeWidth="2.5" />
        <circle
          cx="18" cy="18" r={r} fill="none"
          stroke={complete ? 'var(--color-success)' : 'var(--color-primary)'}
          strokeWidth="2.5" strokeLinecap="round"
          strokeDasharray={c} strokeDashoffset={c * (1 - pct)}
          className="transition-[stroke-dashoffset] duration-500 ease-out"
        />
      </svg>
      <span className={`font-mono text-sm font-bold ${complete ? 'text-[var(--color-success)]' : 'text-[var(--color-charcoal)]'}`}>
        {complete ? '✓' : index}
      </span>
    </span>
  );
}

interface SectionHeadProps {
  section: VoucherSection;
  index: number;
  progress: SectionProgress;
  stage: SectionStage;
  open: boolean;
  onToggle: () => void;
}

/** The block's title row — ring, title, stage tag, filled count, fold chevron. */
function SectionHead({ section, index, progress, stage, open, onToggle }: SectionHeadProps) {
  const tag = STAGE_TAG[stage];
  const titleId = `${sectionAnchorId(section.key)}-title`;
  return (
    <button
      type="button"
      onClick={onToggle}
      aria-expanded={open}
      className="interactive flex min-h-[64px] w-full items-center gap-3 py-3 pl-5 pr-4 text-left"
    >
      <ProgressRing progress={progress} index={index} />
      <span className="min-w-0 flex-1">
        <span className="flex items-center gap-2">
          <h3 id={titleId} className="break-words font-display text-base font-semibold tracking-tight text-[var(--color-charcoal)]">
            {section.title}
          </h3>
          {tag && (
            <span className={`shrink-0 rounded-full px-2 py-0.5 text-mobile-label font-bold uppercase tracking-label ${tag.cls}`}>{tag.text}</span>
          )}
        </span>
        <span className="block font-mono text-mobile-label tabular-nums text-neutral-500">{subline(section, progress)}</span>
      </span>
      <svg
        aria-hidden
        className={`size-4 shrink-0 text-neutral-600 transition-transform ${open ? 'rotate-180' : ''}`}
        fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}
      >
        <path strokeLinecap="round" strokeLinejoin="round" d="M19.5 8.25l-7.5 7.5-7.5-7.5" />
      </svg>
    </button>
  );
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
        className="interactive rounded-full border border-[var(--color-primary)] bg-white px-3 py-1 text-mobile-label font-bold uppercase tracking-label text-[var(--color-primary-accessible)] hover:bg-[var(--color-primary)] hover:text-[var(--color-charcoal)]"
      >
        All OK
      </button>
    </div>
  );
}

interface SectionFieldsProps {
  section: VoucherSection;
  data: VoucherFormData;
  onChange: (key: string, value: VoucherFieldValue) => void;
  disabled: boolean;
  readOnly: boolean;
}

/** Two-column grid like the paper columns; half fields pair up, full ones span. */
function SectionFields({ section, data, onChange, disabled, readOnly }: SectionFieldsProps) {
  return (
    <div className="grid grid-cols-2 gap-x-3 gap-y-4 p-4 pl-5">
      {section.fields.map((field) => {
        const key = voucherFieldValueKey(section.key, field.key);
        const detailKey = detailKeyOf(section.key, field.key);
        const detail = data[detailKey];
        return (
          <div key={field.key} className={field.half ? 'col-span-1' : 'col-span-2'}>
            <VoucherFieldInput
              field={field}
              value={data[key]}
              detail={typeof detail === 'string' ? detail : ''}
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
  okPatch: Record<string, string> | null;
  onChangeMany?: (patch: Record<string, VoucherFieldValue>) => void;
}

/** Below the title row: the "later visit" note, or the All-OK strip and the fields. */
function SectionBody({ upcoming, okPatch, onChangeMany, ...fields }: SectionBodyProps) {
  if (upcoming) {
    return (
      <p className="border-t border-dashed border-[var(--color-warm-border)] px-5 py-3 text-xs text-neutral-500">
        Filled on the return visit, once this leg is signed.
      </p>
    );
  }
  if (fields.section.fields.length === 0) return null;
  return (
    <div className="border-t border-[var(--color-warm-border)]">
      {okPatch && onChangeMany && <AllOkBar patch={okPatch} onApply={onChangeMany} />}
      <SectionFields {...fields} />
    </div>
  );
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
}: VoucherSectionCardProps) {
  const readOnly = readOnlyProp || locked;
  const effectiveStage: SectionStage = readOnlyProp && stage === 'upcoming' ? 'plain' : stage;
  const upcoming = effectiveStage === 'upcoming';
  // Folded by default only while the leg is upcoming; a manual toggle wins,
  // and the leg unfolds on its own the render it becomes this visit's.
  const [manualOpen, setManualOpen] = useState<boolean | null>(null);
  const open = manualOpen ?? !upcoming;
  const progress = sectionProgress(section, data);
  const okPatch = !readOnly && !disabled && !upcoming && onChangeMany ? allOkPatch(section, data) : null;

  return (
    <section
      id={sectionAnchorId(section.key)}
      aria-labelledby={`${sectionAnchorId(section.key)}-title`}
      style={{ animationDelay: `${delayMs}ms` }}
      className={`animate-voucher-rise card relative scroll-mt-28 overflow-hidden ${upcoming ? 'border-dashed bg-[var(--color-muted-bg)]' : ''}`}
    >
      <span aria-hidden className={`absolute inset-y-0 left-0 w-1 ${spineClass(progress, effectiveStage)}`} />
      <SectionHead section={section} index={index} progress={progress} stage={effectiveStage} open={open} onToggle={() => setManualOpen(!open)} />
      {locked && !readOnlyProp && <LockedNote />}
      {open && (
        <SectionBody
          upcoming={upcoming}
          okPatch={okPatch}
          onChangeMany={onChangeMany}
          section={section}
          data={data}
          onChange={onChange}
          disabled={disabled}
          readOnly={readOnly}
        />
      )}
    </section>
  );
}
