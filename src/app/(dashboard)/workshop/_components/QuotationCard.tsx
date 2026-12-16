'use client';

import { useState } from 'react';
import Button from '@/components/ui/Button';
import StatusBadge from '@/components/ui/StatusBadge';
import ReviewDrawer from './quotation-review/ReviewDrawer';
import { draftInputCls, fmtDate, fmtMoney, type Quotation, type QuotationItem } from './quotationPanelShared';

interface QuotationCardProps {
  quotation: Quotation;
  assignedApproverName: string | null;
  canDecide: boolean;
  onApprove: () => void;
  onReject: (reason: string) => void;
  decisionPending: boolean;
  decisionError: string | null;
}

/** Created / approved / subtotal / GST line, plus notes and rejection reason. */
function QuotationMeta({ q, assignedApproverName }: { q: Quotation; assignedApproverName: string | null }) {
  return (
    <>
      <div className="flex flex-wrap gap-x-3 gap-y-1 text-xs text-neutral-500">
        <span suppressHydrationWarning>Created {fmtDate(q.createdAt)}</span>
        {q.status === 'APPROVED' && q.approvedAt && <span suppressHydrationWarning>Approved {fmtDate(q.approvedAt)}</span>}
        <span>Subtotal {fmtMoney(q.subtotal)}</span>
        <span>GST {fmtMoney(q.taxAmount)}</span>
        {q.status === 'PENDING' && assignedApproverName && (
          <span className="font-medium text-[var(--status-warning-fg)]">Awaiting: {assignedApproverName}</span>
        )}
      </div>
      {q.notes && <p className="text-xs text-neutral-500">{q.notes}</p>}
      {q.status === 'REJECTED' && q.rejectionReason && (
        <p className="text-xs text-[var(--status-danger-fg)]">Rejected: {q.rejectionReason}</p>
      )}
    </>
  );
}

function QuotationItemsTable({ items }: { items: QuotationItem[] }) {
  return (
    <table className="w-full text-xs">
      <thead>
        <tr className="border-b border-neutral-100">
          <th className="py-1.5 pr-2 text-left label-th">Description</th>
          <th className="py-1.5 px-2 text-right label-th">Qty</th>
          <th className="py-1.5 px-2 text-right label-th">Unit price</th>
          <th className="py-1.5 pl-2 text-right label-th">Total</th>
        </tr>
      </thead>
      <tbody className="divide-y divide-neutral-100">
        {items.map((it) => (
          <tr key={it.id}>
            <td className="py-1.5 pr-2 text-neutral-600">{it.description}</td>
            <td className="py-1.5 px-2 text-right tabular-nums text-neutral-600">{it.quantity}</td>
            <td className="py-1.5 px-2 text-right tabular-nums text-neutral-600">{fmtMoney(it.unitPrice)}</td>
            <td className="py-1.5 pl-2 text-right tabular-nums text-neutral-600">{fmtMoney(it.totalPrice)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/** Approve / Reject controls for a pending quotation; owns the inline reject-reason state. */
function QuotationDecision({
  quotationRef,
  decisionPending,
  onApprove,
  onReject,
}: Pick<QuotationCardProps, 'decisionPending' | 'onApprove' | 'onReject'> & { quotationRef: string }) {
  const [rejecting, setRejecting] = useState(false);
  const [reason, setReason] = useState('');

  return (
    <div className="space-y-2 pt-1">
      {rejecting ? (
        <div className="flex flex-wrap items-center gap-2">
          <input
            type="text"
            aria-label={`Rejection reason for ${quotationRef}`}
            placeholder="Reason for rejection..."
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            className={`${draftInputCls} flex-1 min-w-[12rem]`}
          />
          <Button
            variant="danger"
            size="sm"
            disabled={!reason.trim() || decisionPending}
            loading={decisionPending}
            onClick={() => onReject(reason.trim())}
          >
            Confirm reject
          </Button>
          <Button variant="outline" size="sm" disabled={decisionPending} onClick={() => { setRejecting(false); setReason(''); }}>
            Cancel
          </Button>
        </div>
      ) : (
        <div className="flex gap-2">
          <Button size="sm" loading={decisionPending} disabled={decisionPending} onClick={onApprove}>
            Approve
          </Button>
          <Button variant="danger" size="sm" disabled={decisionPending} onClick={() => setRejecting(true)}>
            Reject
          </Button>
        </div>
      )}
    </div>
  );
}

/* ------------------------------ quotation card --------------------------- */

export default function QuotationCard({
  quotation,
  assignedApproverName,
  canDecide,
  onApprove,
  onReject,
  decisionPending,
  decisionError,
}: QuotationCardProps) {
  const [expanded, setExpanded] = useState(false);
  const [reviewing, setReviewing] = useState(false);
  const q = quotation;

  return (
    <div className="rounded-xl border border-neutral-200 p-4 space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        <p className="font-semibold text-ink text-sm">{q.quotationRef}</p>
        <StatusBadge status={q.status} size="sm" />
        <span className="ml-auto text-sm font-semibold text-ink tabular-nums">{fmtMoney(q.totalAmount)}</span>
        <Button variant="command" size="sm" onClick={() => setReviewing(true)}>Review</Button>
      </div>
      <QuotationMeta q={q} assignedApproverName={assignedApproverName} />

      {/* Expandable line items */}
      <button
        type="button"
        onClick={() => setExpanded((v) => !v)}
        aria-expanded={expanded}
        className="dashboard-touch text-xs font-medium text-neutral-500 hover:text-ink transition-colors"
      >
        {expanded ? '▾ Hide' : '▸ Show'} {q.items.length} item{q.items.length === 1 ? '' : 's'}
      </button>
      {expanded && <QuotationItemsTable items={q.items} />}

      {/* Approve / Reject for pending quotations */}
      {q.status === 'PENDING' && canDecide && (
        <QuotationDecision
          quotationRef={q.quotationRef}
          decisionPending={decisionPending}
          onApprove={onApprove}
          onReject={onReject}
        />
      )}
      {decisionError && <p className="text-xs text-[var(--status-danger-fg)]">{decisionError}</p>}
      {reviewing && <ReviewDrawer quotationId={q.id} onClose={() => setReviewing(false)} />}
    </div>
  );
}
