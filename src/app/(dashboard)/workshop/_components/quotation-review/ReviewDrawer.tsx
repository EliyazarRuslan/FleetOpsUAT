'use client';

import Dialog from '@/components/ui/Dialog';
import StatusBadge from '@/components/ui/StatusBadge';
import Spinner from '@/components/ui/spinner';
import ContextCard from './ContextCard';
import DecisionBar from './DecisionBar';
import MarkupTable from './MarkupTable';
import RevisionDiff from './RevisionDiff';
import { useQuotationReview } from './useQuotationReview';

interface ReviewDrawerProps {
  quotationId: number;
  onClose: () => void;
  /** Opened from My Approvals: the item is already the user's to decide. */
  knownAssignee?: boolean;
}

const MARKUP_EDITABLE = new Set(['PENDING', 'APPROVED']);

/**
 * Approver review for one quotation: context, revision diff, customer markup,
 * and the decision. Dialog supplies focus trap / Esc / focus return, and its
 * `dirty` guard asks before discarding unsaved markup.
 */
export default function ReviewDrawer({ quotationId, onClose, knownAssignee = false }: ReviewDrawerProps) {
  const review = useQuotationReview(quotationId, { knownAssignee, onDecided: onClose });
  const { ctx, context } = review;
  const status = ctx?.quotation.status ?? '';

  return (
    <Dialog
      isOpen
      onClose={onClose}
      variant="drawer-right"
      size="xl"
      dirty={review.dirty}
      ariaLabel={`Review quotation ${ctx?.quotation.ref ?? ''}`.trim()}
      header={
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="text-lg font-semibold text-charcoal">Review {ctx?.quotation.ref ?? 'quotation'}</h2>
          {status && <StatusBadge status={status} size="sm" />}
        </div>
      }
      footer={
        ctx && status === 'PENDING' ? (
          <DecisionBar
            blockedReason={review.blockedReason}
            approving={review.approve.isPending}
            rejecting={review.reject.isPending}
            error={review.decisionError}
            onApprove={() => review.approve.mutate()}
            onReject={(reason) => review.reject.mutate(reason)}
          />
        ) : undefined
      }
    >
      <div className="space-y-4 bg-[var(--color-cream)] p-5">
        {context.isPending && (
          <div className="flex justify-center py-16"><Spinner size="lg" /></div>
        )}
        {context.isError && (
          <p role="alert" className="rounded-lg bg-[var(--status-danger-bg)] px-4 py-3 text-sm text-[var(--status-danger-fg)]">
            {context.error instanceof Error ? context.error.message : 'Could not load this quotation.'}
          </p>
        )}
        {ctx && (
          <>
            <ContextCard ctx={ctx} />
            {ctx.diff && <RevisionDiff diff={ctx.diff} />}
            <MarkupTable
              pricing={ctx.quotation.pricing}
              factors={review.factors}
              onChange={review.setFactors}
              editable={ctx.canSetMarkup && MARKUP_EDITABLE.has(status)}
              dirty={review.dirty}
              saving={review.saveMarkup.isPending}
              onSave={() => review.saveMarkup.mutate(review.factors)}
              vendorChanged={ctx.quotation.revision > 1 && ctx.markupNeedsAttention}
              pricingAccess={ctx.canSetMarkup}
            />
          </>
        )}
      </div>
    </Dialog>
  );
}
