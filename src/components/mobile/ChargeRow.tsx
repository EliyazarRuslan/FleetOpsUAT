'use client';

import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { cn } from '@/lib/utils';
import StatusBadge from '@/components/ui/StatusBadge';
import Button from '@/components/ui/Button';
import ReasonDialog from '@/components/mobile/ReasonDialog';
import { mobileApi, MobileApiError } from '@/lib/mobile/client';
import { formatSgd } from '@/lib/mobile/format';
import { shortDate } from '@/lib/mobile/voucherHistory';
import type { CustomerChargeDto } from '@/lib/mobile/types';

// ── Category labels (mirrors CustomerChargeUi.kt ChargeCategory.label()) ─────

const CATEGORY_LABELS: Record<string, string> = {
  CLAIM_OWN_DAMAGE: 'Claim · Own Damage',
  CLAIM_THIRD_PARTY: 'Claim · Third Party',
  WORKSHOP_PASSTHROUGH: 'Workshop · Passthrough',
  TOW_PASSTHROUGH: 'Tow · Passthrough',
  MISC: 'Misc',
};

function categoryLabel(raw: string): string {
  return CATEGORY_LABELS[raw.toUpperCase()] ?? raw.replace(/_/g, ' ');
}

/** Raised → sent → paid, only the steps the backend recorded. */
function chargeHistory(c: CustomerChargeDto): string[] {
  const steps: [string, string | null | undefined][] = [
    ['Raised', c.createdAt],
    ['Sent', c.sentAt],
    ['Paid', c.paidAt],
  ];
  return steps.flatMap(([label, at]) => {
    const date = shortDate(at);
    return date ? [`${label} ${date}`] : [];
  });
}

// ── Types ─────────────────────────────────────────────────────────────────────

type ReasonPromptAction = 'waive' | 'dispute';

interface ReasonPromptState {
  action: ReasonPromptAction;
}

interface ChargeRowProps {
  charge: CustomerChargeDto;
  queryKey: unknown[];
  className?: string;
}

// ── Component ─────────────────────────────────────────────────────────────────

/**
 * Customer-charge row card.
 *
 * Mirrors the native Android ChargeRow composable:
 *  - Top row: monospace ref (left) | StatusBadge (right)
 *  - Customer name (semibold title)
 *  - Small uppercase category caption
 *  - Amount (SGD, large semibold)
 *  - createdAt relative time
 *  - Action row driven by status:
 *      DRAFT      → Send / Waive
 *      SENT       → Mark Paid / Waive / Dispute
 *      DISPUTED   → Resend / Waive
 *      PAID/WAIVED → no actions
 */
export default function ChargeRow({ charge, queryKey, className }: ChargeRowProps) {
  const queryClient = useQueryClient();
  const [reasonPrompt, setReasonPrompt] = useState<ReasonPromptState | null>(null);

  function invalidate() {
    void queryClient.invalidateQueries({ queryKey });
  }

  // ── Mutations ────────────────────────────────────────────────────────────

  // react-doctor-disable-next-line react-doctor/query-mutation-missing-invalidation -- onSuccess: invalidate() refreshes the parent list's queryKey prop
  const sendMutation = useMutation<CustomerChargeDto, MobileApiError>({
    mutationFn: () =>
      mobileApi.post<CustomerChargeDto>(`/api/mobile/customer-charges/${charge.id}/send`),
    onSuccess: invalidate,
  });

  // react-doctor-disable-next-line react-doctor/query-mutation-missing-invalidation -- onSuccess: invalidate() refreshes the parent list's queryKey prop
  const paidMutation = useMutation<CustomerChargeDto, MobileApiError>({
    mutationFn: () =>
      mobileApi.post<CustomerChargeDto>(`/api/mobile/customer-charges/${charge.id}/paid`, {
        paidAt: null,
      }),
    onSuccess: invalidate,
  });

  // react-doctor-disable-next-line react-doctor/query-mutation-missing-invalidation -- onSuccess calls invalidate(), refreshing the parent list's queryKey prop
  const waiveMutation = useMutation<CustomerChargeDto, MobileApiError, string>({
    mutationFn: (reason: string) =>
      mobileApi.post<CustomerChargeDto>(`/api/mobile/customer-charges/${charge.id}/waive`, {
        reason,
      }),
    onSuccess: () => {
      setReasonPrompt(null);
      invalidate();
    },
  });

  // react-doctor-disable-next-line react-doctor/query-mutation-missing-invalidation -- onSuccess calls invalidate(), refreshing the parent list's queryKey prop
  const disputeMutation = useMutation<CustomerChargeDto, MobileApiError, string>({
    mutationFn: (reason: string) =>
      mobileApi.post<CustomerChargeDto>(`/api/mobile/customer-charges/${charge.id}/dispute`, {
        reason,
      }),
    onSuccess: () => {
      setReasonPrompt(null);
      invalidate();
    },
  });

  // Any in-flight action blocks all buttons on this row.
  const anyInFlight =
    sendMutation.isPending ||
    paidMutation.isPending ||
    waiveMutation.isPending ||
    disputeMutation.isPending;

  const status = charge.status.toUpperCase();

  // ── ReasonDialog props ────────────────────────────────────────────────────

  const isDialogOpen = reasonPrompt !== null;
  const dialogTitle =
    reasonPrompt?.action === 'waive'
      ? `Waive charge ${charge.ref}?`
      : `Dispute charge ${charge.ref}?`;
  const dialogLabel = reasonPrompt?.action === 'waive' ? 'Waive' : 'Dispute';
  const dialogSubmitting =
    reasonPrompt?.action === 'waive' ? waiveMutation.isPending : disputeMutation.isPending;

  function handleDialogConfirm(reason: string) {
    if (!reasonPrompt) return;
    if (reasonPrompt.action === 'waive') {
      waiveMutation.mutate(reason);
    } else {
      disputeMutation.mutate(reason);
    }
  }

  return (
    <>
      <div
        className={cn(
          'card flex flex-col gap-1.5 px-4 py-3',
          anyInFlight && 'opacity-70',
          className,
        )}
      >
        {/* ── Customer + status ─────────────────────────────────────────── */}
        <div className="flex items-start justify-between gap-2">
          <p className="min-w-0 break-words text-mobile-body font-semibold text-[var(--color-charcoal)]">
            {charge.customerName}
          </p>
          <StatusBadge status={charge.status} size="sm" />
        </div>

        {/* ── Category + reference ─────────────────────────────────────── */}
        <p className="text-mobile-label text-neutral-600">
          {categoryLabel(charge.category)} · <span className="tabular-nums">{charge.ref}</span>
        </p>

        {/* ── Amount ────────────────────────────────────────────────────── */}
        <p className="text-xl font-semibold tabular-nums text-[var(--color-charcoal)]">{formatSgd(charge.amount)}</p>
        {charge.description && <p className="break-words text-mobile-support text-neutral-700">{charge.description}</p>}

        {/* ── History: raised → sent → paid ─────────────────────────────── */}
        <p className="text-mobile-support text-neutral-600">{chargeHistory(charge).join(' → ')}</p>

        {/* ── Action row — visible for non-terminal statuses ───────────── */}
        <ActionRow
          status={status}
          anyInFlight={anyInFlight}
          sendLoading={sendMutation.isPending}
          paidLoading={paidMutation.isPending}
          onSend={() => sendMutation.mutate()}
          onMarkPaid={() => paidMutation.mutate()}
          onWaive={() => setReasonPrompt({ action: 'waive' })}
          onDispute={() => setReasonPrompt({ action: 'dispute' })}
        />

        {/* ── Inline error messages ─────────────────────────────────────── */}
        {sendMutation.isError && (
          <p role="alert" className="rounded-md border border-[var(--color-danger)]/40 bg-[var(--status-danger-bg)] px-3 py-2 text-mobile-support text-[var(--color-danger)]">{sendMutation.error.message}</p>
        )}
        {paidMutation.isError && (
          <p role="alert" className="rounded-md border border-[var(--color-danger)]/40 bg-[var(--status-danger-bg)] px-3 py-2 text-mobile-support text-[var(--color-danger)]">{paidMutation.error.message}</p>
        )}
        {waiveMutation.isError && (
          <p role="alert" className="rounded-md border border-[var(--color-danger)]/40 bg-[var(--status-danger-bg)] px-3 py-2 text-mobile-support text-[var(--color-danger)]">{waiveMutation.error.message}</p>
        )}
        {disputeMutation.isError && (
          <p role="alert" className="rounded-md border border-[var(--color-danger)]/40 bg-[var(--status-danger-bg)] px-3 py-2 text-mobile-support text-[var(--color-danger)]">{disputeMutation.error.message}</p>
        )}
      </div>

      {/* ── Reason dialog (waive / dispute) ──────────────────────────────── */}
      <ReasonDialog
        key={isDialogOpen ? 'open' : 'closed'}
        isOpen={isDialogOpen}
        title={dialogTitle}
        confirmLabel={dialogLabel}
        requireReason
        submitting={dialogSubmitting}
        onConfirm={handleDialogConfirm}
        onClose={() => setReasonPrompt(null)}
      />
    </>
  );
}

// ── ActionRow sub-component ───────────────────────────────────────────────────

interface ActionRowProps {
  status: string;
  anyInFlight: boolean;
  sendLoading: boolean;
  paidLoading: boolean;
  onSend: () => void;
  onMarkPaid: () => void;
  onWaive: () => void;
  onDispute: () => void;
}

function ActionRow({
  status,
  anyInFlight,
  sendLoading,
  paidLoading,
  onSend,
  onMarkPaid,
  onWaive,
  onDispute,
}: ActionRowProps) {
  if (status === 'DRAFT') {
    return (
      <div className="flex gap-2 pt-1">
        <Button
          variant="command"
          size="md"
          loading={sendLoading}
          disabled={anyInFlight}
          onClick={onSend}
        >
          Send
        </Button>
        <Button
          variant="warning"
          size="md"
          disabled={anyInFlight}
          onClick={onWaive}
        >
          Waive
        </Button>
      </div>
    );
  }

  if (status === 'SENT') {
    return (
      <div className="flex flex-wrap gap-2 pt-1">
        <Button
          variant="command"
          size="md"
          loading={paidLoading}
          disabled={anyInFlight}
          onClick={onMarkPaid}
        >
          Mark paid
        </Button>
        <Button
          variant="warning"
          size="md"
          disabled={anyInFlight}
          onClick={onWaive}
        >
          Waive
        </Button>
        <Button
          variant="danger"
          size="md"
          disabled={anyInFlight}
          onClick={onDispute}
        >
          Dispute
        </Button>
      </div>
    );
  }

  if (status === 'DISPUTED') {
    return (
      <div className="flex gap-2 pt-1">
        <Button
          variant="command"
          size="md"
          loading={sendLoading}
          disabled={anyInFlight}
          onClick={onSend}
        >
          Resend
        </Button>
        <Button
          variant="warning"
          size="md"
          disabled={anyInFlight}
          onClick={onWaive}
        >
          Waive
        </Button>
      </div>
    );
  }

  // PAID / WAIVED — no actions
  return null;
}
