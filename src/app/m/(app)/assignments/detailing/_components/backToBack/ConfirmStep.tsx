'use client';

import MobileButton from '@/components/mobile/kit/MobileButton';
import { InlineError } from './StepParts';

interface ConfirmStepProps {
  /** backToBackConfirmSentence(R, B, A, company) — exact copy. */
  sentence: string;
  submitting: boolean;
  /** The server's refusal, or "Back-To-Back needs signal". */
  error: string;
  onBack: () => void;
  onConfirm: () => void;
}

/** Step 3: say exactly what happens, then confirm (one transaction on the server). */
export default function ConfirmStep({ sentence, submitting, error, onBack, onConfirm }: ConfirmStepProps) {
  return (
    <div className="flex flex-col gap-5">
      <p className="rounded-mobile-card border border-[var(--color-warm-border)] bg-[var(--color-muted-bg)] px-3 py-3 text-mobile-body text-[var(--color-charcoal)]">
        {sentence}
      </p>
      <InlineError message={error} />
      <div className="flex gap-3">
        <MobileButton variant="secondary" className="flex-1" onClick={onBack} disabled={submitting}>Back</MobileButton>
        <MobileButton className="flex-[2]" onClick={onConfirm} loading={submitting}>
          {submitting ? 'Saving…' : 'Confirm Back-To-Back'}
        </MobileButton>
      </div>
    </div>
  );
}
