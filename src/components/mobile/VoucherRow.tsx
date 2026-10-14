'use client';

import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { mobileApi, MobileApiError } from '@/lib/mobile/client';
import type { VoucherDto } from '@/lib/mobile/types';
import { formatSgd } from '@/lib/mobile/format';
import { shortDate, voucherHistory } from '@/lib/mobile/voucherHistory';
import Button from '@/components/ui/Button';
import StatusBadge from '@/components/ui/StatusBadge';
import ReasonDialog from '@/components/mobile/ReasonDialog';
import type { StatusTone } from '@/components/ui/StatusBadge';

// ── Helpers ────────────────────────────────────────────────────────────────────

/** Type in words — recovery and exchange vouchers are customer entitlements. */
const TYPE_LABEL: Record<string, string> = { RECOVERY: 'Recovery voucher', EXCHANGE: 'Exchange voucher' };

function typeTone(type: string): StatusTone {
  switch (type.toUpperCase()) {
    case 'RECOVERY':
      return 'warning';
    case 'EXCHANGE':
      return 'info';
    default:
      return 'neutral';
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
      <div className="card flex flex-col gap-2 px-4 py-3">
        {/* Row 1: type + status */}
        <div className="flex items-start justify-between gap-2">
          <StatusBadge tone={typeTone(voucher.type)} size="sm">
            {TYPE_LABEL[voucher.type.toUpperCase()] ?? voucher.type}
          </StatusBadge>
          <StatusBadge status={voucher.status} size="sm" />
        </div>

        {/* Customer + vehicle */}
        <div>
          <p className="break-words text-mobile-body font-semibold leading-snug text-charcoal">
            {voucher.customerName ?? voucher.customerCode ?? 'Customer not recorded'}
          </p>
          <p className="text-mobile-label tabular-nums text-neutral-600">
            {[voucher.ref, voucher.vehicleNumber].filter(Boolean).join(' · ')}
          </p>
        </div>

        {/* Amount + validity */}
        <div className="flex flex-wrap items-end justify-between gap-2">
          <span className="text-xl font-semibold tabular-nums text-charcoal">{formatSgd(voucher.amount)}</span>
          {voucher.validUntil && (
            <span className="text-mobile-support text-neutral-600">Valid until {shortDate(voucher.validUntil)}</span>
          )}
        </div>

        {/* History */}
        <p className="text-mobile-support text-neutral-700">{voucherHistory(voucher).join(' → ')}</p>

        {/* Action row */}
        <ActionRow
          status={status}
          voucherRef={voucher.ref}
          isTerminal={isTerminal}
          anyInFlight={anyInFlight}
          sendLoading={sendMutation.isPending}
          redeemLoading={redeemMutation.isPending}
          voidLoading={voidMutation.isPending}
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
  onSend,
  onRedeem,
  onVoidClick,
}: ActionRowProps) {
  // Redeemed / void: the history line above is the record — no actions.
  if (isTerminal) return null;

  return (
    <div className="flex flex-wrap items-center gap-2 pt-1">
      {status === 'ISSUED' && (
        <Button
          variant="command"
          size="md"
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
          size="md"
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
        size="md"
        loading={voidLoading}
        disabled={anyInFlight}
        onClick={onVoidClick}
      >
        Void
      </Button>
    </div>
  );
}
