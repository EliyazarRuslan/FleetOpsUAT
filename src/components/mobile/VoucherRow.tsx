'use client';

import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { mobileApi, MobileApiError } from '@/lib/mobile/client';
import type { VoucherDto } from '@/lib/mobile/types';
import { formatRelative, formatSgd } from '@/lib/mobile/format';
import Button from '@/components/ui/Button';
import StatusBadge from '@/components/ui/StatusBadge';
import ReasonDialog from '@/components/mobile/ReasonDialog';
import { cn } from '@/lib/utils';

// ── Helpers ────────────────────────────────────────────────────────────────────

function isToday(iso: string | null | undefined): boolean {
  if (!iso) return false;
  const d = new Date(iso);
  const today = new Date();
  return (
    d.getFullYear() === today.getFullYear() &&
    d.getMonth() === today.getMonth() &&
    d.getDate() === today.getDate()
  );
}

function typeBadgeClass(type: string): string {
  switch (type.toUpperCase()) {
    case 'RECOVERY':
      return 'bg-amber-50 text-amber-700 border border-amber-200';
    case 'EXCHANGE':
      return 'bg-sky-50 text-sky-700 border border-sky-200';
    default:
      return 'bg-neutral-100 text-neutral-600 border border-neutral-200';
  }
}

// ── Component ──────────────────────────────────────────────────────────────────

interface VoucherRowProps {
  voucher: VoucherDto;
  /** Active query key(s) to invalidate after a successful mutation. */
  queryKey: readonly unknown[];
  /** Called with an error message when a mutation fails, for snackbar display. */
  onError?: (message: string) => void;
}

/**
 * Voucher row card.
 *
 * Layout mirrors native VoucherRow.kt:
 *  - Top row: monospace ref (left) | type badge + StatusBadge (right)
 *  - Customer name (semibold)
 *  - Amount (large, right-aligned) + valid-until / issued-at line
 *  - Action buttons by status:
 *      ISSUED → Send + Void
 *      SENT   → Redeem + Void
 *      REDEEMED / VOID → read-only timestamp caption
 *
 * VOID requires a reason via ReasonDialog (requireReason). Send and Redeem fire
 * directly. All buttons are disabled while any mutation is in-flight.
 */
export default function VoucherRow({ voucher, queryKey, onError }: VoucherRowProps) {
  const qc = useQueryClient();
  const [voidOpen, setVoidOpen] = useState(false);

  const invalidate = () => qc.invalidateQueries({ queryKey: queryKey as unknown[] });

  // react-doctor-disable-next-line react-doctor/query-mutation-missing-invalidation -- onSuccess calls invalidate(), refreshing the parent list's queryKey prop
  const sendMutation = useMutation({
    mutationFn: () => mobileApi.post(`/api/mobile/vouchers/${voucher.id}/send`),
    onSuccess: () => invalidate(),
    onError: (err) => onError?.(err instanceof MobileApiError ? err.message : 'Failed to send voucher'),
  });

  // react-doctor-disable-next-line react-doctor/query-mutation-missing-invalidation -- onSuccess calls invalidate(), refreshing the parent list's queryKey prop
  const redeemMutation = useMutation({
    mutationFn: () => mobileApi.post(`/api/mobile/vouchers/${voucher.id}/redeem`),
    onSuccess: () => invalidate(),
    onError: (err) => onError?.(err instanceof MobileApiError ? err.message : 'Failed to redeem voucher'),
  });

  // react-doctor-disable-next-line react-doctor/query-mutation-missing-invalidation -- onSuccess calls invalidate(), refreshing the parent list's queryKey prop
  const voidMutation = useMutation({
    mutationFn: (reason: string) =>
      mobileApi.post(`/api/mobile/vouchers/${voucher.id}/void`, { reason }),
    onSuccess: () => {
      setVoidOpen(false);
      invalidate();
    },
    onError: (err) => {
      setVoidOpen(false);
      onError?.(err instanceof MobileApiError ? err.message : 'Failed to void voucher');
    },
  });

  const anyInFlight =
    sendMutation.isPending || redeemMutation.isPending || voidMutation.isPending;

  const status = voucher.status.toUpperCase();
  const isTerminal = status === 'REDEEMED' || status === 'VOID' || status === 'VOIDED';

  return (
    <>
      <div className="card flex flex-col gap-2 p-4">
        {/* Row 1: ref + badges */}
        <div className="flex items-start justify-between gap-2">
          <span className="font-mono text-[11px] tracking-wider text-neutral-500">
            {voucher.ref}
          </span>
          <div className="flex shrink-0 items-center gap-1.5">
            <span
              className={cn(
                'rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase tracking-[0.06em]',
                typeBadgeClass(voucher.type),
              )}
            >
              {voucher.type}
            </span>
            <StatusBadge status={voucher.status} size="sm" />
          </div>
        </div>

        {/* Customer */}
        <p className="text-sm font-semibold text-charcoal leading-snug">
          {voucher.customerName ?? voucher.customerCode ?? '—'}
        </p>

        {/* Amount + dates */}
        <div className="flex items-end justify-between gap-2">
          <div className="text-xs text-neutral-500">
            {voucher.validUntil && (
              <span>
                Valid until{' '}
                {new Date(voucher.validUntil).toLocaleDateString('en-SG', {
                  day: '2-digit',
                  month: 'short',
                  year: 'numeric',
                  timeZone: 'Asia/Singapore',
                })}
              </span>
            )}
            {!voucher.validUntil && (
              <span>Issued {formatRelative(voucher.issuedAt)}</span>
            )}
          </div>
          <span className="text-base font-semibold text-charcoal tabular-nums">
            {formatSgd(voucher.amount)}
          </span>
        </div>

        {/* Action row */}
        <ActionRow
          status={status}
          voucherRef={voucher.ref}
          isTerminal={isTerminal}
          anyInFlight={anyInFlight}
          sendLoading={sendMutation.isPending}
          redeemLoading={redeemMutation.isPending}
          voidLoading={voidMutation.isPending}
          issuedAt={voucher.issuedAt}
          redeemedAt={voucher.redeemedAt}
          onSend={() => sendMutation.mutate()}
          onRedeem={() => redeemMutation.mutate()}
          onVoidClick={() => setVoidOpen(true)}
        />
      </div>

      <ReasonDialog
        key={voidOpen ? 'open' : 'closed'}
        isOpen={voidOpen}
        title={`Void voucher ${voucher.ref}?`}
        confirmLabel="Void"
        requireReason
        submitting={voidMutation.isPending}
        onConfirm={(reason) => voidMutation.mutate(reason)}
        onClose={() => setVoidOpen(false)}
      />
    </>
  );
}

// ── ActionRow ──────────────────────────────────────────────────────────────────

interface ActionRowProps {
  status: string;
  voucherRef: string;
  isTerminal: boolean;
  anyInFlight: boolean;
  sendLoading: boolean;
  redeemLoading: boolean;
  voidLoading: boolean;
  issuedAt: string;
  redeemedAt: string | null | undefined;
  onSend: () => void;
  onRedeem: () => void;
  onVoidClick: () => void;
}

function ActionRow({
  status,
  isTerminal,
  anyInFlight,
  sendLoading,
  redeemLoading,
  voidLoading,
  issuedAt,
  redeemedAt,
  onSend,
  onRedeem,
  onVoidClick,
}: ActionRowProps) {
  if (isTerminal) {
    // Show a terminal timestamp caption — mirrors native ActionRow terminal branch
    const ts = status === 'REDEEMED' ? redeemedAt : null;
    return (
      <p className="text-[11px] text-neutral-400">
        {ts ? `Redeemed ${formatRelative(ts)}` : `Issued ${formatRelative(issuedAt)}`}
      </p>
    );
  }

  return (
    <div className="flex items-center gap-2 pt-1">
      {status === 'ISSUED' && (
        <Button
          variant="command"
          size="compact"
          loading={sendLoading}
          disabled={anyInFlight}
          onClick={onSend}
        >
          Send
        </Button>
      )}
      {status === 'SENT' && (
        <Button
          variant="command"
          size="compact"
          loading={redeemLoading}
          disabled={anyInFlight}
          onClick={onRedeem}
        >
          Redeem
        </Button>
      )}
      {/* Void available on both ISSUED and SENT */}
      <Button
        variant="danger"
        size="compact"
        loading={voidLoading}
        disabled={anyInFlight}
        onClick={onVoidClick}
      >
        Void
      </Button>
    </div>
  );
}
