'use client';

import { DISABLED_CONTROL } from '@/components/ui/controlStates';
import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import Modal from '@/components/ui/modal';
import Button from '@/components/ui/Button';
import ModalFooter from '@/components/ui/ModalFooter';
import LookupCombobox from '@/components/ui/form/LookupCombobox';
import Input from '@/components/ui/Input';
import Textarea from '@/components/ui/textarea';
import StatusBadge from '@/components/ui/StatusBadge';
import { Skeleton } from '@/components/ui/Skeleton';
import { toast } from '@/components/ui/Toast';
import { cn, formatCurrency } from '@/lib/utils';
import { useModulePermissions } from '@/hooks/useModulePermissions';
import type { CustomerBillDto } from '../page';

/** GST rate matches server-side money.ts (computed inline for live preview). */
const GST_RATE = 0.09;
const round2 = (n: number): number => Math.round(n * 100) / 100;

/* ------------------------------------------------------------------ */
/* Approved-claim picker types                                         */
/* ------------------------------------------------------------------ */

interface CustomerClaimDto {
  id: string;
  claimRef: string;
  category: string;
  amount: number;
  description: string;
  customerCode: string;
  customerName: string;
}

interface ClaimsResponse {
  success: boolean;
  data?: CustomerClaimDto[];
  error?: string;
}

interface BillCreateResponse {
  success: boolean;
  data?: CustomerBillDto;
  error?: string;
}

/* ------------------------------------------------------------------ */
/* Draft line model                                                    */
/* ------------------------------------------------------------------ */

type LineSource = 'ADHOC' | 'CLAIM';

interface DraftLine {
  _key: string;
  sourceKind: LineSource;
  claimId?: string;
  claimRef?: string;
  description: string;
  quantity: number;
  unitPrice: number;
}

function makeKey(): string {
  return `line-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
}

function emptyAdhoc(): DraftLine {
  return { _key: makeKey(), sourceKind: 'ADHOC', description: '', quantity: 1, unitPrice: 0 };
}

/** Anything typed or picked since the form opened (an untouched first line doesn't count). */
function hasDraftInput(fields: string[], lines: DraftLine[]): boolean {
  if (fields.some((f) => f.trim() !== '')) return true;
  if (lines.length !== 1) return true;
  const [l] = lines;
  return l.sourceKind !== 'ADHOC' || l.description.trim() !== '' || l.unitPrice !== 0 || l.quantity !== 1;
}

interface BillFormModalProps {
  open: boolean;
  onClose: () => void;
}

export default function BillFormModal({ open, onClose }: BillFormModalProps) {
  const queryClient = useQueryClient();
  const { canDo, canEdit } = useModulePermissions('customer-bills');

  const [customerCode, setCustomerCode] = useState('');
  const [customerName, setCustomerName] = useState('');
  const [notes, setNotes] = useState('');
  const [lines, setLines] = useState<DraftLine[]>([emptyAdhoc()]);
  const [showClaimPicker, setShowClaimPicker] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Reset form on each fresh open without useEffect (render-phase reconcile).
  const [wasOpen, setWasOpen] = useState(false);
  if (open && !wasOpen) {
    setWasOpen(true);
    setCustomerCode('');
    setCustomerName('');
    setNotes('');
    setLines([emptyAdhoc()]);
    setShowClaimPicker(false);
    setError(null);
  }
  if (!open && wasOpen) {
    setWasOpen(false);
  }

  /* ----------------------- live totals ----------------------- */
  const { subtotal, tax, total } = useMemo(() => {
    const sub = round2(lines.reduce((s, l) => s + l.quantity * l.unitPrice, 0));
    const t = round2(sub * GST_RATE);
    return { subtotal: sub, tax: t, total: round2(sub + t) };
  }, [lines]);

  /* ----------------------- claim picker ----------------------- */
  const {
    data: claimsData,
    isPending: claimsPending,
    isError: claimsIsError,
    error: claimsError,
    refetch: claimsRefetch,
  } = useQuery<ClaimsResponse>({
    queryKey: ['customer-claims', 'APPROVED'],
    enabled: showClaimPicker,
    queryFn: async () => {
      const res = await fetch('/api/customer-claims?status=APPROVED');
      if (!res.ok) {
        const errJson = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(errJson.error || `HTTP ${res.status}`);
      }
      let json: ClaimsResponse;
      try {
        json = (await res.json()) as ClaimsResponse;
      } catch {
        throw new Error(`HTTP ${res.status}`);
      }
      if (!res.ok || !json.success) throw new Error(json.error || `HTTP ${res.status}`);
      return json;
    },
    staleTime: 15_000,
    refetchOnWindowFocus: false,
  });

  const pickedClaimIds = useMemo(
    () => new Set(lines.flatMap((l) => (l.sourceKind === 'CLAIM' ? [l.claimId] : []))),
    [lines],
  );

  /* ----------------------- line mutators (immutable) ----------------------- */
  const addAdhoc = () => setLines((prev) => [...prev, emptyAdhoc()]);

  const removeLine = (key: string) =>
    setLines((prev) => (prev.length <= 1 ? prev : prev.filter((l) => l._key !== key)));

  const updateLine = (key: string, patch: Partial<DraftLine>) =>
    setLines((prev) => prev.map((l) => (l._key === key ? { ...l, ...patch } : l)));

  const addClaim = (claim: CustomerClaimDto) => {
    if (pickedClaimIds.has(claim.id)) return;
    // Auto-fill customer fields from the first picked claim if still empty.
    setCustomerCode((c) => c || claim.customerCode);
    setCustomerName((n) => n || claim.customerName);
    setLines((prev) => [
      ...prev,
      {
        _key: makeKey(),
        sourceKind: 'CLAIM',
        claimId: claim.id,
        claimRef: claim.claimRef,
        description: claim.description || `Claim ${claim.claimRef}`,
        quantity: 1,
        unitPrice: claim.amount,
      },
    ]);
  };

  /* ----------------------- submit ----------------------- */
  const mutation = useMutation<BillCreateResponse>({
    mutationFn: async () => {
      if (!customerCode.trim()) throw new Error('Customer code is required');
      if (!customerName.trim()) throw new Error('Customer name is required');

      const payloadLines: Array<{
        sourceKind: LineSource;
        claimId: string | undefined;
        description: string;
        quantity: number;
        unitPrice: number;
      }> = [];
      for (const l of lines) {
        if (l.description.trim() === '' && !(l.unitPrice > 0)) continue;
        payloadLines.push({
          sourceKind: l.sourceKind,
          claimId: l.sourceKind === 'CLAIM' ? l.claimId : undefined,
          description: l.description.trim(),
          quantity: l.quantity,
          unitPrice: l.unitPrice,
        });
      }

      if (payloadLines.length === 0) throw new Error('Add at least one line with an amount');
      for (const l of payloadLines) {
        if (!l.description) throw new Error('Each line needs a description');
        if (!(l.quantity > 0)) throw new Error('Quantity must be greater than zero');
        if (l.unitPrice < 0) throw new Error('Unit price cannot be negative');
      }

      const res = await fetch('/api/customer-bills', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          customerCode: customerCode.trim(),
          customerName: customerName.trim(),
          lines: payloadLines,
          notes: notes.trim() || undefined,
        }),
      });
      if (!res.ok) {
        const errJson = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(errJson.error || 'Failed to create bill');
      }
      let json: BillCreateResponse;
      try {
        json = (await res.json()) as BillCreateResponse;
      } catch {
        throw new Error(`HTTP ${res.status}`);
      }
      if (!res.ok || !json.success) throw new Error(json.error || 'Failed to create bill');
      return json;
    },
    onSuccess: (json) => {
      toast.success(`Bill ${json.data?.billRef ?? ''} created`.trim());
      queryClient.invalidateQueries({ queryKey: ['customer-bills'] });
      onClose();
    },
    onError: (err: unknown) => {
      const msg = err instanceof Error ? err.message : 'Failed to create bill';
      setError(msg);
      toast.error(msg);
    },
  });

  const dirty = hasDraftInput([customerCode, customerName, notes], lines) && !mutation.isPending;

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="New customer bill"
      size="xl"
      dirty={dirty}
      footer={<ModalFooter form="bill-form" primaryLabel="Create bill" loading={mutation.isPending} />}
    >
      {/* react-doctor-disable-next-line react-doctor/no-prevent-default -- client-only form, TanStack mutation, no SSR submit */}
      <form
        id="bill-form"
        onSubmit={(e) => {
          // react-doctor-disable-next-line react-doctor/no-prevent-default -- client-only TanStack mutation, no SSR submission
          e.preventDefault();
          setError(null);
          mutation.mutate();
        }}
        className="space-y-5"
      >
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <LookupCombobox
            kind="customer"
            id="bill-customer-name"
            label="Customer name"
            required
            value={customerName}
            onChange={(name, option) => {
              setCustomerName(name);
              if (option?.hint) setCustomerCode(option.hint);
            }}
            placeholder="Search customers"
          />
          <Input
            label="Customer code"
            required
            value={customerCode}
            onChange={(e) => setCustomerCode(e.target.value)}
            placeholder="e.g. ACME001"
            hint="Filled from the customer list; edit if needed."
          />
        </div>

        {/* Line builder */}
        <section className="rounded-xl border border-neutral-100 bg-neutral-50/50 p-4">
          <div className="flex items-center justify-between gap-2 mb-3">
            <h3 className="label-section">Line items</h3>
            <div className="flex gap-2">
              <Button
                type="button"
                variant="command"
                size="sm"
                onClick={() => setShowClaimPicker((v) => !v)}
                disabled={!canDo('add-lines')}
                title={canDo('add-lines') ? undefined : 'Not permitted for your role'}
              >
                {showClaimPicker ? 'Hide claims' : '+ From approved claims'}
              </Button>
              <Button type="button" variant="ghost" size="sm" onClick={addAdhoc}>
                + Add line
              </Button>
            </div>
          </div>

          {showClaimPicker && (
            <ClaimPicker
              loading={claimsPending}
              error={claimsIsError ? (claimsError instanceof Error ? claimsError.message : 'Failed to load claims') : null}
              claims={claimsData?.data ?? []}
              pickedIds={pickedClaimIds}
              onPick={addClaim}
              onRetry={() => claimsRefetch()}
            />
          )}

          <div className="space-y-2.5 mt-3">
            {lines.map((line, i) => (
              <LineRow
                key={line._key}
                line={line}
                index={i}
                canRemove={lines.length > 1}
                canEdit={canEdit}
                onChange={(patch) => updateLine(line._key, patch)}
                onRemove={() => removeLine(line._key)}
              />
            ))}
          </div>

          {/* Totals — live GST(9%) preview */}
          <dl className="mt-4 ml-auto flex w-full max-w-xs flex-col gap-1 text-sm">
            <div className="flex justify-between">
              <dt className="text-neutral-500 font-medium">Subtotal</dt>
              <dd className="font-semibold text-neutral-700 tabular-nums">{formatCurrency(subtotal)}</dd>
            </div>
            <div className="flex justify-between">
              <dt className="text-neutral-500 font-medium">GST (9%)</dt>
              <dd className="font-semibold text-neutral-700 tabular-nums">{formatCurrency(tax)}</dd>
            </div>
            <div className="flex justify-between border-t border-neutral-200 pt-1 mt-1">
              <dt className="text-ink font-bold">Total</dt>
              <dd className="font-bold text-ink tabular-nums">{formatCurrency(total)}</dd>
            </div>
          </dl>
        </section>

        <Textarea
          label="Notes"
          rows={3}
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          placeholder="Optional — context for the approver or finance"
        />

        {error && <p role="alert" className="text-xs font-medium text-[var(--status-danger-fg)]">{error}</p>}
      </form>
    </Modal>
  );
}

/* ------------------------------------------------------------------ */
/* Single editable line                                                */
/* ------------------------------------------------------------------ */

interface LineRowProps {
  line: DraftLine;
  index: number;
  canRemove: boolean;
  /** Field edit permission check — defaults to allow-all when not provided. */
  canEdit?: (field: string) => boolean;
  onChange: (patch: Partial<DraftLine>) => void;
  onRemove: () => void;
}

function LineRow({ line, index, canRemove, canEdit = () => true, onChange, onRemove }: LineRowProps) {
  const isClaim = line.sourceKind === 'CLAIM';
  const notPermittedTitle = 'Not permitted for your role';
  const lineTotal = line.quantity * line.unitPrice;

  return (
    <div className="grid grid-cols-12 gap-2 items-end rounded-xl bg-surface-raised border border-neutral-200/70 p-3">
      <div className="col-span-12 sm:col-span-5">
        <div className="flex items-center gap-2 mb-1.5">
          <span className="label-th">Description</span>
          {isClaim && <StatusBadge tone="info" size="sm">{line.claimRef ?? 'Claim'}</StatusBadge>}
        </div>
        <Input
          aria-label={`Line ${index + 1} description`}
          value={line.description}
          onChange={(e) => onChange({ description: e.target.value })}
          placeholder={isClaim ? 'Claim description' : 'e.g. Towing surcharge'}
          readOnly={isClaim}
        />
      </div>
      <div className="col-span-4 sm:col-span-2">
        <Input
          label="Qty"
          aria-label={`Line ${index + 1} quantity`}
          type="number"
          min="0.01"
          step="0.01"
          value={line.quantity}
          onChange={(e) => onChange({ quantity: parseFloat(e.target.value) || 0 })}
          disabled={!canEdit('lineQty')}
          title={canEdit('lineQty') ? undefined : notPermittedTitle}
        />
      </div>
      <div className="col-span-5 sm:col-span-2">
        <Input
          label="Unit price"
          unit="SGD"
          aria-label={`Line ${index + 1} unit price`}
          type="number"
          min="0"
          step="0.01"
          value={line.unitPrice}
          onChange={(e) => onChange({ unitPrice: parseFloat(e.target.value) || 0 })}
          readOnly={isClaim}
          disabled={!canEdit('lineUnitPrice')}
          title={canEdit('lineUnitPrice') ? undefined : notPermittedTitle}
        />
      </div>
      <div className="col-span-2 sm:col-span-2 text-right">
        <p className="label-th">Total</p>
        <p className="mt-1 py-1.5 text-sm font-bold text-neutral-700 tabular-nums">{formatCurrency(lineTotal)}</p>
      </div>
      <div className="col-span-1 flex items-center justify-center">
        <button
          type="button"
          onClick={onRemove}
          disabled={!canRemove}
          aria-label={`Remove line ${index + 1}`}
          className={cn('p-2 rounded-md text-neutral-400 hover:text-[var(--status-danger-fg)] hover:bg-[var(--status-danger-bg)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--status-danger-border)] transition-colors', DISABLED_CONTROL, 'disabled:bg-transparent disabled:border-transparent')}
        >
          <svg className="size-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
          </svg>
        </button>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Approved-claim multi-select picker                                  */
/* ------------------------------------------------------------------ */

interface ClaimPickerProps {
  loading: boolean;
  error: string | null;
  claims: CustomerClaimDto[];
  pickedIds: Set<string | undefined>;
  onPick: (claim: CustomerClaimDto) => void;
  onRetry: () => void;
}

function ClaimPicker({ loading, error, claims, pickedIds, onPick, onRetry }: ClaimPickerProps) {
  return (
    <div className="rounded-xl border border-[var(--color-warm-border)] bg-[var(--color-muted-bg)] p-3">
      <p className="label-th mb-2">Approved claims</p>
      {loading ? (
        <div className="space-y-2">
          <Skeleton className="h-10 w-full rounded-md" />
          <Skeleton className="h-10 w-full rounded-md" />
        </div>
      ) : error ? (
        <div className="flex items-center justify-between gap-2 text-sm text-[var(--status-danger-fg)]">
          <span>{error}</span>
          <Button type="button" variant="ghost" size="compact" onClick={onRetry}>Retry</Button>
        </div>
      ) : claims.length === 0 ? (
        <p className="text-sm text-neutral-400 py-1">No approved claims available to bill.</p>
      ) : (
        <ul className="max-h-56 space-y-1.5 overflow-y-auto">
          {claims.map((claim) => {
            const picked = pickedIds.has(claim.id);
            return (
              <li key={claim.id}>
                <button
                  type="button"
                  onClick={() => onPick(claim)}
                  disabled={picked}
                  className={`flex w-full items-center justify-between gap-3 rounded-md border border-neutral-200/70 bg-surface-raised px-3 py-2 text-left hover:border-[var(--color-primary)] hover:bg-[var(--color-primary-50)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-primary)] transition-colors ${DISABLED_CONTROL}`}
                  aria-label={`Add claim ${claim.claimRef} (${formatCurrency(claim.amount)})`}
                >
                  <span className="min-w-0">
                    <span className="flex items-center gap-2">
                      <span className="font-bold text-primary-accessible text-sm">{claim.claimRef}</span>
                      <StatusBadge tone="neutral" size="sm">{claim.category}</StatusBadge>
                    </span>
                    <span className="block truncate text-xs text-neutral-500 mt-0.5">{claim.description || '—'}</span>
                  </span>
                  <span className="shrink-0 text-right">
                    <span className="block font-semibold text-ink tabular-nums text-sm">{formatCurrency(claim.amount)}</span>
                    <span className="text-xs font-semibold text-[var(--color-primary-dark)]">{picked ? 'Added' : 'Add'}</span>
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
