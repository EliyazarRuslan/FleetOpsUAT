'use client';

import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useState, useRef, useId } from 'react';
import { useModulePermissions } from '@/hooks/useModulePermissions';
import Dialog from '@/components/ui/Dialog';
import Button from '@/components/ui/Button';
import Textarea from '@/components/ui/textarea';
import StatusBadge from '@/components/ui/StatusBadge';
import Spinner from '@/components/ui/spinner';

/* ----------------------------------------------------------------------------
 * QuotationPanel — workshop job quotations dialog.
 *
 * Lists quotations for a workshop job (GET /api/workshop/[id]/quotations),
 * lets the user raise a new quotation (dynamic line items + 9% GST), and
 * approve / reject PENDING quotations. Decision buttons are hidden once the
 * server answers 403 — the server error message is surfaced inline instead.
 * -------------------------------------------------------------------------- */

interface QuotationItem {
  id: string;
  description: string;
  quantity: number;
  unitPrice: number;
  totalPrice: number;
}

interface Quotation {
  id: number;
  quotationRef: string;
  status: 'PENDING' | 'APPROVED' | 'REJECTED';
  subtotal: number;
  taxAmount: number;
  totalAmount: number;
  rejectionReason: string | null;
  rejectedBy: number | null;
  assignedApprover: number | null;
  approvedAt: string | null;
  createdAt: string;
  notes: string | null;
  items: QuotationItem[];
}

interface Approver {
  id: number;
  userId: number;
  name: string;
  email: string;
}

interface QuotationPanelProps {
  jobId: string;
  vehicleNumber: string;
  onClose: () => void;
}

const GST_RATE = 0.09;

const fmtMoney = (n: number) =>
  `$${n.toLocaleString('en-SG', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const fmtDate = (iso: string) =>
  new Date(iso).toLocaleDateString('en-SG', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Singapore' });

/** Throw a typed error carrying the HTTP status so callers can detect 403. */
class ApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

async function postJson(url: string, body?: Record<string, unknown>) {
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (!res.ok) {
    const payload = await res.json().catch(() => null);
    throw new ApiError(payload?.error ?? `Request failed (${res.status})`, res.status);
  }
  return res.json();
}

/* --------------------------------- form ---------------------------------- */

interface DraftItem {
  key: number;
  description: string;
  quantity: string;
  unitPrice: string;
}

// Integer-cents money math — mirrors the server so the preview always equals
// the persisted result.
const lineTotalCents = (it: DraftItem) =>
  Math.round((parseFloat(it.quantity) || 0) * (parseFloat(it.unitPrice) || 0) * 100);

const lineTotal = (it: DraftItem) => lineTotalCents(it) / 100;

const draftInputCls =
  'h-8 w-full min-w-0 rounded-lg border border-neutral-200 px-2.5 text-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-charcoal focus-visible:ring-offset-1';

function NewQuotationForm({
  onSubmit,
  onCancel,
  isPending,
  error,
  approvers,
  canSubmit,
}: {
  onSubmit: (
    items: { description: string; quantity: number; unitPrice: number }[],
    notes?: string,
    approverId?: number,
  ) => void;
  onCancel: () => void;
  isPending: boolean;
  error: string | null;
  approvers: Approver[];
  canSubmit: boolean;
}) {
  const nextKey = useRef(1);
  const [items, setItems] = useState<DraftItem[]>([
    { key: 0, description: '', quantity: '1', unitPrice: '' },
  ]);
  const [notes, setNotes] = useState('');
  const [approverId, setApproverId] = useState('');
  const notesId = useId();
  const approverSelectId = useId();

  const setItem = (key: number, patch: Partial<DraftItem>) =>
    setItems((prev) => prev.map((it) => (it.key === key ? { ...it, ...patch } : it)));
  const addItem = () => {
    // Key minted OUTSIDE the updater — updaters must stay pure (StrictMode
    // double-invokes them; a ref increment inside would skip keys).
    const key = nextKey.current++;
    setItems((prev) => [...prev, { key, description: '', quantity: '1', unitPrice: '' }]);
  };
  const removeItem = (key: number) => setItems((prev) => prev.filter((it) => it.key !== key));

  const subtotalCents = items.reduce((sum, it) => sum + lineTotalCents(it), 0);
  const gstCents = Math.round(subtotalCents * GST_RATE);
  const subtotal = subtotalCents / 100;
  const gst = gstCents / 100;
  const total = (subtotalCents + gstCents) / 100;

  const valid = items.every(
    (it) => it.description.trim() && (parseFloat(it.quantity) || 0) > 0 && (parseFloat(it.unitPrice) || 0) > 0,
  );

  return (
    <form
      onSubmit={(e) => {
        // react-doctor-disable-next-line react-doctor/no-prevent-default -- client-only form using TanStack Query mutation, no SSR submission
        e.preventDefault();
        onSubmit(
          items.map((it) => ({
            description: it.description.trim(),
            quantity: parseFloat(it.quantity),
            unitPrice: parseFloat(it.unitPrice),
          })),
          notes.trim() || undefined,
          approverId ? Number(approverId) : undefined,
        );
      }}
      className="rounded-xl border border-neutral-200 bg-neutral-50/60 p-4 space-y-3"
    >
      <h4 className="text-sm font-semibold text-charcoal">New Quotation</h4>

      {/* Line items */}
      <div className="space-y-2">
        <div className="hidden sm:grid grid-cols-[1fr_4.5rem_6rem_6rem_2rem] gap-2">
          <span className="label-th">Description</span>
          <span className="label-th">Qty</span>
          <span className="label-th">Unit Price</span>
          <span className="label-th text-right">Line Total</span>
          <span />
        </div>
        {items.map((it, idx) => (
          <div key={it.key} className="grid grid-cols-2 sm:grid-cols-[1fr_4.5rem_6rem_6rem_2rem] gap-2 items-center">
            <input
              type="text"
              aria-label={`Item ${idx + 1} description`}
              placeholder="e.g. Replace brake pads"
              value={it.description}
              onChange={(e) => setItem(it.key, { description: e.target.value })}
              className={`${draftInputCls} col-span-2 sm:col-span-1`}
            />
            <input
              type="number"
              min="0"
              step="any"
              aria-label={`Item ${idx + 1} quantity`}
              placeholder="Qty"
              value={it.quantity}
              onChange={(e) => setItem(it.key, { quantity: e.target.value })}
              className={draftInputCls}
            />
            <input
              type="number"
              min="0"
              step="0.01"
              aria-label={`Item ${idx + 1} unit price`}
              placeholder="0.00"
              value={it.unitPrice}
              onChange={(e) => setItem(it.key, { unitPrice: e.target.value })}
              className={draftInputCls}
            />
            <span className="text-xs text-neutral-600 text-right tabular-nums truncate">
              {fmtMoney(lineTotal(it))}
            </span>
            <button
              type="button"
              onClick={() => removeItem(it.key)}
              disabled={items.length === 1}
              aria-label={`Remove item ${idx + 1}`}
              className="justify-self-end text-neutral-400 hover:text-red-500 disabled:opacity-30 disabled:hover:text-neutral-400 p-1 rounded transition-colors"
            >
              <svg className="size-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
              </svg>
            </button>
          </div>
        ))}
        <Button type="button" variant="outline" size="sm" onClick={addItem}>
          + Add Item
        </Button>
      </div>

      {/* Totals */}
      <div className="ml-auto w-full sm:w-56 space-y-1 text-xs text-neutral-600">
        <div className="flex justify-between"><span>Subtotal</span><span className="tabular-nums">{fmtMoney(subtotal)}</span></div>
        <div className="flex justify-between"><span>GST (9%)</span><span className="tabular-nums">{fmtMoney(gst)}</span></div>
        <div className="flex justify-between border-t border-neutral-200 pt-1 text-sm font-semibold text-charcoal">
          <span>Total</span><span className="tabular-nums">{fmtMoney(total)}</span>
        </div>
      </div>

      <Textarea
        id={notesId}
        label="Notes"
        rows={2}
        value={notes}
        onChange={(e) => setNotes(e.target.value)}
        placeholder="Optional remarks..."
      />

      {approvers.length > 0 && (
        <div>
          <label htmlFor={approverSelectId} className="label-th block mb-1">Assign approver</label>
          <select
            id={approverSelectId}
            value={approverId}
            onChange={(e) => setApproverId(e.target.value)}
            className="h-9 w-full max-w-72 rounded-lg border border-neutral-200 bg-white px-2.5 text-xs focus-visible:border-charcoal focus-visible:outline-none"
          >
            <option value="">Any approver</option>
            {approvers.map((a) => (
              <option key={a.userId} value={a.userId}>{a.name}</option>
            ))}
          </select>
        </div>
      )}

      <div className="flex gap-2">
        <Button
          type="submit"
          size="sm"
          loading={isPending}
          disabled={!valid || isPending || !canSubmit}
          title={canSubmit ? undefined : 'Not permitted for your role'}
        >
          Submit Quotation
        </Button>
        <Button type="button" variant="outline" size="sm" onClick={onCancel} disabled={isPending}>
          Cancel
        </Button>
      </div>
      {error && <p className="text-xs text-red-600">{error}</p>}
    </form>
  );
}

/* ------------------------------ quotation card --------------------------- */

function QuotationCard({
  quotation,
  assignedApproverName,
  canDecide,
  onApprove,
  onReject,
  decisionPending,
  decisionError,
}: {
  quotation: Quotation;
  assignedApproverName: string | null;
  canDecide: boolean;
  onApprove: () => void;
  onReject: (reason: string) => void;
  decisionPending: boolean;
  decisionError: string | null;
}) {
  const [expanded, setExpanded] = useState(false);
  const [rejecting, setRejecting] = useState(false);
  const [reason, setReason] = useState('');
  const q = quotation;

  return (
    <div className="rounded-xl border border-neutral-200 p-4 space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        <p className="font-semibold text-charcoal text-sm">{q.quotationRef}</p>
        <StatusBadge status={q.status} size="sm" />
        <span className="ml-auto text-sm font-semibold text-charcoal tabular-nums">{fmtMoney(q.totalAmount)}</span>
      </div>
      <div className="flex flex-wrap gap-x-3 gap-y-1 text-xs text-neutral-500">
        <span suppressHydrationWarning>Created {fmtDate(q.createdAt)}</span>
        {q.status === 'APPROVED' && q.approvedAt && <span suppressHydrationWarning>Approved {fmtDate(q.approvedAt)}</span>}
        <span>Subtotal {fmtMoney(q.subtotal)}</span>
        <span>GST {fmtMoney(q.taxAmount)}</span>
        {q.status === 'PENDING' && assignedApproverName && (
          <span className="font-medium text-amber-700">Awaiting: {assignedApproverName}</span>
        )}
      </div>
      {q.notes && <p className="text-xs text-neutral-500">{q.notes}</p>}
      {q.status === 'REJECTED' && q.rejectionReason && (
        <p className="text-xs text-red-600">Rejected: {q.rejectionReason}</p>
      )}

      {/* Expandable line items */}
      <button
        type="button"
        onClick={() => setExpanded((v) => !v)}
        aria-expanded={expanded}
        className="text-xs font-medium text-neutral-500 hover:text-charcoal transition-colors"
      >
        {expanded ? '▾ Hide' : '▸ Show'} {q.items.length} item{q.items.length === 1 ? '' : 's'}
      </button>
      {expanded && (
        <table className="w-full text-xs">
          <thead>
            <tr className="border-b border-neutral-100">
              <th className="py-1.5 pr-2 text-left label-th">Description</th>
              <th className="py-1.5 px-2 text-right label-th">Qty</th>
              <th className="py-1.5 px-2 text-right label-th">Unit Price</th>
              <th className="py-1.5 pl-2 text-right label-th">Total</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-neutral-100">
            {q.items.map((it) => (
              <tr key={it.id}>
                <td className="py-1.5 pr-2 text-neutral-600">{it.description}</td>
                <td className="py-1.5 px-2 text-right tabular-nums text-neutral-600">{it.quantity}</td>
                <td className="py-1.5 px-2 text-right tabular-nums text-neutral-600">{fmtMoney(it.unitPrice)}</td>
                <td className="py-1.5 pl-2 text-right tabular-nums text-neutral-600">{fmtMoney(it.totalPrice)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}

      {/* Approve / Reject for pending quotations */}
      {q.status === 'PENDING' && canDecide && (
        <div className="space-y-2 pt-1">
          {rejecting ? (
            <div className="flex flex-wrap items-center gap-2">
              <input
                type="text"
                aria-label={`Rejection reason for ${q.quotationRef}`}
                placeholder="Reason for rejection..."
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                className={`${draftInputCls} flex-1 min-w-[12rem]`}
              />
              <Button
                variant="danger"
                size="sm"
                disabled={!reason.trim() || decisionPending}
                loading={decisionPending}
                onClick={() => onReject(reason.trim())}
              >
                Confirm Reject
              </Button>
              <Button variant="outline" size="sm" disabled={decisionPending} onClick={() => { setRejecting(false); setReason(''); }}>
                Cancel
              </Button>
            </div>
          ) : (
            <div className="flex gap-2">
              <Button size="sm" loading={decisionPending} disabled={decisionPending} onClick={onApprove}>
                Approve
              </Button>
              <Button variant="danger" size="sm" disabled={decisionPending} onClick={() => setRejecting(true)}>
                Reject
              </Button>
            </div>
          )}
        </div>
      )}
      {decisionError && <p className="text-xs text-red-600">{decisionError}</p>}
    </div>
  );
}

/* --------------------------------- panel --------------------------------- */

export default function QuotationPanel({ jobId, vehicleNumber, onClose }: QuotationPanelProps) {
  const queryClient = useQueryClient();
  const { canDo } = useModulePermissions('workshop');
  const [showForm, setShowForm] = useState(false);
  // Once the server answers 403 on approve/reject, hide decision controls.
  const [canDecide, setCanDecide] = useState(true);
  const [decisionError, setDecisionError] = useState<{ qid: number; message: string } | null>(null);

  const { data, isLoading, isError, error, refetch } = useQuery<{ success: boolean; data: Quotation[] }>({
    queryKey: ['workshop-quotations', jobId],
    queryFn: async () => {
      const res = await fetch(`/api/workshop/${jobId}/quotations`);
      if (!res.ok) throw new Error(`Failed to load quotations (${res.status})`);
      return res.json();
    },
    retry: 1,
    refetchOnWindowFocus: false,
  });

  // Approver pool — drives the "Assign approver" select and the
  // "Awaiting: {name}" label on pending quotations.
  const { data: approversData } = useQuery<{ success: boolean; data: Approver[] }>({
    queryKey: ['quotation-approvers'],
    queryFn: async () => {
      const res = await fetch('/api/settings/quotation-approvers');
      if (!res.ok) throw new Error('Failed to load approvers');
      return res.json();
    },
    staleTime: 60_000,
  });
  const approvers = approversData?.data ?? [];
  const approverName = (userId: number | null) =>
    userId == null ? null : approvers.find((a) => a.userId === userId)?.name ?? `User #${userId}`;

  const invalidate = () => {
    queryClient.invalidateQueries({ queryKey: ['workshop-quotations', jobId] });
    queryClient.invalidateQueries({ queryKey: ['workshop'] });
  };

  // react-doctor-disable-next-line react-doctor/query-mutation-missing-invalidation -- onSuccess calls invalidate(), refreshing ['workshop-quotations', jobId] and ['workshop']
  const createMutation = useMutation({
    mutationFn: (payload: {
      items: { description: string; quantity: number; unitPrice: number }[];
      notes?: string;
      approverId?: number;
    }) => postJson(`/api/workshop/${jobId}/quotations`, payload),
    onSuccess: () => {
      invalidate();
      setShowForm(false);
    },
  });

  const handleDecisionError = (qid: number) => (err: unknown) => {
    if (err instanceof ApiError && err.status === 403) setCanDecide(false);
    setDecisionError({ qid, message: err instanceof Error ? err.message : 'Request failed' });
  };

  // react-doctor-disable-next-line react-doctor/query-mutation-missing-invalidation -- onSuccess is invalidate(), refreshing ['workshop-quotations', jobId] and ['workshop']
  const approveMutation = useMutation({
    mutationFn: (qid: number) => postJson(`/api/workshop/quotations/${qid}/approve`),
    onMutate: () => setDecisionError(null),
    onSuccess: invalidate,
  });

  // react-doctor-disable-next-line react-doctor/query-mutation-missing-invalidation -- onSuccess is invalidate(), refreshing ['workshop-quotations', jobId] and ['workshop']
  const rejectMutation = useMutation({
    mutationFn: ({ qid, reason }: { qid: number; reason: string }) =>
      postJson(`/api/workshop/quotations/${qid}/reject`, { reason }),
    onMutate: () => setDecisionError(null),
    onSuccess: invalidate,
  });

  const quotations = data?.data ?? [];

  return (
    <Dialog
      isOpen
      onClose={onClose}
      variant="modal"
      size="lg"
      ariaLabel={`Quotations for ${vehicleNumber}`}
      header={
        <div>
          <h3 className="text-sm font-semibold text-charcoal">Quotations — {vehicleNumber}</h3>
          <p className="text-xs text-neutral-400">
            {isLoading ? 'Loading…' : `${quotations.length} quotation${quotations.length === 1 ? '' : 's'}`}
          </p>
        </div>
      }
    >
      <div className="px-6 py-4 space-y-3">
        {isError ? (
          <div className="rounded-xl border border-red-200 bg-red-50 p-4 text-center space-y-2">
            <p className="text-xs text-red-600">
              {error instanceof Error ? error.message : 'Failed to load quotations.'}
            </p>
            <Button variant="outline" size="sm" onClick={() => refetch()}>Retry</Button>
          </div>
        ) : isLoading ? (
          <div className="flex justify-center py-8"><Spinner /></div>
        ) : (
          <>
            {quotations.length === 0 && !showForm && (
              <p className="py-6 text-center text-sm text-neutral-400">
                No quotations yet for this job.
              </p>
            )}
            {quotations.map((q) => {
              const decisionPending =
                (approveMutation.isPending && approveMutation.variables === q.id) ||
                (rejectMutation.isPending && rejectMutation.variables?.qid === q.id);
              return (
                <QuotationCard
                  key={q.id}
                  quotation={q}
                  assignedApproverName={approverName(q.assignedApprover)}
                  canDecide={canDecide && canDo('decide-quotation')}
                  decisionPending={decisionPending}
                  decisionError={decisionError?.qid === q.id ? decisionError.message : null}
                  onApprove={() => approveMutation.mutate(q.id, { onError: handleDecisionError(q.id) })}
                  onReject={(reason) => rejectMutation.mutate({ qid: q.id, reason }, { onError: handleDecisionError(q.id) })}
                />
              );
            })}

            {showForm ? (
              <NewQuotationForm
                approvers={approvers}
                onSubmit={(items, notes, approverId) => createMutation.mutate({ items, notes, approverId })}
                onCancel={() => { setShowForm(false); createMutation.reset(); }}
                isPending={createMutation.isPending}
                error={createMutation.isError ? createMutation.error.message : null}
                canSubmit={canDo('submit-quotation')}
              />
            ) : (
              <Button
                variant="outline"
                size="sm"
                onClick={() => setShowForm(true)}
                disabled={!canDo('submit-quotation')}
                title={canDo('submit-quotation') ? undefined : 'Not permitted for your role'}
              >
                + New Quotation
              </Button>
            )}
          </>
        )}
      </div>
    </Dialog>
  );
}
