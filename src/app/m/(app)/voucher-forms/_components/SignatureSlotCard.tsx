'use client';

import { useState } from 'react';
import Image from '@/components/security/CspImage';
import SignaturePad from '@/components/mobile/SignaturePad';
import Button from '@/components/ui/Button';
import StatusBadge from '@/components/ui/StatusBadge';
import { fmtSgDateTime } from '@/lib/sgTime';
import { absentSignerName } from './absentSignerName';
import type { SignatureSlot, VoucherSignature } from '@/lib/vehicleVouchers/types';

import { TENANT } from '@/lib/tenant';
interface SignatureSlotCardProps {
  slot: SignatureSlot;
  /** Which hand-over this signature confirms ("Check-in · Customer’s car arrives for service"). */
  stage?: string;
  /** Already captured — the card collapses to the signed state. */
  signature?: VoucherSignature;
  /** Captured on this phone, still in the offline queue — "Signed — will sync". */
  pending?: boolean;
  /** Seed for the printed-name box (the signed-in CCR, for STAFF slots). */
  defaultName?: string;
  /** The signed-in CCR — the "signed by" half of the name when the customer is not present. */
  ccrName?: string;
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
  stage,
  signature,
  pending = false,
  defaultName = '',
  ccrName = '',
  disabled = false,
  onConfirm,
}: SignatureSlotCardProps) {
  const [name, setName] = useState(defaultName);
  const [blob, setBlob] = useState<Blob | null>(null);
  const [absent, setAbsent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const isCustomer = slot.signer === 'CUSTOMER';
  const shownName = absent ? absentSignerName(ccrName) : name;

  async function confirm() {
    if (!blob) return;
    setError('');
    setBusy(true);
    try {
      await onConfirm(shownName.trim(), blob);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save the signature. Try again.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div data-slot={slot.key} className="card space-y-3 p-4">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          {stage && <p className="break-words text-mobile-support font-bold text-[var(--color-charcoal)]">{stage}</p>}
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

      {pending ? (
        <PendingView name={signature?.name ?? ''} />
      ) : signature ? (
        <SignedView signature={signature} slotLabel={slot.label} />
      ) : (
        <SignatureCapture
          slotKey={slot.key}
          isCustomer={isCustomer}
          name={shownName}
          onNameChange={setName}
          absent={isCustomer ? absent : undefined}
          canAbsent={ccrName.trim() !== ''}
          onAbsentChange={setAbsent}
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
  /** Customer slots only: the CCR is signing because the customer is not there. */
  absent?: boolean;
  /** False when no signed-in CCR name is known — the tick box is then off, with a hint. */
  canAbsent: boolean;
  onAbsentChange: (absent: boolean) => void;
  blob: Blob | null;
  onBlobChange: (blob: Blob | null) => void;
  busy: boolean;
  disabled: boolean;
  error: string;
  onConfirm: () => void;
}

const NAME_BOX_CLASS =
  'interactive min-h-[44px] w-full rounded-md border border-[var(--color-warm-border)] bg-white px-3 text-sm text-[var(--color-charcoal)] placeholder:text-neutral-500 focus:border-[var(--color-primary)] focus:outline-none';
/** Roughly how many characters fit a line of the name box on a 390px phone. */
const NAME_CHARS_PER_LINE = 30;

interface NameBoxProps {
  id: string;
  name: string;
  isCustomer: boolean;
  /** The customer is not present: the signed-by name, read-only. */
  absent: boolean;
  disabled: boolean;
  onNameChange: (name: string) => void;
}

/**
 * The printed name. Typed in a one-line box; the long "Customer not present —
 * signed by …" name shows read-only in a box that wraps (sized to its text,
 * with enough rows where the browser cannot), so none of it is cut off.
 */
function NameBox({ id, name, isCustomer, absent, disabled, onNameChange }: NameBoxProps) {
  if (absent) {
    return (
      <textarea
        id={id}
        value={name}
        readOnly
        disabled={disabled}
        aria-labelledby={`${id}-label`}
        rows={Math.max(2, Math.ceil(name.length / NAME_CHARS_PER_LINE))}
        className={`${NAME_BOX_CLASS} block resize-none py-2.5 break-words [field-sizing:content]`}
      />
    );
  }
  return (
    <input
      id={id}
      type="text"
      value={name}
      onChange={(e) => onNameChange(e.target.value)}
      disabled={disabled}
      placeholder={isCustomer ? 'Customer name' : 'Your name'}
      className={NAME_BOX_CLASS}
    />
  );
}

/** Printed-name box, the pad, and Confirm — state lives in the card. */
function SignatureCapture({
  slotKey,
  isCustomer,
  name,
  onNameChange,
  absent,
  canAbsent,
  onAbsentChange,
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
          id={`sig-name-${slotKey}-label`}
          htmlFor={`sig-name-${slotKey}`}
          className="label-section mb-1.5 block"
        >
          Name in full
        </label>
        <NameBox
          id={`sig-name-${slotKey}`}
          name={name}
          isCustomer={isCustomer}
          absent={absent === true}
          disabled={locked}
          onNameChange={onNameChange}
        />
        {absent !== undefined && (
          <label
            htmlFor={`sig-absent-${slotKey}`}
            className="interactive mt-2 flex min-h-[44px] cursor-pointer items-center gap-3 rounded-md border border-[var(--color-warm-border)] bg-white px-3 text-sm text-[var(--color-charcoal)]"
          >
            <input
              id={`sig-absent-${slotKey}`}
              type="checkbox"
              checked={absent}
              onChange={(e) => onAbsentChange(e.target.checked)}
              disabled={locked || !canAbsent}
              aria-describedby={canAbsent ? undefined : `sig-absent-hint-${slotKey}`}
              className="h-5 w-5 shrink-0 accent-[var(--color-primary)]"
            />
            Customer not present
          </label>
        )}
        {absent !== undefined && !canAbsent && (
          <p id={`sig-absent-hint-${slotKey}`} className="mt-1 text-xs text-neutral-600">
            Your name is not available on this phone, so the customer cannot be marked not present.
          </p>
        )}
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
