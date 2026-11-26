'use client';

import { useRouter } from 'next/navigation';
import { detailingFormRoute, recoveryJobFormRoute } from '@/lib/mobile/routes';

export interface VoucherBack {
  /** The editor's back arrow. */
  onBack: () => void;
  label: string | undefined;
  /** Set when the voucher was opened from its job: the "Back to job" link. */
  toJob: (() => void) | null;
}

/**
 * Where the voucher editor's "back" goes. Opened from its job ("Open voucher",
 * `from=job` / `from=recovery`): that job's page, opened by id — a recovery job
 * under the Recovery tab. Not browser back: after a reload or a sign-in
 * redirect the voucher can be the first page in the tab (history.length still
 * counts pages ahead of it), and back then did nothing. The job was saved
 * before the voucher opened, so its page reloads as left. Otherwise: the
 * voucher list.
 */
export function useVoucherBack(jobId: string | null, from: string | null): VoucherBack {
  const router = useRouter();
  const origin = from === 'job' || from === 'recovery' ? from : null;
  if (!origin || !jobId) return { onBack: () => router.push('/m/voucher-forms'), label: undefined, toJob: null };
  const jobPage = origin === 'recovery' ? recoveryJobFormRoute(jobId) : detailingFormRoute(jobId);
  const toJob = () => router.push(jobPage);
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
