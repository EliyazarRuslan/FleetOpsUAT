import StatusWordBadge from '@/components/mobile/kit/StatusWordBadge';
import { approvalBucket, approvalWord } from '@/lib/mobile/statusLanguage';
import { formatDateTime, formatSgd } from '@/lib/mobile/format';
import type { CustomerClaimDto } from '@/lib/mobile/types';
import { REJECTED_NEXT_STEP, claimCategoryLabel } from '../_lib/claimsList';

function PhotoCount({ count }: { count: number }) {
  if (count === 0) return <span>No photos</span>;
  return (
    <span className="inline-flex items-center gap-1">
      <svg className="size-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8} aria-hidden>
        <path
          strokeLinecap="round"
          strokeLinejoin="round"
          d="M2.25 15.75l5.159-5.159a2.25 2.25 0 013.182 0l5.159 5.159m-1.5-1.5l1.409-1.409a2.25 2.25 0 013.182 0l2.909 2.909M4.5 19.5h15a1.5 1.5 0 001.5-1.5V6a1.5 1.5 0 00-1.5-1.5h-15A1.5 1.5 0 003 6v12a1.5 1.5 0 001.5 1.5z"
        />
      </svg>
      {count} {count === 1 ? 'photo' : 'photos'}
    </span>
  );
}

/**
 * One customer claim: category and amount lead, the office's decision is a
 * status word (never "Paid"), and a rejected claim says what to do next.
 * Read-only — claims are processed by the office.
 */
export default function ClaimCard({ claim }: { claim: CustomerClaimDto }) {
  const rejected = approvalBucket(claim.status) === 'rejected';
  return (
    <article className="card flex flex-col gap-2 px-4 py-3">
      <div className="flex items-start justify-between gap-3">
        <div className="flex min-w-0 flex-col">
          <h3 className="m-0 text-mobile-body font-semibold text-charcoal">{claimCategoryLabel(claim.category)} claim</h3>
          <p className="text-mobile-label tabular-nums text-neutral-600">{claim.claimRef}</p>
        </div>
        <StatusWordBadge word={approvalWord(claim.status)} className="mt-0.5" />
      </div>
      <p className="text-xl font-semibold tabular-nums text-charcoal">{formatSgd(claim.amount)}</p>
      {claim.description && <p className="break-words text-mobile-support text-neutral-700">{claim.description}</p>}
      {rejected && (
        <p className="rounded-md bg-[var(--status-danger-bg)] px-3 py-2 text-mobile-support text-charcoal">
          {REJECTED_NEXT_STEP}
        </p>
      )}
      <p className="flex flex-wrap items-center justify-between gap-x-3 text-mobile-support text-neutral-600">
        <span>Submitted {formatDateTime(claim.createdAt)}</span>
        <PhotoCount count={claim.photoUrls?.length ?? 0} />
      </p>
    </article>
  );
}
