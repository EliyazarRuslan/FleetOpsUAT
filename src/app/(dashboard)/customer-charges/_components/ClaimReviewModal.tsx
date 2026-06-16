'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import Dialog from '@/components/ui/Dialog';
import Button from '@/components/ui/Button';
import Input from '@/components/ui/Input';
import StatusBadge from '@/components/ui/StatusBadge';
import Spinner from '@/components/ui/spinner';
import { toast } from '@/components/ui/Toast';
import { formatCurrency, formatDate } from '@/lib/utils';
import {
  CATEGORY_TONE,
  STATUS_TONE,
  humanizeCategory,
  type CustomerClaimDto,
  type ClaimPhotoDto,
} from './claimTypes';

interface ClaimReviewModalProps {
  /** When non-null the modal is open and fetches the claim by id. */
  claimId: string | null;
  onClose: () => void;
}

interface ClaimResponse {
  success: boolean;
  data?: CustomerClaimDto;
  error?: string;
}

interface PromoteResponse {
  success: boolean;
  data?: { chargeId: string };
  error?: string;
}

async function postJson<T>(url: string, body: unknown): Promise<T> {
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body ?? {}),
  });
  let json: T & { success?: boolean; error?: string };
  try {
    json = (await res.json()) as T & { success?: boolean; error?: string };
  } catch {
    throw new Error(`HTTP ${res.status}`);
  }
  if (!res.ok || json.success === false) {
    throw new Error(json.error || `HTTP ${res.status}`);
  }
  return json;
}

export default function ClaimReviewModal({ claimId, onClose }: ClaimReviewModalProps) {
  const queryClient = useQueryClient();
  const isOpen = claimId !== null;

  const { data, isPending, isError, error, refetch } = useQuery<ClaimResponse>({
    queryKey: ['customer-claim', claimId],
    enabled: isOpen,
    queryFn: async () => {
      const res = await fetch(`/api/customer-claims/${claimId}`);
      let json: ClaimResponse;
      try {
        json = (await res.json()) as ClaimResponse;
      } catch {
        throw new Error(`HTTP ${res.status}`);
      }
      if (!res.ok || !json.success) {
        throw new Error(json.error || `HTTP ${res.status}`);
      }
      return json;
    },
    refetchOnWindowFocus: false,
  });

  const claim = data?.data;

  const headerNode = (
    <div className="min-w-0">
      <h2 className="truncate text-base font-semibold text-neutral-900">
        {claim ? `Claim ${claim.claimRef}` : 'Field claim'}
      </h2>
      {claim && (
        <p className="mt-0.5 truncate text-xs text-neutral-500">
          {humanizeCategory(claim.category)} · {formatCurrency(Number(claim.amount))}
        </p>
      )}
    </div>
  );

  return (
    <Dialog
      isOpen={isOpen}
      onClose={onClose}
      variant="modal"
      size="lg"
      blockBackdropClose
      header={headerNode}
    >
      <div className="px-6 py-5">
        {isPending ? (
          <div className="flex items-center justify-center gap-3 py-16 text-sm text-neutral-500">
            <Spinner size="sm" />
            Loading claim…
          </div>
        ) : isError || !claim ? (
          <div
            role="alert"
            className="flex flex-col items-center gap-3 rounded-xl border border-red-100 bg-red-50/60 px-6 py-10 text-center"
          >
            <p className="text-sm font-semibold text-charcoal">Failed to load claim</p>
            <p className="text-xs text-neutral-500">
              {error instanceof Error ? error.message : 'The claim could not be retrieved.'}
            </p>
            <Button variant="outline" size="sm" onClick={() => void refetch()}>
              Retry
            </Button>
          </div>
        ) : (
          <ClaimBody
            claim={claim}
            onClose={onClose}
            onMutated={() => {
              void queryClient.invalidateQueries({ queryKey: ['customer-claims'] });
              void refetch();
            }}
          />
        )}
      </div>
    </Dialog>
  );
}

/* ------------------------------------------------------------------ *
 * Claim body — details, gallery, and the status-specific action panel
 * ------------------------------------------------------------------ */

function ClaimBody({
  claim,
  onClose,
  onMutated,
}: {
  claim: CustomerClaimDto;
  onClose: () => void;
  onMutated: () => void;
}) {
  const queryClient = useQueryClient();

  // Approve form state
  const [customerCode, setCustomerCode] = useState(claim.customerCode ?? '');
  const [customerName, setCustomerName] = useState(claim.customerName ?? '');
  const [amountOverride, setAmountOverride] = useState('');

  // Reject flow state
  const [rejecting, setRejecting] = useState(false);
  const [rejectReason, setRejectReason] = useState('');

  // Lightbox state
  const [lightbox, setLightbox] = useState<ClaimPhotoDto | null>(null);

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
    <div className="space-y-5">
      {/* Detail grid */}
      <div className="flex flex-wrap items-center gap-2">
        <StatusBadge status={claim.status} tone={STATUS_TONE[claim.status]} />
        <StatusBadge tone={CATEGORY_TONE[claim.category]} size="sm">
          {humanizeCategory(claim.category)}
        </StatusBadge>
      </div>

      <div className="grid grid-cols-2 gap-3 text-sm">
        <Info label="Amount" value={formatCurrency(Number(claim.amount))} mono />
        <Info label="Submitted" value={formatDate(claim.createdAt)} />
        <Info label="Claimant" value={claim.claimantName ?? '—'} />
        <Info label="Claimant email" value={claim.claimantEmail ?? '—'} />
        <Info label="Vehicle" value={claim.vehicleId ?? '—'} mono />
        <Info label="Job" value={claim.jobId ?? '—'} mono />
        <Info label="Customer code" value={claim.customerCode ?? '—'} mono />
        <Info label="Customer name" value={claim.customerName ?? '—'} />
      </div>

      {claim.description && (
        <div>
          <div className="label-section text-neutral-500">Description</div>
          <p className="mt-1 whitespace-pre-wrap text-sm text-neutral-700">{claim.description}</p>
        </div>
      )}

      {/* Photo gallery */}
      <section className="rounded-xl border border-neutral-100 bg-white p-4">
        <h4 className="label-section">Photos ({claim.photos.length})</h4>
        {claim.photos.length === 0 ? (
          <p className="mt-3 text-sm text-neutral-400">No photos attached.</p>
        ) : (
          <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-3">
            {claim.photos.map((photo) => (
              <button
                key={photo.id}
                type="button"
                onClick={() => setLightbox(photo)}
                className="group block overflow-hidden rounded-lg border border-neutral-200 transition-shadow hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-primary)] focus-visible:ring-offset-2"
                aria-label={`Enlarge claim photo ${photo.id}`}
              >
                {/* eslint-disable-next-line @next/next/no-img-element -- runtime-uploaded claim photo served by an authenticated API URL; next/image optimization not applicable */}
                <img
                  src={photo.url}
                  alt={`Claim ${claim.claimRef} photo`}
                  className="aspect-square w-full object-cover transition-transform duration-200 group-hover:scale-[1.03]"
                  loading="lazy"
                />
              </button>
            ))}
          </div>
        )}
      </section>

      {/* Status-specific action panel */}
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
              disabled={busy}
              className="sm:col-span-2"
            />
          </div>
          <div className="mt-4 flex justify-end gap-2 border-t border-neutral-100 pt-4">
            <Button
              variant="outline"
              onClick={() => setRejecting(true)}
              disabled={busy}
              aria-label={`Reject claim ${claim.claimRef}`}
            >
              Reject
            </Button>
            <Button
              variant="accent"
              onClick={() => approve.mutate()}
              loading={approve.isPending}
              disabled={busy || !canApprove}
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
              disabled={reject.isPending || rejectReason.trim().length === 0}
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
                disabled={busy}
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

      {/* Lightbox */}
      <Dialog
        isOpen={lightbox !== null}
        onClose={() => setLightbox(null)}
        variant="modal"
        size="xl"
        ariaLabel="Enlarged claim photo"
      >
        {lightbox && (
          <div className="flex items-center justify-center bg-neutral-900 p-2">
            {/* eslint-disable-next-line @next/next/no-img-element -- runtime-uploaded claim photo served by an authenticated API URL; next/image optimization not applicable */}
            <img
              src={lightbox.url}
              alt={`Claim ${claim.claimRef} photo enlarged`}
              className="max-h-[80dvh] w-auto max-w-full rounded-lg object-contain"
            />
          </div>
        )}
      </Dialog>
    </div>
  );
}

function Info({ label, value, mono }: { label: string; value: string; mono?: boolean }) {
  return (
    <div>
      <div className="text-[10px] font-semibold uppercase tracking-section text-neutral-400">
        {label}
      </div>
      <div className={`text-sm text-neutral-700 ${mono ? 'font-mono' : ''}`}>{value}</div>
    </div>
  );
}
