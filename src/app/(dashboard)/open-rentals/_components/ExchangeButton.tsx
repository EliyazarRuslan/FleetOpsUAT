'use client';

import { useLockBodyScroll } from '@/hooks/useLockBodyScroll';
import { useFocusTrap } from '@/hooks/useFocusTrap';
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useQueryClient } from '@tanstack/react-query';
import Button from '@/components/ui/Button';
import { toast } from '@/components/ui/Toast';

/**
 * ExchangeButton — Module D self-contained widget for the Open Rentals page.
 *
 * A trigger button that opens a dialog to swap a customer's vehicle for
 * another (outgoing → incoming), capturing mileage, fuel, reason, and an
 * optional exchange voucher, then POSTs /api/rentals/exchange.
 *
 * Self-contained on purpose: agent-rental-web owns page.tsx, so this mounts via
 * a single import line (see the agent report) without touching that file.
 */

interface ExchangeButtonProps {
  /** Optional pre-fill for the outgoing (customer's current) vehicle. */
  defaultOutgoingVehicle?: string | null;
  /** Optional pre-fill for the customer code. */
  defaultCustomerCode?: string | null;
  /** Optional pre-fill for the customer name. */
  defaultCustomerName?: string | null;
  /** Forwarded to the trigger Button. */
  size?: 'compact' | 'sm' | 'md' | 'lg';
  className?: string;
  /** Access Control v2 gate — disables the trigger when the caller lacks the action. */
  disabled?: boolean;
}

interface ExchangeResponse {
  success: boolean;
  data?: { exchangeRef: string; voucherRef?: string };
  error?: string;
}

const FUEL_LEVELS = ['Full', '3/4', '1/2', '1/4', 'Empty'] as const;

export default function ExchangeButton({
  defaultOutgoingVehicle,
  defaultCustomerCode,
  defaultCustomerName,
  size = 'sm',
  className,
  disabled = false,
}: ExchangeButtonProps) {
  const [open, setOpen] = useState(false);
  useLockBodyScroll(open);

  return (
    <>
      <Button
        variant="command"
        size={size}
        className={className}
        onClick={() => setOpen(true)}
        disabled={disabled}
        title={disabled ? 'Not permitted for your role' : undefined}
      >
        Exchange Vehicle
      </Button>
      {open && (
        <ExchangeDialog
          defaultOutgoingVehicle={defaultOutgoingVehicle ?? ''}
          defaultCustomerCode={defaultCustomerCode ?? ''}
          defaultCustomerName={defaultCustomerName ?? ''}
          onClose={() => setOpen(false)}
        />
      )}
    </>
  );
}

interface ExchangeDialogProps {
  defaultOutgoingVehicle: string;
  defaultCustomerCode: string;
  defaultCustomerName: string;
  onClose: () => void;
}

function ExchangeDialog({
  defaultOutgoingVehicle,
  defaultCustomerCode,
  defaultCustomerName,
  onClose,
}: ExchangeDialogProps) {
  const queryClient = useQueryClient();
  const [mounted, setMounted] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  const [outgoing, setOutgoing] = useState(defaultOutgoingVehicle);
  const [incoming, setIncoming] = useState('');
  const [customerCode, setCustomerCode] = useState(defaultCustomerCode);
  const [customerName, setCustomerName] = useState(defaultCustomerName);
  const [mileage, setMileage] = useState('');
  const [fuelLevel, setFuelLevel] = useState('');
  const [reason, setReason] = useState('');
  const [notes, setNotes] = useState('');
  const [issueVoucher, setIssueVoucher] = useState(false);
  const overlayRef = useRef<HTMLDivElement>(null);
  // Trap activates on `mounted` — the portal renders null until then. Escape
  // is ignored while a submit is in flight.
  useFocusTrap(mounted, overlayRef, {
    onEscape: () => {
      if (!submitting) onClose();
    },
  });

  // react-doctor-disable-next-line react-doctor/rendering-hydration-no-flicker -- SSR portal gate: first client render must match the server's null before the portal mounts
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- portal mount gate (SSR-safe), pattern shared with SendToRunnerModal
    setMounted(true); // react-doctor-disable-line react-doctor/no-initialize-state -- SSR-safe portal gate; lazy init would mismatch hydration
  }, []);

  const outgoingValid = outgoing.trim().length > 0;
  const incomingValid = incoming.trim().length > 0;
  const differ = outgoing.trim() !== incoming.trim();
  const canSubmit = outgoingValid && incomingValid && differ && !submitting;

  async function handleSubmit() {
    if (!canSubmit) return;
    setSubmitting(true);
    setError('');
    try {
      const mileageNum = mileage.trim() ? Number(mileage.trim()) : undefined;
      if (mileageNum != null && (!Number.isFinite(mileageNum) || mileageNum < 0)) {
        throw new Error('Mileage must be a non-negative number');
      }

      const res = await fetch('/api/rentals/exchange', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          outgoingVehicle: outgoing.trim(),
          incomingVehicle: incoming.trim(),
          customerCode: customerCode.trim() || undefined,
          customerName: customerName.trim() || undefined,
          mileage: mileageNum,
          fuelLevel: fuelLevel || undefined,
          reason: reason.trim() || undefined,
          notes: notes.trim() || undefined,
          issueVoucher,
        }),
      });
      if (!res.ok) {
        const j = await res.json().catch(() => ({}));
        throw new Error((j as { error?: string }).error || 'Could not record exchange');
      }
      const json: ExchangeResponse = await res.json().catch(() => ({ success: false }));
      if (!json.success || !json.data) {
        throw new Error(json.error || 'Could not record exchange');
      }

      const { exchangeRef, voucherRef } = json.data;
      toast.success(
        voucherRef
          ? `Exchange ${exchangeRef} recorded · Voucher ${voucherRef}`
          : `Exchange ${exchangeRef} recorded`,
      );
      queryClient.invalidateQueries({ queryKey: ['open-rentals'] });
      queryClient.invalidateQueries({ queryKey: ['rental-events'] });
      onClose();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to record exchange';
      setError(msg);
      toast.error(msg);
    } finally {
      setSubmitting(false);
    }
  }

  if (!mounted) return null;

  const fieldClass =
    'interactive h-10 w-full rounded-md border border-neutral-200 bg-surface-raised px-3 text-sm text-ink outline-none focus:border-[var(--color-primary)] disabled:opacity-50';

  const modal = (
    // react-doctor-disable-next-line react-doctor/click-events-have-key-events -- backdrop click-to-close is a pointer convenience; the keyboard equivalent is Escape, handled by the focus trap's onEscape above, and focus stays trapped inside the dialog panel
    <div
      ref={overlayRef}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4 animate-fade-in backdrop-blur-sm"
      onClick={() => (submitting ? undefined : onClose())}
      // react-doctor-disable-next-line react-doctor/prefer-html-dialog -- hand-rolled modal matching the app's Dialog.tsx primitive (see Dialog.tsx): already provides Escape, backdrop-click close, body scroll lock, and portal + z-50 layering; native <dialog> showModal() elevates to the top layer and conflicts with the app's z-index overlay stack
      role="dialog"
      aria-modal="true"
      aria-labelledby="exchange-title"
    >
      <div
        className="max-h-[90vh] overflow-y-auto overscroll-contain w-full max-w-md rounded-xl border border-neutral-200 bg-surface-raised shadow-2xl animate-scale-in"
        onClick={(e) => e.stopPropagation()}
        role="document"
      >
        <div className="border-b-[3px] border-[var(--color-primary)] bg-[var(--color-band-bg)] px-5 py-4 text-[var(--color-band-fg)]">
          <p className="font-display text-xs font-bold uppercase tracking-eyebrow text-[var(--color-primary-accessible)]">
            Vehicle Exchange
          </p>
          <h2 id="exchange-title" className="font-display mt-1 text-xl font-semibold tracking-tight">
            Swap customer vehicle
          </h2>
        </div>

        <div className="space-y-4 p-5">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="label-section mb-1 block text-[var(--color-gb-ink-soft)]" htmlFor="exc-outgoing">
                Outgoing (returned)
              </label>
              <input
                id="exc-outgoing"
                value={outgoing}
                onChange={(e) => setOutgoing(e.target.value.toUpperCase())}
                placeholder="SLK1234A"
                className={`${fieldClass} font-mono uppercase`}
                autoComplete="off"
                disabled={submitting}
              />
            </div>
            <div>
              <label className="label-section mb-1 block text-[var(--color-gb-ink-soft)]" htmlFor="exc-incoming">
                Incoming (handed over)
              </label>
              <input
                id="exc-incoming"
                value={incoming}
                onChange={(e) => setIncoming(e.target.value.toUpperCase())}
                placeholder="SLK5678B"
                className={`${fieldClass} font-mono uppercase`}
                autoComplete="off"
                disabled={submitting}
              />
            </div>
          </div>

          {outgoingValid && incomingValid && !differ && (
            <p className="text-2xs text-[var(--status-danger-fg)]">
              Outgoing and incoming vehicles must differ.
            </p>
          )}

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="label-section mb-1 block text-[var(--color-gb-ink-soft)]" htmlFor="exc-customer-code">
                Customer code
              </label>
              <input
                id="exc-customer-code"
                value={customerCode}
                onChange={(e) => setCustomerCode(e.target.value)}
                placeholder="Optional"
                className={fieldClass}
                autoComplete="off"
                disabled={submitting}
              />
            </div>
            <div>
              <label className="label-section mb-1 block text-[var(--color-gb-ink-soft)]" htmlFor="exc-customer-name">
                Customer name
              </label>
              <input
                id="exc-customer-name"
                value={customerName}
                onChange={(e) => setCustomerName(e.target.value)}
                placeholder="Optional"
                className={fieldClass}
                autoComplete="off"
                disabled={submitting}
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="label-section mb-1 block text-[var(--color-gb-ink-soft)]" htmlFor="exc-mileage">
                Mileage (km)
              </label>
              <input
                id="exc-mileage"
                type="number"
                inputMode="numeric"
                min={0}
                value={mileage}
                onChange={(e) => setMileage(e.target.value)}
                placeholder="Optional"
                className={fieldClass}
                disabled={submitting}
              />
            </div>
            <div>
              <label className="label-section mb-1 block text-[var(--color-gb-ink-soft)]" htmlFor="exc-fuel">
                Fuel level
              </label>
              <select
                id="exc-fuel"
                value={fuelLevel}
                onChange={(e) => setFuelLevel(e.target.value)}
                className={fieldClass}
                disabled={submitting}
              >
                <option value="">(not recorded)</option>
                {FUEL_LEVELS.map((f) => (
                  <option key={f} value={f}>
                    {f}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label className="label-section mb-1 block text-[var(--color-gb-ink-soft)]" htmlFor="exc-reason">
              Reason
            </label>
            <input
              id="exc-reason"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="e.g. accident repair, customer request"
              className={fieldClass}
              autoComplete="off"
              disabled={submitting}
            />
          </div>

          <div>
            <label className="label-section mb-1 block text-[var(--color-gb-ink-soft)]" htmlFor="exc-notes">
              Notes
            </label>
            <textarea
              id="exc-notes"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Optional"
              rows={2}
              className="interactive w-full rounded-md border border-neutral-200 bg-surface-raised px-3 py-2 text-sm text-ink outline-none focus:border-[var(--color-primary)] disabled:opacity-50"
              disabled={submitting}
            />
          </div>

          <label className="flex items-center gap-2 text-sm text-ink">
            <input
              type="checkbox"
              checked={issueVoucher}
              onChange={(e) => setIssueVoucher(e.target.checked)}
              className="h-4 w-4 rounded border-neutral-300 text-[var(--color-primary)] focus:ring-[var(--color-primary)]"
              disabled={submitting}
            />
            Issue exchange voucher
          </label>

          {error && (
            <div className="rounded-md border border-[var(--color-gb-alert)]/30 bg-[var(--color-gb-alert-soft)] px-3 py-2 text-xs text-[var(--status-danger-fg)]">
              {error}
            </div>
          )}

          <div className="flex justify-end gap-2 pt-1">
            <Button variant="ghost" size="sm" onClick={onClose} disabled={submitting}>
              Cancel
            </Button>
            <Button
              variant="primary"
              size="sm"
              onClick={handleSubmit}
              disabled={!canSubmit}
              loading={submitting}
            >
              Record Exchange
            </Button>
          </div>
        </div>
      </div>
    </div>
  );

  return createPortal(modal, document.body);
}
