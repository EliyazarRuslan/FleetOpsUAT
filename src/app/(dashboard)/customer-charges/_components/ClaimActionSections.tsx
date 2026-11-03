'use client';

import Link from 'next/link';
import Button from '@/components/ui/Button';
import Input from '@/components/ui/Input';
import Textarea from '@/components/ui/textarea';
import LookupCombobox from '@/components/ui/form/LookupCombobox';
import StatusBadge from '@/components/ui/StatusBadge';
import { formatDate } from '@/lib/utils';
import type { CustomerClaimDto } from './claimTypes';
import { isOverrideInvalid } from './claimAction.helpers';

/* ------------------------------------------------------------------ *
 * Status-specific panels for ClaimActionPanel. Form state and mutations
 * stay in the parent; these render one status branch each.
 * ------------------------------------------------------------------ */

const NOT_PERMITTED = 'Not permitted for your role';

type CanDo = (action: string) => boolean;

/* ----------------------------- SUBMITTED: review ----------------------------- */

export function ReviewSection({
  claim,
  customerCode,
  customerName,
  amountOverride,
  busy,
  approving,
  canDo,
  canEdit,
  onCustomerCode,
  onCustomerName,
  onAmountOverride,
  onReject,
  onApprove,
}: {
  claim: CustomerClaimDto;
  customerCode: string;
  customerName: string;
  amountOverride: string;
  busy: boolean;
  approving: boolean;
  canDo: CanDo;
  canEdit: (field: string) => boolean;
  onCustomerCode: (v: string) => void;
  onCustomerName: (v: string) => void;
  onAmountOverride: (v: string) => void;
  onReject: () => void;
  onApprove: () => void;
}) {
  const overrideInvalid = isOverrideInvalid(amountOverride);
  const canApprove =
    customerCode.trim().length > 0 && customerName.trim().length > 0 && !overrideInvalid;

  return (
    <section className="rounded-xl border border-[var(--color-warm-border)] bg-[var(--color-muted-bg)] p-4">
      <h4 className="label-section">Review</h4>
      <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
        <LookupCombobox
          kind="customer"
          id="claim-customer-name"
          label="Customer name"
          required
          value={customerName}
          onChange={(name, option) => {
            onCustomerName(name);
            if (option?.hint) onCustomerCode(option.hint);
          }}
          placeholder="Search customers"
          disabled={busy}
        />
        <Input
          label="Customer code"
          required
          value={customerCode}
          onChange={(e) => onCustomerCode(e.target.value)}
          placeholder="e.g. ACME01"
          hint="Filled from the customer list; edit if needed."
          disabled={busy}
        />
        <Input
          label="Amount override"
          type="number"
          min={0}
          step="0.01"
          inputMode="decimal"
          value={amountOverride}
          onChange={(e) => onAmountOverride(e.target.value)}
          placeholder={String(Number(claim.amount))}
          hint="Optional — leave blank to bill the submitted amount."
          error={overrideInvalid ? 'Enter a valid non-negative amount.' : undefined}
          disabled={busy || !canEdit('claimAmountOverride')}
          title={canEdit('claimAmountOverride') ? undefined : NOT_PERMITTED}
          className="sm:col-span-2"
        />
      </div>
      <div className="mt-4 flex justify-end gap-2 border-t border-neutral-100 pt-4">
        <Button
          variant="outline"
          onClick={onReject}
          disabled={busy || !canDo('claim-reject')}
          title={canDo('claim-reject') ? undefined : NOT_PERMITTED}
          aria-label={`Reject claim ${claim.claimRef}`}
        >
          Reject
        </Button>
        <Button
          variant="accent"
          onClick={onApprove}
          loading={approving}
          disabled={busy || !canApprove || !canDo('claim-approve')}
          title={canDo('claim-approve') ? undefined : NOT_PERMITTED}
          aria-label={`Approve claim ${claim.claimRef}`}
        >
          Approve
        </Button>
      </div>
    </section>
  );
}

/* ----------------------------- SUBMITTED: reject ----------------------------- */

export function RejectSection({
  claim,
  rejectReason,
  pending,
  canDo,
  onReason,
  onCancel,
  onConfirm,
}: {
  claim: CustomerClaimDto;
  rejectReason: string;
  pending: boolean;
  canDo: CanDo;
  onReason: (v: string) => void;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  return (
    <section className="rounded-xl border border-[var(--status-danger-border)] bg-[var(--status-danger-bg)]/50 p-4">
      <h4 className="label-section text-[var(--status-danger-fg)]">Reject claim</h4>
      <p className="mt-1 text-sm text-neutral-600">
        Provide a reason. This is shown to the claimant and is a terminal status.
      </p>
      <Textarea
        id="claim-reject-reason"
        label="Rejection reason"
        required
        value={rejectReason}
        onChange={(e) => onReason(e.target.value)}
        rows={4}
        maxLength={500}
        placeholder="e.g. Receipt photo unclear — please resubmit."
        disabled={pending}
        className="mt-3"
      />
      <div className="mt-3 flex justify-end gap-2">
        <Button variant="outline" onClick={onCancel} disabled={pending}>
          Cancel
        </Button>
        <Button
          variant="accent"
          onClick={onConfirm}
          loading={pending}
          disabled={pending || rejectReason.trim().length === 0 || !canDo('claim-reject')}
          title={canDo('claim-reject') ? undefined : NOT_PERMITTED}
          className="bg-red-600 text-white hover:bg-red-700"
          aria-label={`Confirm rejection of claim ${claim.claimRef}`}
        >
          Reject claim
        </Button>
      </div>
    </section>
  );
}

/* ----------------------------- APPROVED ----------------------------- */

export function ApprovedSection({
  claim,
  promotedChargeId,
  busy,
  promoting,
  canDo,
  onPromote,
}: {
  claim: CustomerClaimDto;
  promotedChargeId: string | null | undefined;
  busy: boolean;
  promoting: boolean;
  canDo: CanDo;
  onPromote: () => void;
}) {
  return (
    <section className="chip-success rounded-xl p-4">
      <h4 className="label-section text-[var(--status-success-fg)]">Approved</h4>
      <p className="mt-1 text-sm text-neutral-600">
        Approved for {claim.customerName ?? 'customer'}
        {claim.customerCode ? ` (${claim.customerCode})` : ''}. Promote it to a billable
        customer charge.
      </p>
      {promotedChargeId ? (
        <div className="mt-3 flex flex-wrap items-center gap-2 text-sm">
          <span className="text-neutral-600">Charge created:</span>
          <span className="font-semibold tabular-nums text-ink">{promotedChargeId}</span>
          <Link
            href="/customer-charges"
            className="font-medium text-[var(--color-primary-dark)] underline-offset-2 hover:underline"
          >
            View in Customer Charges
          </Link>
        </div>
      ) : (
        <div className="mt-4 flex justify-end border-t border-neutral-100 pt-4">
          <Button
            variant="accent"
            onClick={onPromote}
            loading={promoting}
            disabled={busy || !canDo('claim-promote')}
            title={canDo('claim-promote') ? undefined : NOT_PERMITTED}
            aria-label={`Promote claim ${claim.claimRef} to a customer charge`}
          >
            Promote to charge
          </Button>
        </div>
      )}
    </section>
  );
}

/* ----------------------------- BILLED / REJECTED ----------------------------- */

export function TerminalSection({ claim }: { claim: CustomerClaimDto }) {
  return (
    <section className="rounded-xl border border-neutral-200 bg-neutral-50 p-4 text-sm">
      <div className="flex items-center gap-2">
        <StatusBadge status={claim.status} />
        {claim.reviewedAt && (
          <span className="text-xs text-neutral-500">
            Reviewed {formatDate(claim.reviewedAt)}
          </span>
        )}
      </div>
      {claim.status === 'REJECTED' && claim.rejectionReason && (
        <p className="mt-2 text-xs text-[var(--status-danger-fg)]">
          <span className="font-semibold">Reason:</span> {claim.rejectionReason}
        </p>
      )}
      {claim.status === 'BILLED' && claim.chargeId && (
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <span className="text-neutral-600">Charge:</span>
          <span className="font-semibold tabular-nums text-ink">{claim.chargeId}</span>
          <Link
            href="/customer-charges"
            className="font-medium text-[var(--color-primary-dark)] underline-offset-2 hover:underline"
          >
            View in Customer Charges
          </Link>
        </div>
      )}
    </section>
  );
}
