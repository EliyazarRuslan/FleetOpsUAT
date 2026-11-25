'use client';

import MobileBackButton from '@/components/mobile/MobileBackButton';
import { WORK_STATUS } from '@/lib/mobile/statusLanguage';
import type { VehicleVoucherForm, VoucherFormData, VoucherTemplate } from '@/lib/vehicleVouchers/types';
import { sectionProgress } from './formHelpers';
import { sectionAnchorId, sectionStage, type SectionStage } from './voucherLegs';

interface VoucherEditorHeaderProps {
  template: VoucherTemplate;
  form: VehicleVoucherForm;
  formData: VoucherFormData;
  isDraft: boolean;
  saving: boolean;
  savedFlash: boolean;
  /** Last autosave was parked in the offline queue rather than confirmed by the server. */
  savedOffline?: boolean;
  /** Queued writes of this voucher (signs, PNGs, issue, drafts) still to sync. */
  waitingCount?: number;
  onBack: () => void;
  /** What the back arrow says (screen readers); defaults to the voucher list. */
  backLabel?: string;
  /** Called before the rail scrolls to a section, so a section on another tab can be brought on screen. */
  onJump?: (sectionKey: string) => void;
}

/** "Waiting to sync (n)" — offline signs/issue held on this phone. */
function WaitingChip({ count }: { count: number }) {
  if (count <= 0) return null;
  return (
    <span role="status" className="flex shrink-0 items-center gap-1.5 rounded-sm bg-[var(--status-warning-bg)] px-2 py-0.5 text-mobile-label font-semibold text-[var(--status-warning-fg)]">
      <span aria-hidden className="size-2 rounded-full bg-[var(--color-warning)]" />
      Waiting to sync ({count})
    </span>
  );
}

/** Autosave indicator — a dot + word in the shared vocabulary, blank once neither state applies. */
function SaveState({ saving, savedFlash, savedOffline }: { saving: boolean; savedFlash: boolean; savedOffline: boolean }) {
  const label = saving ? 'Saving…' : savedOffline ? WORK_STATUS['saved-on-phone'].label : savedFlash ? 'Saved' : '';
  if (!label) return null;
  const dot = saving
    ? 'bg-[var(--color-primary)] animate-pulse'
    : savedOffline
      ? 'bg-[var(--color-warning)]'
      : 'bg-[var(--color-success)]';
  return (
    <span role="status" className="flex shrink-0 items-center gap-1.5 text-mobile-label font-semibold text-neutral-600">
      <span aria-hidden className={`size-2 rounded-full motion-reduce:animate-none ${dot}`} />
      {label}
    </span>
  );
}

const STAGE_RING: Record<SectionStage, string> = {
  active: 'border-[var(--color-primary)]',
  plain: 'border-[var(--color-primary)]',
  done: 'border-[var(--color-success)]',
  upcoming: 'border-dashed border-neutral-300',
};

/**
 * Sticky top: a thin identity bar (back · voucher no. · autosave) and the
 * section rail — one tappable segment per block showing its number, title
 * and filled count, so the CCR always knows where they are and what is left.
 */
export default function VoucherEditorHeader({
  template,
  form,
  formData,
  isDraft,
  saving,
  savedFlash,
  savedOffline = false,
  waitingCount = 0,
  onBack,
  backLabel = 'Back to vouchers',
  onJump,
}: VoucherEditorHeaderProps) {
  const jump = (key: string) => {
    onJump?.(key);
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    // Next frame: a tab switch has to put the section on screen first.
    requestAnimationFrame(() => {
      document.getElementById(sectionAnchorId(key))?.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'start' });
    });
  };

  return (
    <div className="sticky top-0 z-30 border-b border-[var(--color-warm-border)] bg-[var(--color-cream)]/95 backdrop-blur">
      <div className="flex items-center gap-2 px-3 pt-2">
        <MobileBackButton onClick={onBack} label={backLabel} />
        <div className="min-w-0 flex-1">
          <p className="break-words text-mobile-support font-semibold text-[var(--color-charcoal)]">{template.title}</p>
          <p className="text-mobile-label tabular-nums text-neutral-600">{form.voucherNo}</p>
        </div>
        <WaitingChip count={waitingCount} />
        {isDraft && waitingCount === 0 && <SaveState saving={saving} savedFlash={savedFlash} savedOffline={savedOffline} />}
      </div>

      <nav aria-label="Voucher sections" className="scrollbar-none flex gap-2 overflow-x-auto px-3 pb-2 pt-2">
        {template.sections.map((section, i) => {
          const progress = sectionProgress(section, formData);
          const stage = sectionStage(section, template, form.signatures);
          const complete = progress.total > 0 && progress.complete;
          const state = stage === 'done' ? 'signed' : complete ? 'complete' : stage === 'upcoming' ? 'next visit' : `${progress.filled} of ${progress.total} filled`;
          return (
            <button
              key={section.key}
              type="button"
              onClick={() => jump(section.key)}
              aria-current={stage === 'active' ? 'step' : undefined}
              aria-label={`${i + 1}. ${section.title} — ${state}`}
              className={`interactive flex min-h-11 shrink-0 items-center gap-2 rounded-md border bg-white py-1 pl-1 pr-3 text-left ${STAGE_RING[stage]} ${
                stage === 'upcoming' ? 'opacity-70' : ''
              }`}
            >
              <span
                className={`flex size-7 items-center justify-center rounded-full text-mobile-label font-bold ${
                  complete || stage === 'done'
                    ? 'bg-[var(--color-success)] text-white'
                    : stage === 'upcoming'
                      ? 'bg-neutral-100 text-neutral-600'
                      : 'bg-[var(--color-charcoal)] text-[var(--color-primary)]'
                }`}
              >
                <span aria-hidden>{complete || stage === 'done' ? '✓' : i + 1}</span>
              </span>
              <span className="leading-tight" aria-hidden>
                <span className="block whitespace-nowrap text-mobile-label font-semibold text-[var(--color-charcoal)]">{section.title}</span>
                {progress.total > 0 && (
                  <span className="block text-mobile-label tabular-nums text-neutral-600">
                    {progress.filled}/{progress.total}
                  </span>
                )}
              </span>
            </button>
          );
        })}
      </nav>
    </div>
  );
}
