import ModeBanner from '@/components/mobile/kit/ModeBanner';
import { VISIT_STATUS } from '@/lib/mobile/statusLanguage';

interface FormNoticesProps {
  /** Prefill could not load the assignment — the form is still fillable. */
  prefillError: string;
  /** Scope-only submit — this CCR is done, job stays open for others. */
  scopeSubmitted: boolean;
  /** `?review=1` — read-only, nothing starts. */
  reviewMode: boolean;
  /** A queued Save / Submit was refused for its Current Mileage — stays until a corrected one replaces it. */
  mileageNotice?: string | null;
}

/** Banners above the form sections. */
export default function FormNotices({ prefillError, scopeSubmitted, reviewMode, mileageNotice }: FormNoticesProps) {
  return (
    <>
      {mileageNotice && (
        <ModeBanner tone="warning" title="Current Mileage not accepted">
          {mileageNotice}
        </ModeBanner>
      )}
      {reviewMode && (
        <ModeBanner title="Review only">
          Nothing starts and nothing can be changed here. Tap the contact number to call the customer.
        </ModeBanner>
      )}
      {prefillError && (
        <div className="rounded-md border border-amber-200 bg-amber-50 px-4 py-3 text-mobile-support text-amber-800">
          {prefillError}
        </div>
      )}
      {scopeSubmitted && (
        <ModeBanner tone="success" title={VISIT_STATUS['visit-done'].label}>
          Your report was submitted. The job stays open for the other assigned CCRs.
        </ModeBanner>
      )}
    </>
  );
}
