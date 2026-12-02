'use client';

import MobilePhotoPicker from '@/components/mobile/MobilePhotoPicker';
import MobileButton from '@/components/mobile/kit/MobileButton';
import { cn } from '@/lib/utils';
import { BACK_TO_BACK_REASON_OPTIONS, reasonNeedsText } from '@/lib/backToBack/reasons';
import { BACK_TO_BACK_LIMITS, type BackToBackReasonCode } from '@/lib/backToBack/types';
import { FIELD_CLASS } from './fieldClass';
import type { ReasonDraft } from './useBackToBackFlow';

interface ReasonStepProps {
  /** Vehicle B's plate, for the step's line. */
  plate: string;
  draft: ReasonDraft;
  onChange: (next: ReasonDraft) => void;
  /** Shown once Next was pressed: what is still missing. */
  error: string | null;
  onBack: () => void;
  onNext: () => void;
}

const isReason = (v: string): v is BackToBackReasonCode => BACK_TO_BACK_REASON_OPTIONS.some((o) => o.value === v);

/** Step 2: why (Other needs its words), an optional remark and an optional photo. */
export default function ReasonStep({ plate, draft, onChange, error, onBack, onNext }: ReasonStepProps) {
  const needsText = draft.reason !== '' && reasonNeedsText(draft.reason);
  const set = (patch: Partial<ReasonDraft>) => onChange({ ...draft, ...patch });
  return (
    <div className="flex flex-col gap-5">
      <p className="text-mobile-support text-neutral-600">
        You collect <span className="font-mono font-semibold text-[var(--color-charcoal)]">{plate}</span>. Say why.
      </p>

      <div className="flex flex-col gap-1.5">
        <label htmlFor="b2b-reason" className="label-th">Reason</label>
        <select
          id="b2b-reason"
          value={draft.reason}
          onChange={(e) => set({ reason: isReason(e.target.value) ? e.target.value : '' })}
          aria-invalid={Boolean(error && !draft.reason) || undefined}
          className={cn(FIELD_CLASS, 'h-12 appearance-none')}
        >
          <option value="">Pick a reason</option>
          {BACK_TO_BACK_REASON_OPTIONS.map((o) => (
            <option key={o.value} value={o.value}>{o.label}</option>
          ))}
        </select>
      </div>

      {needsText && (
        <div className="flex flex-col gap-1.5">
          <label htmlFor="b2b-reason-text" className="label-th">What happened?</label>
          <textarea
            id="b2b-reason-text"
            value={draft.reasonText}
            onChange={(e) => set({ reasonText: e.target.value })}
            maxLength={BACK_TO_BACK_LIMITS.reasonText}
            rows={2}
            required
            aria-invalid={Boolean(error && !draft.reasonText.trim()) || undefined}
            className={cn(FIELD_CLASS, 'min-h-12 py-2')}
          />
        </div>
      )}

      <div className="flex flex-col gap-1.5">
        <label htmlFor="b2b-remark" className="label-th">Remark (optional)</label>
        <textarea
          id="b2b-remark"
          value={draft.remark}
          onChange={(e) => set({ remark: e.target.value })}
          maxLength={BACK_TO_BACK_LIMITS.remark}
          rows={2}
          className={cn(FIELD_CLASS, 'min-h-12 py-2')}
        />
      </div>

      <MobilePhotoPicker
        label="Photo (optional)"
        value={draft.photo ? [draft.photo] : []}
        onChange={(photos) => set({ photo: photos.at(-1) ?? null })}
        allowVideo={false}
        pendingHint="Sent when you confirm."
      />

      {error && <p role="alert" className="text-mobile-support font-medium text-[var(--status-danger-fg)]">{error}</p>}

      <div className="flex gap-3">
        <MobileButton variant="secondary" className="flex-1" onClick={onBack}>Back</MobileButton>
        <MobileButton className="flex-[2]" onClick={onNext}>Next</MobileButton>
      </div>
    </div>
  );
}
