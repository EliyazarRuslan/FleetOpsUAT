import Button from '@/components/ui/Button';
import Spinner from '@/components/ui/spinner';
import { cn } from '@/lib/utils';

/** Top-of-form notices: first-load spinner and the read-only (completed) banner. */
export function FormTopNotices({ showSpinner, locked }: { showSpinner: boolean; locked: boolean }) {
  return (
    <>
      {showSpinner ? (
        <div className="flex items-center justify-center py-10">
          <Spinner size="lg" />
        </div>
      ) : null}

      {locked && (
        <p
          role="status"
          className="chip-success rounded-lg px-3 py-2.5 text-sm font-medium"
        >
          This job is completed — the form is read-only. Ask the CCE to reopen it if
          anything needs to change.
        </p>
      )}
    </>
  );
}

/** Validation / server error shown under the form sections. */
export function SubmitErrorNotice({ message }: { message: string | null }) {
  if (!message) return null;
  return (
    <p className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm font-medium text-red-700">
      {message}
    </p>
  );
}

/** Sticky submit footer — "Report submitted" chip once the job is locked. */
export function SubmitFooter({
  locked,
  submitting,
  onSubmit,
}: {
  locked: boolean;
  submitting: boolean;
  onSubmit: () => void;
}) {
  return (
    <div
      className={cn(
        'sticky bottom-0 z-20 border-t border-[var(--color-warm-border)] bg-white/95 px-4 py-3 backdrop-blur',
      )}
    >
      {locked ? (
        <output className="chip-success flex min-h-[48px] w-full items-center justify-center rounded-lg px-3 text-sm font-medium">
          Report submitted
        </output>
      ) : (
        <Button
          variant="primary"
          size="lg"
          className="w-full"
          loading={submitting}
          disabled={submitting}
          onClick={onSubmit}
        >
          Submit Report
        </Button>
      )}
    </div>
  );
}
