'use client';

import { useState } from 'react';
import Image from 'next/image';
import SignaturePad from '@/components/mobile/SignaturePad';
import Button from '@/components/ui/Button';
import StatusBadge from '@/components/ui/StatusBadge';
import { fmtSgDateTime } from '@/lib/sgTime';
import type { SignatureSlot, VoucherSignature } from '@/lib/vehicleVouchers/types';

interface SignatureSlotCardProps {
  slot: SignatureSlot;
  /** Legal copy printed above the signature block on the paper voucher. */
  acknowledgement?: string;
  /** Already captured — the card collapses to the signed state. */
  signature?: VoucherSignature;
  /** Seed for the printed-name box (the signed-in CCR, for STAFF slots). */
  defaultName?: string;
  disabled?: boolean;
  /** Uploads the PNG and records the slot; rejects with a message on failure. */
  onConfirm: (name: string, blob: Blob) => Promise<void>;
}

/**
 * One signature block: printed name, the pad, and Confirm. Once confirmed the
 * pad is replaced by the captured image and its timestamp — a signature is not
 * re-editable from the phone, which matches the paper voucher's finality.
 */
export default function SignatureSlotCard({
  slot,
  acknowledgement,
  signature,
  defaultName = '',
  disabled = false,
  onConfirm,
}: SignatureSlotCardProps) {
  const [name, setName] = useState(defaultName);
  const [blob, setBlob] = useState<Blob | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const isCustomer = slot.signer === 'CUSTOMER';

  async function confirm() {
    if (!blob) return;
    setError('');
    setBusy(true);
    try {
      await onConfirm(name.trim(), blob);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save the signature. Try again.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="card space-y-3 p-4">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="text-sm font-semibold text-[var(--color-charcoal)]">{slot.label}</p>
          <p className="text-[10px] font-semibold uppercase tracking-label text-neutral-400">
            {isCustomer ? 'Customer' : 'Goldbell staff'}
            {slot.required ? ' · Required' : ''}
          </p>
        </div>
        {signature && <StatusBadge tone="success" size="sm">Signed</StatusBadge>}
      </div>

      {acknowledgement && !signature && (
        <p className="rounded-lg bg-[var(--color-muted-bg)] p-3 text-[11px] leading-relaxed text-neutral-600">
          {acknowledgement}
        </p>
      )}

      {signature ? (
        <div className="space-y-2">
          <div className="relative h-24 w-full overflow-hidden rounded-lg border border-[var(--color-warm-border)] bg-white">
            <Image
              src={signature.url}
              alt={`Signature of ${signature.name || slot.label}`}
              fill
              sizes="(max-width: 768px) 100vw, 640px"
              className="object-contain"
            />
          </div>
          <p className="text-xs text-neutral-500">
            {signature.name || '—'} · {fmtSgDateTime(signature.signedAt)}
          </p>
        </div>
      ) : (
        <>
          <div>
            <label
              htmlFor={`sig-name-${slot.key}`}
              className="label-section mb-1.5 block"
            >
              Name in full
            </label>
            <input
              id={`sig-name-${slot.key}`}
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              disabled={disabled || busy}
              placeholder={isCustomer ? 'Customer name' : 'Your name'}
              className="interactive min-h-[44px] w-full rounded-lg border border-[var(--color-warm-border)] bg-white px-3 text-sm text-[var(--color-charcoal)] placeholder:text-neutral-400 focus:border-[var(--color-primary)] focus:outline-none"
            />
          </div>

          <SignaturePad onChange={setBlob} disabled={disabled || busy} />

          {error && (
            <p role="alert" className="text-xs font-medium text-[var(--color-danger)]">
              {error}
            </p>
          )}

          <Button
            type="button"
            size="lg"
            className="w-full"
            loading={busy}
            disabled={disabled || busy || !blob || name.trim() === ''}
            onClick={confirm}
          >
            Confirm signature
          </Button>
        </>
      )}
    </div>
  );
}
