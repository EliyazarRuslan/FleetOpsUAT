interface FormNoticesProps {
  /** Prefill could not load the assignment — the form is still fillable. */
  prefillError: string;
  /** Scope-only submit — this CCR is done, job stays open for others. */
  scopeSubmitted: boolean;
}

/** Banners above the form sections. */
export default function FormNotices({ prefillError, scopeSubmitted }: FormNoticesProps) {
  return (
    <>
      {prefillError && (
        <div className="mb-4 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">
          {prefillError}
        </div>
      )}
      {scopeSubmitted && (
        <div
          role="status"
          className="chip-success mb-4 rounded-lg px-4 py-3 text-sm font-medium"
        >
          Your job scope is completed. The job stays open for the other assigned CCRs.
        </div>
      )}
    </>
  );
}
