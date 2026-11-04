'use client';

import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import Button from '@/components/ui/Button';
import Input from '@/components/ui/Input';
import Select from '@/components/ui/Select';
import Textarea from '@/components/ui/textarea';
import Modal from '@/components/ui/modal';
import ModalFooter from '@/components/ui/ModalFooter';
import { modalTitle } from '@/components/ui/dialogClose';
import LookupCombobox from '@/components/ui/form/LookupCombobox';
import { toast } from '@/components/ui/Toast';
import AccidentHoldAlert from '@/components/accidents/hold/AccidentHoldAlert';
import AccidentHoldDialog from '@/components/accidents/hold/AccidentHoldDialog';
import { useAccidentHold } from '@/components/accidents/hold/useAccidentHold';
import { useHoldOverride } from '@/components/accidents/hold/useHoldOverride';
import { holdOverrideFields, throwIfHoldConflict } from '@/lib/accidents/holdClient';
import PreOpenAlert from '@/components/preopen/PreOpenAlert';
import PreOpenDialog from '@/components/preopen/PreOpenDialog';
import { usePreOpenOverride } from '@/components/preopen/usePreOpenOverride';
import { usePreOpenStatus } from '@/components/preopen/usePreOpenStatus';
import { preopenHeadline, type PreopenState } from '@/lib/preopen/guard';
import { preOpenOverrideFields, throwIfPreOpenRequired } from '@/lib/preopen/holdClient';

/**
 * ExchangeButton — Module D self-contained widget for the Open Rentals page.
 *
 * A trigger button that opens a dialog to swap a customer's vehicle for
 * another (outgoing → incoming), capturing mileage, fuel, reason, and an
 * optional exchange voucher, then POSTs /api/rentals/exchange.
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
  /** Pre-open warn mode: the incoming vehicle went out without a QC sign-off. */
  preOpenWarning?: PreopenState;
}

/** Override reasons gathered from the accident-hold and pre-open dialogs. */
interface OverrideReasons {
  accidentReason?: string;
  preOpenReason?: string;
}

const FUEL_OPTIONS = [
  { label: 'Not recorded', value: '' },
  ...['Full', '3/4', '1/2', '1/4', 'Empty'].map((f) => ({ label: f, value: f })),
];

interface ExchangeForm {
  outgoing: string;
  incoming: string;
  customerCode: string;
  customerName: string;
  mileage: string;
  fuelLevel: string;
  reason: string;
  notes: string;
  issueVoucher: boolean;
}

export default function ExchangeButton({
  defaultOutgoingVehicle,
  defaultCustomerCode,
  defaultCustomerName,
  size = 'sm',
  className,
  disabled = false,
}: ExchangeButtonProps) {
  const [open, setOpen] = useState(false);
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
          Exchange vehicle
        </Button>
        {open && (
          <ExchangeDialog
            initial={{
              outgoing: defaultOutgoingVehicle ?? '',
              incoming: '',
              customerCode: defaultCustomerCode ?? '',
              customerName: defaultCustomerName ?? '',
              mileage: '',
              fuelLevel: '',
              reason: '',
              notes: '',
              issueVoucher: false,
            }}
            onClose={() => setOpen(false)}
          />
        )}
    </>
  );
}

function exchangeBody(f: ExchangeForm) {
  const mileageNum = f.mileage.trim() ? Number(f.mileage.trim()) : undefined;
  if (mileageNum != null && (!Number.isFinite(mileageNum) || mileageNum < 0)) {
    throw new Error('Mileage must be a non-negative number');
  }
  return {
    outgoingVehicle: f.outgoing.trim(),
    incomingVehicle: f.incoming.trim(),
    customerCode: f.customerCode.trim() || undefined,
    customerName: f.customerName.trim() || undefined,
    mileage: mileageNum,
    fuelLevel: f.fuelLevel || undefined,
    reason: f.reason.trim() || undefined,
    notes: f.notes.trim() || undefined,
    issueVoucher: f.issueVoucher,
  };
}

type ExchangeResult = NonNullable<ExchangeResponse['data']> & Pick<ExchangeResponse, 'preOpenWarning'>;

async function postExchange(f: ExchangeForm, reasons: OverrideReasons): Promise<ExchangeResult> {
  const res = await fetch('/api/rentals/exchange', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      ...exchangeBody(f),
      ...holdOverrideFields(reasons.accidentReason),
      ...preOpenOverrideFields(reasons.preOpenReason),
    }),
  });
  if (!res.ok) {
    const j = await res.json().catch(() => ({}));
    throwIfHoldConflict(res, j);
    throwIfPreOpenRequired(res, j);
    throw new Error((j as { error?: string }).error || 'Could not record exchange');
  }
  const json: ExchangeResponse = await res.json().catch(() => ({ success: false }));
  if (!json.success || !json.data) throw new Error(json.error || 'Could not record exchange');
  return { ...json.data, preOpenWarning: json.preOpenWarning };
}

function ExchangeDialog({ initial, onClose }: { initial: ExchangeForm; onClose: () => void }) {
  const queryClient = useQueryClient();
  const [form, setForm] = useState<ExchangeForm>(initial);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const set = <K extends keyof ExchangeForm>(key: K, value: ExchangeForm[K]) =>
    setForm((prev) => ({ ...prev, [key]: value }));

  const bothPlates = form.outgoing.trim() !== '' && form.incoming.trim() !== '';
  const differ = form.outgoing.trim() !== form.incoming.trim();
  const canSubmit = bothPlates && differ && !submitting;
  const dirty = (Object.keys(initial) as (keyof ExchangeForm)[]).some((k) => form[k] !== initial[k]);
  // Booking guard: the incoming vehicle is the one handed to the customer.
  const accidentHold = useAccidentHold(form.incoming);
  const holdFlow = useHoldOverride();
  const preOpen = usePreOpenStatus(form.incoming);
  const preOpenFlow = usePreOpenOverride();

  async function handleSubmit(reasons: OverrideReasons = {}) {
    if (!canSubmit) return;
    setSubmitting(true);
    setError('');
    try {
      const { exchangeRef, voucherRef, preOpenWarning } = await postExchange(form, reasons);
      toast.success(voucherRef ? `Exchange ${exchangeRef} recorded · Voucher ${voucherRef}` : `Exchange ${exchangeRef} recorded`);
      if (preOpenWarning) toast.warning(`${preopenHeadline(preOpenWarning)}. Handed over without QC sign-off.`);
      queryClient.invalidateQueries({ queryKey: ['open-rentals'] });
      queryClient.invalidateQueries({ queryKey: ['rental-events'] });
      onClose();
    } catch (err) {
      if (holdFlow.catchHold(err, (reason) => void handleSubmit({ ...reasons, accidentReason: reason }))) return;
      if (preOpenFlow.catchPreOpen(err, (reason) => void handleSubmit({ ...reasons, preOpenReason: reason }))) return;
      const msg = err instanceof Error ? err.message : 'Failed to record exchange';
      setError(msg);
      toast.error(msg);
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <>
    <Modal
      open
      onClose={onClose}
      size="md"
      dirty={dirty && !submitting}
      title={modalTitle('Exchange vehicle', initial.outgoing)}
      description="Swap the customer's vehicle for another one."
      footer={
        <ModalFooter
          primaryLabel="Record exchange"
          onPrimary={() => void handleSubmit()}
          disabled={!canSubmit}
          loading={submitting}
        />
      }
    >
      <ExchangeFields form={form} set={set} disabled={submitting} showMismatch={bothPlates && !differ} />
      <AccidentHoldAlert hold={accidentHold} className="mt-4" />
      <PreOpenAlert state={preOpen} className="mt-4" />
      {error && (
        <p role="alert" className="mt-4 rounded-md border border-[var(--color-gb-alert)]/30 bg-[var(--color-gb-alert-soft)] px-3 py-2 text-xs text-[var(--status-danger-fg)]">
          {error}
        </p>
      )}
    </Modal>
    <AccidentHoldDialog state={holdFlow.dialog} loading={submitting} />
    <PreOpenDialog state={preOpenFlow.dialog} loading={submitting} />
    </>
  );
}

interface FieldsProps {
  form: ExchangeForm;
  set: <K extends keyof ExchangeForm>(key: K, value: ExchangeForm[K]) => void;
  disabled: boolean;
  showMismatch: boolean;
}

function ExchangeFields({ form, set, disabled, showMismatch }: FieldsProps) {
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <LookupCombobox kind="plate" id="exc-outgoing" label="Outgoing (returned)" required value={form.outgoing} onChange={(v) => set('outgoing', v.toUpperCase())} disabled={disabled} />
        <LookupCombobox kind="plate" id="exc-incoming" label="Incoming (handed over)" required value={form.incoming} onChange={(v) => set('incoming', v.toUpperCase())} disabled={disabled} />
      </div>
      {showMismatch && <p className="text-xs text-[var(--status-danger-fg)]">Outgoing and incoming vehicles must differ.</p>}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <LookupCombobox
          kind="customer"
          id="exc-customer-name"
          label="Customer name"
          value={form.customerName}
          onChange={(name, option) => {
            set('customerName', name);
            if (option?.hint) set('customerCode', option.hint);
          }}
          placeholder="Optional"
          disabled={disabled}
        />
        <Input id="exc-customer-code" label="Customer code" value={form.customerCode} onChange={(e) => set('customerCode', e.target.value)} placeholder="Optional" autoComplete="off" disabled={disabled} />
      </div>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Input id="exc-mileage" label="Mileage" unit="km" type="number" inputMode="numeric" min={0} value={form.mileage} onChange={(e) => set('mileage', e.target.value)} placeholder="Optional" disabled={disabled} />
        <Select id="exc-fuel" label="Fuel level" value={form.fuelLevel} onChange={(e) => set('fuelLevel', e.target.value)} options={FUEL_OPTIONS} disabled={disabled} />
      </div>
      <Input id="exc-reason" label="Reason" value={form.reason} onChange={(e) => set('reason', e.target.value)} placeholder="e.g. accident repair, customer request" autoComplete="off" disabled={disabled} />
      <Textarea id="exc-notes" label="Notes" rows={2} value={form.notes} onChange={(e) => set('notes', e.target.value)} placeholder="Optional" disabled={disabled} />
      <label className="flex items-center gap-2 text-sm text-ink">
        <input
          type="checkbox"
          checked={form.issueVoucher}
          onChange={(e) => set('issueVoucher', e.target.checked)}
          className="size-4 rounded border-neutral-300 text-[var(--color-primary)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink"
          disabled={disabled}
        />
        Issue exchange voucher
      </label>
    </div>
  );
}
