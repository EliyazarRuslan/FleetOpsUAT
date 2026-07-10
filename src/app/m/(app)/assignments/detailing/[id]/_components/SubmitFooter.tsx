import type { FormEvent } from 'react';
import Button from '@/components/ui/Button';

interface SubmitFooterProps {
  submitError: string;
  offlineFlash: boolean;
  isCompleted: boolean;
  reopenStatus: string | null;
  reopening: boolean;
  saving: boolean;
  submitting: boolean;
  savedFlash: boolean;
  onReopen: () => void;
  onSave: () => void;
  onSubmit: (e: FormEvent) => void;
}

export default function SubmitFooter({
  submitError,
  offlineFlash,
  isCompleted,
  reopenStatus,
  reopening,
  saving,
  submitting,
  savedFlash,
  onReopen,
  onSave,
  onSubmit,
}: SubmitFooterProps) {
  return (
    <div className="sticky bottom-0 z-20 border-t border-[var(--color-warm-border)] bg-white/95 px-4 py-3 backdrop-blur">
      {submitError && (
        <p role="alert" className="mb-2 text-center text-sm font-medium text-red-600">
          {submitError}
        </p>
      )}
      {offlineFlash && (
        <p role="status" className="mb-2 text-center text-sm font-medium text-amber-700">
          Saved offline — will sync when back online.
        </p>
      )}
      {isCompleted ? (
        reopenStatus === 'PENDING' ? (
          // Amber banner — reopen request awaiting approval (matches the
          // warning Button tokens, kept readable at full opacity).
          <output
            className="flex h-12 min-h-[48px] w-full items-center justify-center rounded-lg border border-[#FDE68A] bg-[#FFFBEB] text-sm font-semibold uppercase tracking-[0.06em] text-[#92400E]"
          >
            Pending Approval
          </output>
        ) : (
          <Button
            type="button"
            size="lg"
            loading={reopening}
            disabled={reopening}
            className="w-full font-semibold uppercase tracking-[0.06em]"
            onClick={onReopen}
          >
            {reopening ? 'Requesting…' : 'Reopen Job'}
          </Button>
        )
      ) : (
        <div className="flex gap-2">
          <Button
            type="button"
            size="lg"
            variant="secondary"
            loading={saving}
            disabled={saving || submitting}
            className="flex-1"
            onClick={onSave}
          >
            {saving ? 'Saving…' : savedFlash ? 'Saved ✓' : 'Save'}
          </Button>
          <Button
            type="submit"
            size="lg"
            loading={submitting}
            disabled={submitting || saving}
            className="flex-[2]"
            onClick={onSubmit}
          >
            {submitting ? 'Submitting…' : 'Submit Detailing Report'}
          </Button>
        </div>
      )}
    </div>
  );
}
