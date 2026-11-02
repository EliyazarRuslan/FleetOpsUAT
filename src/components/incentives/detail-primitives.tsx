'use client';

import StatusBadge from '@/components/ui/StatusBadge';
import Button from '@/components/ui/Button';

/* ------------------------------------------------------------------ *
 * Shared building blocks for the runner (CCR) and breakdown (SRT)
 * claim detail views — section shell, label/value cell, approval footer.
 * ------------------------------------------------------------------ */

export function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="rounded-xl border border-neutral-100 bg-surface-raised p-4">
      <h4 className="label-section">{title}</h4>
      <div className="mt-3">{children}</div>
    </section>
  );
}

export function Info({ label, value, span }: { label: string; value: string; span?: number }) {
  return (
    <div className={span === 2 ? 'col-span-2' : ''}>
      <div className="text-3xs font-semibold uppercase tracking-section text-neutral-400">{label}</div>
      <div className="text-sm text-neutral-700">{value}</div>
    </div>
  );
}

const NOT_PERMITTED = 'Not permitted for your role';

export function ApprovalFooter({
  status,
  rejectionReason,
  working,
  canDo,
  rejectAction,
  approveAction,
  rejectAriaLabel,
  approveAriaLabel,
  onApprove,
  onReject,
}: {
  status: string;
  rejectionReason: string | null;
  working: boolean;
  canDo: (action: string) => boolean;
  rejectAction: string;
  approveAction: string;
  rejectAriaLabel: string;
  approveAriaLabel: string;
  onApprove: () => void;
  onReject: () => void;
}) {
  if (status === 'PENDING') {
    return (
      <div className="flex justify-end gap-2 border-t border-neutral-100 pt-4">
        <Button
          variant="outline"
          onClick={onReject}
          disabled={working || !canDo(rejectAction)}
          title={canDo(rejectAction) ? undefined : NOT_PERMITTED}
          aria-label={rejectAriaLabel}
        >
          Reject
        </Button>
        <Button
          variant="accent"
          onClick={onApprove}
          loading={working}
          disabled={working || !canDo(approveAction)}
          title={canDo(approveAction) ? undefined : NOT_PERMITTED}
          aria-label={approveAriaLabel}
        >
          Approve
        </Button>
      </div>
    );
  }
  return (
    <div className="rounded-xl border border-neutral-200 bg-neutral-50 px-4 py-3 text-sm">
      <StatusBadge status={status} />
      {rejectionReason && (
        <p className="mt-2 text-xs text-[var(--status-danger-fg)]">
          <span className="font-semibold">Reason:</span> {rejectionReason}
        </p>
      )}
    </div>
  );
}
