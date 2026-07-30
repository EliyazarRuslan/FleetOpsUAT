'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import Button from '@/components/ui/Button';
import Input from '@/components/ui/Input';
import StatusBadge from '@/components/ui/StatusBadge';
import { toast } from '@/components/ui/Toast';
import { formatDate } from '@/lib/utils';
import { useModulePermissions } from '@/hooks/useModulePermissions';
import { STATUS_TONE, type CustomerClaimDto } from './claimTypes';
import { postJson, type PromoteResponse } from './claimApi';

/* ------------------------------------------------------------------ *
 * Status-specific action panel — approve/reject/promote flows plus the
 * terminal-state summaries. Owns the review form state and mutations.
 * ------------------------------------------------------------------ */

export default function ClaimActionPanel({
  claim,
  onClose,
  onMutated,
}: {
  claim: CustomerClaimDto;
  onClose: () => void;
  onMutated: () => void;
}) {
  const queryClient = useQueryClient();
  const { canDo, canEdit } = useModulePermissions('customer-charges');

  // Approve form state
  const [customerCode, setCustomerCode] = useState(claim.customerCode ?? '');
  const [customerName, setCustomerName] = useState(claim.customerName ?? '');
  const [amountOverride, setAmountOverride] = useState('');

  // Reject flow state
  const [rejecting, setRejecting] = useState(false);
  const [rejectReason, setRejectReason] = useState('');

  // react-doctor-disable-next-line react-doctor/query-mutation-missing-invalidation -- onSuccess calls onMutated(), which invalidates ['customer-claims'] and refetches the open claim
  const approve = useMutation({
    mutationFn: () => {
      const trimmedOverride = amountOverride.trim();
      const parsedOverride = trimmedOverride === '' ? undefined : Number(trimmedOverride);
      return postJson(`/api/customer-claims/${claim.id}/approve`, {
        customerCode: customerCode.trim(),
        customerName: customerName.trim(),
        ...(parsedOverride != null && !Number.isNaN(parsedOverride)
          ? { amount: parsedOverride }
          : {}),
      });
    },
    onSuccess: () => {
      toast.success(`${claim.claimRef} approved`);
      onMutated();
    },
    onError: (err: unknown) => {
      toast.error(err instanceof Error ? err.message : 'Approve failed');
    },
  });

  // react-doctor-disable-next-line react-doctor/query-mutation-missing-invalidation -- onSuccess calls onMutated(), which invalidates ['customer-claims'] and refetches the open claim
  const reject = useMutation({
    mutationFn: () =>
      postJson(`/api/customer-claims/${claim.id}/reject`, { reason: rejectReason.trim() }),
    onSuccess: () => {
      toast.success(`${claim.claimRef} rejected`);
      setRejecting(false);
      setRejectReason('');
      onMutated();
    },
    onError: (err: unknown) => {
      toast.error(err instanceof Error ? err.message : 'Reject failed');
    },
  });

  const promote = useMutation<PromoteResponse>({
    mutationFn: () => postJson<PromoteResponse>(`/api/customer-claims/${claim.id}/promote`, {}),
    onSuccess: (res) => {
      toast.success(`${claim.claimRef} promoted to charge`);
      void queryClient.invalidateQueries({ queryKey: ['customer-charges'] });
      onMutated();
      void res;
    },
    onError: (err: unknown) => {
      toast.error(err instanceof Error ? err.message : 'Promote failed');
    },
  });

  const busy = approve.isPending || reject.isPending || promote.isPending;
  const overrideValue = amountOverride.trim();
  const overrideInvalid =
    overrideValue !== '' && (Number.isNaN(Number(overrideValue)) || Number(overrideValue) < 0);
  const canApprove =
    customerCode.trim().length > 0 && customerName.trim().length > 0 && !overrideInvalid;

  const promotedChargeId = promote.data?.data?.chargeId ?? claim.chargeId;

  return (
    <>
      {claim.status === 'SUBMITTED' && !rejecting && (
        <section className="rounded-xl border border-[var(--color-warm-border)] bg-[#FDFBF8] p-4">
          <h4 className="label-section">Review</h4>
          <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Input
              label="Customer code"
              required
              value={customerCode}
              onChange={(e) => setCustomerCode(e.target.value)}
              placeholder="e.g. ACME01"
              disabled={busy}
            />
            <Input
              label="Customer name"
              required
              value={customerName}
              onChange={(e) => setCustomerName(e.target.value)}
              placeholder="e.g. Acme Logistics"
              disabled={busy}
            />
            <Input
              label="Amount override"
              type="number"
              min={0}
              step="0.01"
              inputMode="decimal"
              value={amountOverride}
              onChange={(e) => setAmountOverride(e.target.value)}
              placeholder={String(Number(claim.amount))}
              hint="Optional — leave blank to bill the submitted amount."
              error={overrideInvalid ? 'Enter a valid non-negative amount.' : undefined}
              disabled={busy || !canEdit('claimAmountOverride')}
              title={canEdit('claimAmountOverride') ? undefined : 'Not permitted for your role'}
              className="sm:col-span-2"
            />
          </div>
          <div className="mt-4 flex justify-end gap-2 border-t border-neutral-100 pt-4">
            <Button
              variant="outline"
              onClick={() => setRejecting(true)}
              disabled={busy || !canDo('claim-reject')}
              title={canDo('claim-reject') ? undefined : 'Not permitted for your role'}
              aria-label={`Reject claim ${claim.claimRef}`}
            >
              Reject
            </Button>
            <Button
              variant="accent"
              onClick={() => approve.mutate()}
              loading={approve.isPending}
              disabled={busy || !canApprove || !canDo('claim-approve')}
              title={canDo('claim-approve') ? undefined : 'Not permitted for your role'}
              aria-label={`Approve claim ${claim.claimRef}`}
            >
              Approve
            </Button>
          </div>
        </section>
      )}

      {claim.status === 'SUBMITTED' && rejecting && (
        <section className="rounded-xl border border-red-200 bg-red-50/50 p-4">
          <h4 className="label-section text-red-700">Reject claim</h4>
          <p className="mt-1 text-sm text-neutral-600">
            Provide a reason. This is shown to the claimant and is a terminal status.
          </p>
          <label htmlFor="claim-reject-reason" className="sr-only">
            Rejection reason
          </label>
          <textarea
            id="claim-reject-reason"
            value={rejectReason}
            onChange={(e) => setRejectReason(e.target.value)}
            rows={4}
            maxLength={500}
            placeholder="e.g. Receipt photo unclear — please resubmit."
            disabled={reject.isPending}
            className="mt-3 w-full resize-y rounded-lg border border-neutral-200 bg-white p-3 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-charcoal focus-visible:ring-offset-1"
          />
          <div className="mt-3 flex justify-end gap-2">
            <Button
              variant="outline"
              onClick={() => {
                setRejecting(false);
                setRejectReason('');
              }}
              disabled={reject.isPending}
            >
              Cancel
            </Button>
            <Button
              variant="accent"
              onClick={() => reject.mutate()}
              loading={reject.isPending}
              disabled={reject.isPending || rejectReason.trim().length === 0 || !canDo('claim-reject')}
              title={canDo('claim-reject') ? undefined : 'Not permitted for your role'}
              className="bg-red-600 text-white hover:bg-red-700"
              aria-label={`Confirm rejection of claim ${claim.claimRef}`}
            >
              Reject claim
            </Button>
          </div>
        </section>
      )}

      {claim.status === 'APPROVED' && (
        <section className="rounded-xl border border-emerald-200 bg-emerald-50/50 p-4">
          <h4 className="label-section text-emerald-700">Approved</h4>
          <p className="mt-1 text-sm text-neutral-600">
            Approved for {claim.customerName ?? 'customer'}
            {claim.customerCode ? ` (${claim.customerCode})` : ''}. Promote it to a billable
            customer charge.
          </p>
          {promotedChargeId ? (
            <div className="mt-3 flex flex-wrap items-center gap-2 text-sm">
              <span className="text-neutral-600">Charge created:</span>
              <span className="font-mono font-semibold text-neutral-800">{promotedChargeId}</span>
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
                onClick={() => promote.mutate()}
                loading={promote.isPending}
                disabled={busy || !canDo('claim-promote')}
                title={canDo('claim-promote') ? undefined : 'Not permitted for your role'}
                aria-label={`Promote claim ${claim.claimRef} to a customer charge`}
              >
                Promote to Charge
              </Button>
            </div>
          )}
        </section>
      )}

      {(claim.status === 'BILLED' || claim.status === 'REJECTED') && (
        <section className="rounded-xl border border-neutral-200 bg-neutral-50 p-4 text-sm">
          <div className="flex items-center gap-2">
            <StatusBadge status={claim.status} tone={STATUS_TONE[claim.status]} />
            {claim.reviewedAt && (
              <span className="text-xs text-neutral-500">
                Reviewed {formatDate(claim.reviewedAt)}
              </span>
            )}
          </div>
          {claim.status === 'REJECTED' && claim.rejectionReason && (
            <p className="mt-2 text-xs text-red-700">
              <span className="font-semibold">Reason:</span> {claim.rejectionReason}
            </p>
          )}
          {claim.status === 'BILLED' && claim.chargeId && (
            <div className="mt-2 flex flex-wrap items-center gap-2">
              <span className="text-neutral-600">Charge:</span>
              <span className="font-mono font-semibold text-neutral-800">{claim.chargeId}</span>
              <Link
                href="/customer-charges"
                className="font-medium text-[var(--color-primary-dark)] underline-offset-2 hover:underline"
              >
                View in Customer Charges
              </Link>
            </div>
          )}
        </section>
      )}

      <div className="flex justify-end border-t border-neutral-100 pt-4">
        <Button variant="ghost" onClick={onClose} disabled={busy}>
          Close
        </Button>
      </div>
    </>
  );
}
