'use client';

import { voucherFieldValueKey } from '@/lib/vehicleVouchers/registry';
import { clockNow } from './formHelpers';
import type { VoucherFieldValue, VoucherSection } from '@/lib/vehicleVouchers/types';

/** Starts a group of stages ("Form 1 · Customer vehicle"); renders nothing for a section without one. */
export function GroupHeading({ group }: { group?: string }) {
  if (!group) return null;
  return (
    <h2 className="m-0 px-1 pt-2 text-mobile-label font-bold uppercase tracking-label text-[var(--color-primary-accessible)]">{group}</h2>
  );
}

/** "Now" — fills the stage's date and time with the current Singapore wall clock in one tap. */
export function NowButton({ section, onApply }: { section: VoucherSection; onApply: (patch: Record<string, VoucherFieldValue>) => void }) {
  const date = section.fields.find((f) => f.kind === 'date');
  const time = section.fields.find((f) => f.kind === 'time');
  if (!date || !time) return null;
  const stamp = () => {
    const now = clockNow();
    onApply({ [voucherFieldValueKey(section.key, date.key)]: now.date, [voucherFieldValueKey(section.key, time.key)]: now.time });
  };
  return (
    <div className="flex justify-end px-5 pt-3">
      <button
        type="button"
        onClick={stamp}
        className="interactive min-h-[44px] rounded-md border border-[var(--color-primary)] bg-white px-4 text-mobile-label font-bold uppercase tracking-label text-[var(--color-primary-accessible)] hover:bg-[var(--color-primary)] hover:text-[var(--color-charcoal)]"
      >
        Now
      </button>
    </div>
  );
}

/** The short on-screen wording; the full legal paragraph is printed on the PDF only. */
export function StageAcknowledgement({ section }: { section: VoucherSection }) {
  const ack = section.screenAcknowledgement;
  if (!ack) return null;
  return (
    <div className="border-t border-[var(--color-warm-border)] px-5 py-3">
      <p className="m-0 text-mobile-support font-semibold text-[var(--color-charcoal)]">{ack.title}</p>
      <p className="m-0 mt-0.5 break-words text-mobile-label leading-relaxed text-neutral-600">{ack.body}</p>
    </div>
  );
}
