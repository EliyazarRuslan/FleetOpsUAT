'use client';

import { useRouter } from 'next/navigation';
import { detailingFormRoute } from '@/lib/mobile/routes';

export interface VoucherBack {
  /** The editor's back arrow. */
  onBack: () => void;
  label: string | undefined;
  /** Set when the voucher was opened from its job: the "Back to job" link. */
  toJob: (() => void) | null;
}

/**
 * Where the voucher editor's "back" goes. Opened from its job ("Open voucher",
 * `from=job`): to that job page as the CCR left it (browser back; with no page
 * to go back to, the job by id). Otherwise: the voucher list.
 */
export function useVoucherBack(jobId: string | null, fromJob: boolean): VoucherBack {
  const router = useRouter();
  if (!fromJob || !jobId) return { onBack: () => router.push('/m/voucher-forms'), label: undefined, toJob: null };
  const toJob = () => {
    if (window.history.length > 1) router.back();
    else router.push(detailingFormRoute(jobId));
  };
  return { onBack: toJob, label: 'Back to job', toJob };
}

/** "Back to job": the way back to the detailing job the voucher was opened from. */
export default function BackToJobLink({ onClick }: { onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="interactive -ml-2 inline-flex min-h-11 items-center gap-1 rounded-md px-2 text-mobile-support font-semibold text-[var(--color-primary-accessible)] underline underline-offset-2"
    >
      <svg className="size-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} aria-hidden>
        <path strokeLinecap="round" strokeLinejoin="round" d="M15 19l-7-7 7-7" />
      </svg>
      Back to job
    </button>
  );
}
