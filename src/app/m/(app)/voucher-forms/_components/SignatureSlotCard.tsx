'use client';

import { useState } from 'react';
import Image from '@/components/security/CspImage';
import SignaturePad from '@/components/mobile/SignaturePad';
import Button from '@/components/ui/Button';
import StatusBadge from '@/components/ui/StatusBadge';
import { fmtSgDateTime } from '@/lib/sgTime';
import type { SignatureSlot, VoucherSignature } from '@/lib/vehicleVouchers/types';

import { TENANT } from '@/lib/tenant';
interface SignatureSlotCardProps {
  slot: SignatureSlot;
  /** Legal copy printed above the signature block on the paper voucher. */
  acknowledgement?: string;
  /** Already captured — the card collapses to the signed state. */
  signature?: VoucherSignature;
  /** Captured on this phone, still in the offline queue — "Signed — will sync". */
  pending?: boolean;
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
  pending = false,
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
          <p className="text-mobile-label font-semibold uppercase tracking-label text-neutral-600">
            {isCustomer ? 'Customer' : `${TENANT.name} staff`}
            {slot.required ? ' · Required' : ''}
          </p>
        </div>
        {pending ? (
          <StatusBadge tone="warning" size="sm">Will sync</StatusBadge>
        ) : (
          signature && <StatusBadge tone="success" size="sm">Signed</StatusBadge>
        )}
      </div>

      {acknowledgement && !signature && (
        <p className="rounded-lg bg-[var(--color-muted-bg)] p-3 text-mobile-support leading-relaxed text-neutral-700">
          {acknowledgement}
        </p>
      )}

      {pending ? (
        <PendingView name={signature?.name ?? ''} />
      ) : signature ? (
        <SignedView signature={signature} slotLabel={slot.label} />
      ) : (
        <SignatureCapture
          slotKey={slot.key}
          isCustomer={isCustomer}
          name={name}
          onNameChange={setName}
          blob={blob}
          onBlobChange={setBlob}
          busy={busy}
          disabled={disabled}
          error={error}
          onConfirm={confirm}
        />
      )}
    </div>
  );
}

/** Signed on this phone, waiting for the connection — no image URL exists yet. */
function PendingView({ name }: { name: string }) {
  return (
    <p className="rounded-md border border-dashed border-[var(--color-warning)] bg-[var(--status-warning-bg)] px-3 py-3 text-mobile-support text-[var(--status-warning-fg)]">
      <strong className="font-semibold">Signed — will sync.</strong> {name ? `${name} signed on this phone; ` : ''}it is sent as
      soon as the phone is back online.
    </p>
  );
}

/** Captured image + who/when — the collapsed, final state of the slot. */
function SignedView({ signature, slotLabel }: { signature: VoucherSignature; slotLabel: string }) {
  return (
    <div className="space-y-2">
      <div className="relative h-24 w-full overflow-hidden rounded-lg border border-[var(--color-warm-border)] bg-white">
        <Image
          src={signature.url}
          alt={`Signature of ${signature.name || slotLabel}`}
          fill
          sizes="(max-width: 768px) 100vw, 640px"
          className="object-contain"
        />
      </div>
      <p className="text-xs text-neutral-500">
        {signature.name || '—'} · {fmtSgDateTime(signature.signedAt)}
      </p>
    </div>
  );
}

interface SignatureCaptureProps {
  slotKey: string;
  isCustomer: boolean;
  name: string;
  onNameChange: (name: string) => void;
  blob: Blob | null;
  onBlobChange: (blob: Blob | null) => void;
  busy: boolean;
  disabled: boolean;
  error: string;
  onConfirm: () => void;
}

/** Printed-name box, the pad, and Confirm — state lives in the card. */
function SignatureCapture({
  slotKey,
  isCustomer,
  name,
  onNameChange,
  blob,
  onBlobChange,
  busy,
  disabled,
  error,
  onConfirm,
}: SignatureCaptureProps) {
  const locked = disabled || busy;
  return (
    <>
      <div>
        <label
          htmlFor={`sig-name-${slotKey}`}
          className="label-section mb-1.5 block"
        >
          Name in full
        </label>
        <input
          id={`sig-name-${slotKey}`}
          type="text"
          value={name}
          onChange={(e) => onNameChange(e.target.value)}
          disabled={locked}
          placeholder={isCustomer ? 'Customer name' : 'Your name'}
          className="interactive min-h-[44px] w-full rounded-md border border-[var(--color-warm-border)] bg-white px-3 text-sm text-[var(--color-charcoal)] placeholder:text-neutral-500 focus:border-[var(--color-primary)] focus:outline-none"
        />
      </div>

      <SignaturePad onChange={onBlobChange} disabled={locked} />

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
        disabled={locked || !blob || name.trim() === ''}
        onClick={onConfirm}
      >
        Confirm signature
      </Button>
    </>
  );
}
