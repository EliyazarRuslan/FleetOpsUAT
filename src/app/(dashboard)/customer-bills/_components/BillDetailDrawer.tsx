'use client';

import { useMemo, useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import Dialog from '@/components/ui/Dialog';
import Button from '@/components/ui/Button';
import StatusBadge from '@/components/ui/StatusBadge';
import { Skeleton } from '@/components/ui/Skeleton';
import { toast } from '@/components/ui/Toast';
import { formatCurrency } from '@/lib/utils';
import { useModulePermissions } from '@/hooks/useModulePermissions';
import type { BillStatus, CustomerBillDto } from '../page';

interface BillResponse {
  success: boolean;
  data?: CustomerBillDto;
  error?: string;
}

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

interface BillDetailDrawerProps {
  billId: string | null;
  onClose: () => void;
}

/* Pipeline order — drives both the timeline and step indices. */
const PIPELINE: { key: BillStatus; label: string; dateKey: keyof CustomerBillDto }[] = [
  { key: 'DRAFT', label: 'Draft', dateKey: 'createdAt' },
  { key: 'SUBMITTED', label: 'Submitted', dateKey: 'submittedAt' },
  { key: 'APPROVED', label: 'Approved', dateKey: 'approvedAt' },
  { key: 'BILLED', label: 'Billed', dateKey: 'billedAt' },
  { key: 'PAID', label: 'Paid', dateKey: 'paidAt' },
];

function pipelineIndex(status: BillStatus): number {
  const i = PIPELINE.findIndex((s) => s.key === status);
  return i;
}

function formatStamp(iso?: string): string | null {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  return d.toLocaleString('en-GB', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    timeZone: 'Asia/Singapore',
  });
}

export default function BillDetailDrawer({ billId, onClose }: BillDetailDrawerProps) {
  const queryClient = useQueryClient();
  const { canDo } = useModulePermissions('customer-bills');
  const isOpen = billId !== null;

  const { data, isPending, isError, error, refetch } = useQuery<BillResponse>({
    queryKey: ['customer-bills', 'detail', billId],
    enabled: isOpen,
    queryFn: async () => {
      const res = await fetch(`/api/customer-bills/${billId}`);
      if (!res.ok) {
        const errJson = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(errJson.error || `HTTP ${res.status}`);
      }
      let json: BillResponse;
      try {
        json = (await res.json()) as BillResponse;
      } catch {
        throw new Error(`HTTP ${res.status}`);
      }
      if (!res.ok || !json.success) throw new Error(json.error || `HTTP ${res.status}`);
      return json;
    },
    refetchOnWindowFocus: false,
  });

  const bill = data?.data;

  /* ----------------------- transitions ----------------------- */
  type Action = { path: 'submit' | 'billed' | 'paid'; verb: string };

  const transition = useMutation({
    mutationFn: async ({ path }: Action) => {
      const res = await fetch(`/api/customer-bills/${billId}/${path}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      });
      if (!res.ok) {
        const errJson = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(errJson.error || 'Action failed');
      }
      let json: BillResponse;
      try {
        json = (await res.json()) as BillResponse;
      } catch {
        throw new Error(`HTTP ${res.status}`);
      }
      if (!res.ok || !json.success) throw new Error(json.error || 'Action failed');
      return json;
    },
    onSuccess: (_json, vars) => {
      toast.success(`Bill ${vars.verb}`);
      queryClient.invalidateQueries({ queryKey: ['customer-bills'] });
      if (billId) queryClient.invalidateQueries({ queryKey: ['customer-bills', 'detail', billId] });
    },
    onError: (err: unknown) => {
      toast.error(err instanceof Error ? err.message : 'Action failed');
    },
  });

  const addClaims = useMutation({
    mutationFn: async (claimIds: string[]) => {
      const res = await fetch(`/api/customer-bills/${billId}/lines`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ claimIds }),
      });
      if (!res.ok) {
        const errJson = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(errJson.error || 'Failed to add claims');
      }
      let json: BillResponse;
      try {
        json = (await res.json()) as BillResponse;
      } catch {
        throw new Error(`HTTP ${res.status}`);
      }
      if (!res.ok || !json.success) throw new Error(json.error || 'Failed to add claims');
      return json;
    },
    onSuccess: () => {
      toast.success('Claims added to bill');
      queryClient.invalidateQueries({ queryKey: ['customer-bills'] });
      if (billId) queryClient.invalidateQueries({ queryKey: ['customer-bills', 'detail', billId] });
    },
    onError: (err: unknown) => {
      toast.error(err instanceof Error ? err.message : 'Failed to add claims');
    },
  });

  const header = (
    <div className="min-w-0">
      <p className="text-[11px] font-semibold uppercase tracking-[0.08em] text-neutral-500">Bill Request</p>
      <h2 className="truncate text-lg font-bold text-[#1C1C1E]">{bill?.billRef ?? (isPending ? 'Loading…' : 'Bill')}</h2>
    </div>
  );

  return (
    <Dialog
      isOpen={isOpen}
      onClose={onClose}
      variant="modal"
      size="full"
      header={header}
      className="max-h-[92dvh]"
    >
      {isPending ? (
        <DrawerSkeleton />
      ) : isError || !bill ? (
        <div className="px-6 py-10 text-center">
          <p className="text-sm text-red-700">{error instanceof Error ? error.message : 'Failed to load bill'}</p>
          <Button variant="outline" size="sm" className="mt-3" onClick={() => refetch()}>Retry</Button>
        </div>
      ) : (
        <BillBody
          bill={bill}
          working={transition.isPending}
          addingClaims={addClaims.isPending}
          canDo={canDo}
          onSubmit={() => transition.mutate({ path: 'submit', verb: 'submitted for approval' })}
          onMarkBilled={() => transition.mutate({ path: 'billed', verb: 'marked billed' })}
          onMarkPaid={() => transition.mutate({ path: 'paid', verb: 'marked paid' })}
          onAddClaims={(ids) => addClaims.mutate(ids)}
        />
      )}
    </Dialog>
  );
}

/* ------------------------------------------------------------------ */
/* Two-pane body                                                       */
/* ------------------------------------------------------------------ */

interface BillBodyProps {
  bill: CustomerBillDto;
  working: boolean;
  addingClaims: boolean;
  /** Action permission check — defaults to allow-all when not provided. */
  canDo?: (action: string) => boolean;
  onSubmit: () => void;
  onMarkBilled: () => void;
  onMarkPaid: () => void;
  onAddClaims: (claimIds: string[]) => void;
}

function BillBody({ bill, working, addingClaims, canDo, onSubmit, onMarkBilled, onMarkPaid, onAddClaims }: BillBodyProps) {
  const sortedLines = useMemo(
    () => [...bill.lines].sort((a, b) => a.sortOrder - b.sortOrder),
    [bill.lines],
  );

  return (
    <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,360px)_1fr]">
      {/* LEFT — header + timeline */}
      <aside className="border-b lg:border-b-0 lg:border-r border-neutral-100 bg-[#FCFAF7] px-6 py-5 space-y-5">
        <div>
          <p className="label-th">Customer</p>
          <p className="mt-1 text-base font-semibold text-[#1C1C1E]">{bill.customerName}</p>
          <p className="font-mono text-xs text-neutral-400">{bill.customerCode}</p>
        </div>

        <div className="flex items-center gap-2">
          <StatusBadge status={bill.status} />
          {bill.status === 'SUBMITTED' && (
            <span className="text-xs text-neutral-500 italic">awaiting approver</span>
          )}
        </div>

        <Timeline bill={bill} />

        {bill.notes && (
          <div className="rounded-xl border border-neutral-200/70 bg-white p-3">
            <p className="label-th">Notes</p>
            <p className="mt-1 text-sm text-neutral-600 whitespace-pre-wrap">{bill.notes}</p>
          </div>
        )}
      </aside>

      {/* RIGHT — line items + totals + actions */}
      <div className="px-6 py-5 space-y-5">
        <section className="rounded-2xl border border-neutral-200/80 overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-neutral-100 bg-neutral-50/60">
                  <th className="label-th px-4 py-2.5 text-left">Description</th>
                  <th className="label-th px-4 py-2.5 text-right">Qty</th>
                  <th className="label-th px-4 py-2.5 text-right">Unit Price</th>
                  <th className="label-th px-4 py-2.5 text-right">Total</th>
                </tr>
              </thead>
              <tbody>
                {sortedLines.map((line) => (
                  <tr key={line.id} className="border-b border-neutral-50 last:border-0">
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-2">
                        <span className="text-neutral-700">{line.description}</span>
                        {line.sourceKind !== 'ADHOC' && (
                          <StatusBadge tone="neutral" size="sm">{line.sourceKind}</StatusBadge>
                        )}
                      </div>
                    </td>
                    <td className="px-4 py-3 text-right text-neutral-600 tabular-nums">{line.quantity}</td>
                    <td className="px-4 py-3 text-right text-neutral-600 tabular-nums">{formatCurrency(line.unitPrice)}</td>
                    <td className="px-4 py-3 text-right font-semibold text-neutral-800 tabular-nums">{formatCurrency(line.totalPrice)}</td>
                  </tr>
                ))}
                {sortedLines.length === 0 && (
                  <tr>
                    <td colSpan={4} className="px-4 py-8 text-center text-sm text-neutral-400">No line items.</td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
          <dl className="border-t border-neutral-100 bg-neutral-50/40 px-4 py-3 ml-auto flex flex-col gap-1 text-sm">
            <div className="flex justify-between gap-8">
              <dt className="text-neutral-500 font-medium">Subtotal</dt>
              <dd className="font-semibold text-neutral-700 tabular-nums w-28 text-right">{formatCurrency(bill.subtotal)}</dd>
            </div>
            <div className="flex justify-between gap-8">
              <dt className="text-neutral-500 font-medium">GST (9%)</dt>
              <dd className="font-semibold text-neutral-700 tabular-nums w-28 text-right">{formatCurrency(bill.taxAmount)}</dd>
            </div>
            <div className="flex justify-between gap-8 border-t border-neutral-200 pt-1 mt-1">
              <dt className="text-neutral-900 font-bold">Total</dt>
              <dd className="font-bold text-neutral-900 tabular-nums w-28 text-right">{formatCurrency(bill.totalAmount)}</dd>
            </div>
          </dl>
        </section>

        <BillActions
          bill={bill}
          working={working}
          addingClaims={addingClaims}
          canDo={canDo}
          onSubmit={onSubmit}
          onMarkBilled={onMarkBilled}
          onMarkPaid={onMarkPaid}
          onAddClaims={onAddClaims}
        />
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Status-driven action bar                                            */
/* ------------------------------------------------------------------ */

function BillActions({ bill, working, addingClaims, canDo = () => true, onSubmit, onMarkBilled, onMarkPaid, onAddClaims }: BillBodyProps) {
  const notPermittedTitle = 'Not permitted for your role';
  if (bill.status === 'DRAFT') {
    return (
      <div className="space-y-4 border-t border-neutral-100 pt-4">
        <AddClaimsSection bill={bill} adding={addingClaims} canDo={canDo} onAddClaims={onAddClaims} />
        <div className="flex items-center justify-end">
          <Button
            onClick={onSubmit}
            loading={working}
            disabled={bill.lines.length === 0 || !canDo('submit')}
            title={canDo('submit') ? undefined : notPermittedTitle}
          >
            Submit for approval
          </Button>
        </div>
      </div>
    );
  }

  if (bill.status === 'SUBMITTED') {
    return (
      <div className="rounded-xl border border-[var(--color-warm-border)] bg-[#FFFBEB] px-4 py-3 text-sm text-[#92400E]">
        Submitted — awaiting approver. Approval happens in <span className="font-semibold">My Approvals</span>.
      </div>
    );
  }

  if (bill.status === 'APPROVED') {
    return (
      <div className="flex items-center justify-end gap-2 border-t border-neutral-100 pt-4">
        <Button onClick={onMarkBilled} loading={working} disabled={!canDo('mark-billed')} title={canDo('mark-billed') ? undefined : notPermittedTitle}>Mark Billed</Button>
      </div>
    );
  }

  if (bill.status === 'BILLED') {
    return (
      <div className="flex items-center justify-end gap-2 border-t border-neutral-100 pt-4">
        <Button onClick={onMarkPaid} loading={working} disabled={!canDo('mark-paid')} title={canDo('mark-paid') ? undefined : notPermittedTitle}>Mark Paid</Button>
      </div>
    );
  }

  if (bill.status === 'REJECTED') {
    return (
      <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
        <span className="font-semibold">Rejected.</span>{' '}
        {bill.rejectionReason ? bill.rejectionReason : 'No reason provided.'}
      </div>
    );
  }

  if (bill.status === 'PAID') {
    return (
      <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-700">
        Paid in full. This bill is closed.
      </div>
    );
  }

  // CANCELLED
  return (
    <div className="rounded-xl border border-neutral-200 bg-neutral-50 px-4 py-3 text-sm text-neutral-500">
      This bill was cancelled.
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Add approved claims to a DRAFT bill                                 */
/* ------------------------------------------------------------------ */

interface AddClaimsSectionProps {
  bill: CustomerBillDto;
  adding: boolean;
  /** Action permission check — defaults to allow-all when not provided. */
  canDo?: (action: string) => boolean;
  onAddClaims: (claimIds: string[]) => void;
}

function AddClaimsSection({ bill, adding, canDo = () => true, onAddClaims }: AddClaimsSectionProps) {
  const notPermittedTitle = 'Not permitted for your role';
  const [open, setOpen] = useState(false);
  const [selected, setSelected] = useState<Set<string>>(new Set());

  const alreadyLinked = useMemo(
    () =>
      new Set(
        bill.lines.flatMap((l) => (l.sourceKind === 'CLAIM' && l.claimId ? [l.claimId] : [])),
      ),
    [bill.lines],
  );

  const {
    data: claimsData,
    isPending: claimsPending,
    isError: claimsIsError,
    error: claimsError,
    refetch: claimsRefetch,
  } = useQuery<ClaimsResponse>({
    queryKey: ['customer-claims', 'APPROVED'],
    enabled: open,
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

  const toggle = (id: string) =>
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const claims = (claimsData?.data ?? []).filter((c) => !alreadyLinked.has(c.id));

  const confirm = () => {
    if (selected.size === 0) return;
    onAddClaims(Array.from(selected));
    setSelected(new Set());
    setOpen(false);
  };

  if (!open) {
    return (
      <div className="flex items-center justify-between gap-2">
        <p className="text-xs text-neutral-500">Pull in more approved claims, then submit for approval.</p>
        <Button
          variant="command"
          size="sm"
          onClick={() => setOpen(true)}
          disabled={!canDo('add-lines')}
          title={canDo('add-lines') ? undefined : notPermittedTitle}
        >
          + Add approved claims
        </Button>
      </div>
    );
  }

  return (
    <div className="rounded-xl border border-[var(--color-warm-border)] bg-[#FDFBF8] p-3">
      <div className="flex items-center justify-between gap-2 mb-2">
        <p className="label-th">Select approved claims</p>
        <Button variant="ghost" size="compact" onClick={() => { setOpen(false); setSelected(new Set()); }}>Close</Button>
      </div>
      {claimsPending ? (
        <div className="space-y-2">
          <Skeleton className="h-10 w-full rounded-lg" />
          <Skeleton className="h-10 w-full rounded-lg" />
        </div>
      ) : claimsIsError ? (
        <div className="flex items-center justify-between gap-2 text-sm text-red-700">
          <span>{claimsError instanceof Error ? claimsError.message : 'Failed to load claims'}</span>
          <Button variant="ghost" size="compact" onClick={() => claimsRefetch()}>Retry</Button>
        </div>
      ) : claims.length === 0 ? (
        <p className="text-sm text-neutral-400 py-1">No further approved claims available.</p>
      ) : (
        <>
          <ul className="max-h-56 space-y-1.5 overflow-y-auto">
            {claims.map((claim) => {
              const checked = selected.has(claim.id);
              return (
                <li key={claim.id}>
                  <label className="flex cursor-pointer items-center justify-between gap-3 rounded-lg border border-neutral-200/70 bg-white px-3 py-2 hover:border-[var(--color-primary)] hover:bg-[#FDF3E1] transition-colors">
                    <span className="flex min-w-0 items-center gap-2.5">
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggle(claim.id)}
                        className="size-4 shrink-0 rounded border-neutral-300 text-[var(--color-primary)] focus-visible:ring-2 focus-visible:ring-[var(--color-primary)]"
                        aria-label={`Select claim ${claim.claimRef}`}
                      />
                      <span className="min-w-0">
                        <span className="flex items-center gap-2">
                          <span className="font-bold text-primary text-sm">{claim.claimRef}</span>
                          <StatusBadge tone="neutral" size="sm">{claim.category}</StatusBadge>
                        </span>
                        <span className="block truncate text-xs text-neutral-500 mt-0.5">{claim.description || '—'}</span>
                      </span>
                    </span>
                    <span className="shrink-0 font-semibold text-neutral-800 tabular-nums text-sm">{formatCurrency(claim.amount)}</span>
                  </label>
                </li>
              );
            })}
          </ul>
          <div className="mt-3 flex items-center justify-end gap-2">
            <Button variant="outline" size="sm" onClick={() => { setOpen(false); setSelected(new Set()); }}>Cancel</Button>
            <Button
              size="sm"
              onClick={confirm}
              loading={adding}
              disabled={selected.size === 0 || !canDo('add-lines')}
              title={canDo('add-lines') ? undefined : notPermittedTitle}
            >
              Add {selected.size > 0 ? `${selected.size} ` : ''}claim{selected.size === 1 ? '' : 's'}
            </Button>
          </div>
        </>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Pipeline timeline (Draft → Submitted → Approved → Billed → Paid)    */
/* ------------------------------------------------------------------ */

function Timeline({ bill }: { bill: CustomerBillDto }) {
  const isRejected = bill.status === 'REJECTED';
  const isCancelled = bill.status === 'CANCELLED';
  const currentIdx = pipelineIndex(bill.status);

  return (
    <section className="rounded-xl border border-neutral-200/70 bg-white p-4">
      <h4 className="label-section">Status timeline</h4>
      <ol className="mt-3 space-y-3">
        {PIPELINE.map((step, idx) => {
          const stamp = formatStamp(bill[step.dateKey] as string | undefined);
          // A step is "done" if we've reached or passed it (and not in a terminal off-track state past it).
          const reached = currentIdx >= idx && currentIdx >= 0;
          const isCurrent = currentIdx === idx && !isRejected && !isCancelled;
          const dotCls = reached
            ? isCurrent
              ? 'bg-[var(--color-primary)] ring-4 ring-[var(--color-primary-50)]'
              : 'bg-emerald-500'
            : 'bg-neutral-300';
          const isLast = idx === PIPELINE.length - 1;
          return (
            <li key={step.key} className="relative flex items-start gap-3">
              <div className="relative flex flex-col items-center">
                <span className={`mt-1 size-2.5 shrink-0 rounded-full ${dotCls}`} aria-hidden />
                {!isLast && <span className="mt-1 w-px flex-1 bg-neutral-200" style={{ minHeight: 18 }} aria-hidden />}
              </div>
              <div className="min-w-0 flex-1 pb-1">
                <p className={`text-sm font-semibold ${reached ? 'text-neutral-800' : 'text-neutral-400'}`}>{step.label}</p>
                {stamp ? (
                  <p
                    className="mt-0.5 text-[11px] uppercase tracking-section text-neutral-400"
                    suppressHydrationWarning
                  >
                    {stamp}
                  </p>
                ) : (
                  isCurrent && <p className="mt-0.5 text-[11px] uppercase tracking-section text-[var(--color-primary-dark)]">current</p>
                )}
              </div>
            </li>
          );
        })}

        {isRejected && (
          <li className="relative flex items-start gap-3">
            <div className="relative flex flex-col items-center">
              <span className="mt-1 size-2.5 shrink-0 rounded-full bg-red-500" aria-hidden />
            </div>
            <div className="min-w-0 flex-1">
              <p className="text-sm font-semibold text-red-700">Rejected</p>
              {bill.rejectionReason && (
                <p className="mt-1 rounded-md border border-red-200 bg-red-50 px-2 py-1 text-xs text-red-700">
                  {bill.rejectionReason}
                </p>
              )}
            </div>
          </li>
        )}

        {isCancelled && (
          <li className="relative flex items-start gap-3">
            <div className="relative flex flex-col items-center">
              <span className="mt-1 size-2.5 shrink-0 rounded-full bg-neutral-400" aria-hidden />
            </div>
            <div className="min-w-0 flex-1">
              <p className="text-sm font-semibold text-neutral-500">Cancelled</p>
            </div>
          </li>
        )}
      </ol>
    </section>
  );
}

/* ------------------------------------------------------------------ */
/* Loading skeleton                                                    */
/* ------------------------------------------------------------------ */

function DrawerSkeleton() {
  return (
    <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,360px)_1fr]">
      <div className="border-b lg:border-b-0 lg:border-r border-neutral-100 bg-[#FCFAF7] px-6 py-5 space-y-4">
        <Skeleton className="h-4 w-32" />
        <Skeleton className="h-5 w-48" />
        <Skeleton className="h-6 w-24 rounded-full" />
        <Skeleton className="h-48 w-full rounded-xl" />
      </div>
      <div className="px-6 py-5 space-y-4">
        <Skeleton className="h-60 w-full rounded-2xl" />
        <Skeleton className="h-10 w-40 ml-auto rounded-lg" />
      </div>
    </div>
  );
}
