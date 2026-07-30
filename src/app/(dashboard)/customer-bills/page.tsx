'use client';

import { useMemo, useState } from 'react';
import { useQuery, keepPreviousData } from '@tanstack/react-query';
import PageHeader from '@/components/ui/PageHeader';
import ExportButton from '@/components/ui/ExportButton';
import Button from '@/components/ui/Button';
import Input from '@/components/ui/Input';
import Select from '@/components/ui/Select';
import StatCard from '@/components/ui/StatCard';
import StatusBadge from '@/components/ui/StatusBadge';
import EmptyState from '@/components/ui/EmptyState';
import ErrorInlineAlert from '@/components/ui/ErrorInlineAlert';
import { SkeletonTable } from '@/components/ui/Skeleton';
import FAB from '@/components/ui/fab';
import { formatCurrency, formatDate } from '@/lib/utils';
import { useModulePermissions } from '@/hooks/useModulePermissions';
import BillFormModal from './_components/BillFormModal';
import BillDetailDrawer from './_components/BillDetailDrawer';

export type BillStatus =
  | 'DRAFT'
  | 'SUBMITTED'
  | 'APPROVED'
  | 'BILLED'
  | 'PAID'
  | 'REJECTED'
  | 'CANCELLED';

export interface CustomerBillLine {
  id: string;
  sourceKind: 'CLAIM' | 'CHARGE' | 'ADHOC';
  claimId?: string;
  chargeId?: string;
  description: string;
  quantity: number;
  unitPrice: number;
  totalPrice: number;
  sortOrder: number;
}

export interface CustomerBillDto {
  id: string;
  billRef: string;
  customerCode: string;
  customerName: string;
  status: BillStatus;
  subtotal: number;
  taxAmount: number;
  totalAmount: number;
  notes?: string;
  workflowStatus?: string;
  createdAt: string;
  submittedAt?: string;
  approvedAt?: string;
  billedAt?: string;
  paidAt?: string;
  rejectionReason?: string;
  lines: CustomerBillLine[];
}

const BILL_STATUS_OPTIONS: { label: string; value: string }[] = [
  { label: 'All Statuses', value: '' },
  { label: 'Draft', value: 'DRAFT' },
  { label: 'Submitted', value: 'SUBMITTED' },
  { label: 'Approved', value: 'APPROVED' },
  { label: 'Billed', value: 'BILLED' },
  { label: 'Paid', value: 'PAID' },
  { label: 'Rejected', value: 'REJECTED' },
  { label: 'Cancelled', value: 'CANCELLED' },
];

interface BillsResponse {
  success: boolean;
  data?: CustomerBillDto[];
  error?: string;
}

/** Short relative age string, e.g. "Today", "3d", "2w". */
function ageLabel(iso: string): string {
  const created = new Date(iso).getTime();
  if (Number.isNaN(created)) return '—';
  const days = Math.floor((Date.now() - created) / 86_400_000);
  if (days <= 0) return 'Today';
  if (days === 1) return '1d';
  if (days < 14) return `${days}d`;
  if (days < 56) return `${Math.floor(days / 7)}w`;
  return `${Math.floor(days / 30)}mo`;
}

export default function CustomerBillsPage() {
  const { canCreate, canDo } = useModulePermissions('customer-bills');
  const [status, setStatus] = useState('');
  const [customerCode, setCustomerCode] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');

  const [showForm, setShowForm] = useState(false);
  const [openBillId, setOpenBillId] = useState<string | null>(null);

  const queryKey = ['customer-bills', { status, customerCode, from, to }] as const;

  const { data, isPending, isError, error, refetch, isFetching } = useQuery<BillsResponse>({
    queryKey,
    queryFn: async () => {
      const params = new URLSearchParams();
      if (status) params.set('status', status);
      if (customerCode.trim()) params.set('customerCode', customerCode.trim());
      if (from) params.set('from', from);
      if (to) params.set('to', to);

      const res = await fetch(`/api/customer-bills?${params.toString()}`);
      if (!res.ok) {
        const errJson = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(errJson.error || `HTTP ${res.status}`);
      }
      let json: BillsResponse;
      try {
        json = (await res.json()) as BillsResponse;
      } catch {
        throw new Error(`HTTP ${res.status}`);
      }
      if (!res.ok || !json.success) {
        throw new Error(json.error || `HTTP ${res.status}`);
      }
      return json;
    },
    placeholderData: keepPreviousData,
    staleTime: 30_000,
    refetchOnWindowFocus: false,
  });

  const bills = useMemo(() => data?.data ?? [], [data]);

  // Pipeline counts — drives the status pipeline stat strip.
  const stats = useMemo(() => {
    const counts = { DRAFT: 0, SUBMITTED: 0, APPROVED: 0, BILLED: 0, PAID: 0 };
    for (const b of bills) {
      if (b.status in counts) counts[b.status as keyof typeof counts] += 1;
    }
    return counts;
  }, [bills]);

  const hasFilters = Boolean(status || customerCode || from || to);

  return (
    <div className="space-y-5 animate-fade-in page-container-fluid">
      <PageHeader
        eyebrow="Finance"
        title="Customer Bills"
        description="Consolidated bill-requests assembled from approved claims and ad-hoc charges"
        actions={
          <>
            <ExportButton
              items={[{ type: 'customer-bills', label: 'Customer Bills' }]}
              disabled={!canDo('export')}
              title={canDo('export') ? undefined : 'Not permitted for your role'}
            />
            {canCreate && (
              <Button onClick={() => setShowForm(true)} className="hidden md:inline-flex">
                + New Bill
              </Button>
            )}
          </>
        }
      />

      {/* Status pipeline — Draft → Submitted → Approved → Billed → Paid */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-4">
        <StatCard
          title="Draft"
          value={stats.DRAFT}
          icon="M11 5H6a2 2 0 00-2 2v11a2 2 0 002 2h11a2 2 0 002-2v-5m-1.414-9.414a2 2 0 112.828 2.828L11.828 15H9v-2.828l8.586-8.586z"
          color="blue"
          tone="info"
        />
        <StatCard
          title="Submitted"
          value={stats.SUBMITTED}
          icon="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z"
          color="yellow"
          tone="warning"
        />
        <StatCard
          title="Approved"
          value={stats.APPROVED}
          icon="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z"
          color="green"
          tone="ready"
        />
        <StatCard
          title="Billed"
          value={stats.BILLED}
          icon="M3 8l7.89 5.26a2 2 0 002.22 0L21 8m-9 13H5a2 2 0 01-2-2V5a2 2 0 012-2h14a2 2 0 012 2v14a2 2 0 01-2 2z"
          color="orange"
          tone="info"
        />
        <StatCard
          title="Paid"
          value={stats.PAID}
          icon="M12 8c-1.657 0-3 .895-3 2s1.343 2 3 2 3 .895 3 2-1.343 2-3 2m0-8c1.11 0 2.08.402 2.599 1M12 8V7m0 1v8m0 0v1m0-1c-1.11 0-2.08-.402-2.599-1M21 12a9 9 0 11-18 0 9 9 0 0118 0z"
          color="green"
          tone="ready"
        />
      </div>

      <div className="flex flex-wrap gap-2 items-end">
        <Select
          value={status}
          onChange={(e) => setStatus(e.target.value)}
          options={BILL_STATUS_OPTIONS}
          className="w-44"
          aria-label="Filter by status"
        />
        <Input
          value={customerCode}
          onChange={(e) => setCustomerCode(e.target.value)}
          placeholder="Customer code…"
          className="w-44"
          aria-label="Filter by customer code"
        />
        <Input
          type="date"
          value={from}
          onChange={(e) => setFrom(e.target.value)}
          className="w-40"
          aria-label="From date"
        />
        <Input
          type="date"
          value={to}
          onChange={(e) => setTo(e.target.value)}
          className="w-40"
          aria-label="To date"
        />
        {hasFilters && (
          <Button
            variant="ghost"
            size="sm"
            onClick={() => { setStatus(''); setCustomerCode(''); setFrom(''); setTo(''); }}
          >
            Clear filters
          </Button>
        )}
      </div>

      {isError && (
        <ErrorInlineAlert
          message={error instanceof Error ? error.message : 'Failed to load customer bills'}
          action={<Button variant="ghost" size="compact" onClick={() => refetch()}>Retry</Button>}
        />
      )}

      {isPending ? (
        <SkeletonTable rows={8} cols={6} />
      ) : bills.length === 0 ? (
        <EmptyState
          title="No customer bills"
          description={hasFilters
            ? 'No bills match the current filters.'
            : 'Create the first bill to consolidate approved claims and ad-hoc charges into a single request.'}
          action={canCreate ? <Button onClick={() => setShowForm(true)}>+ New Bill</Button> : undefined}
        />
      ) : (
        <BillsTable
          bills={bills}
          busy={isFetching}
          onRowClick={(b) => setOpenBillId(b.id)}
        />
      )}

      {canCreate && <FAB label="New Bill" onClick={() => setShowForm(true)} />}

      <BillFormModal open={showForm} onClose={() => setShowForm(false)} />

      <BillDetailDrawer billId={openBillId} onClose={() => setOpenBillId(null)} />
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Bill list — desktop table + mobile cards                            */
/* ------------------------------------------------------------------ */

function workflowHint(b: CustomerBillDto): string | null {
  if (b.status === 'SUBMITTED') return 'awaiting approval';
  if (b.status === 'REJECTED' && b.rejectionReason) return b.rejectionReason;
  return null;
}

interface BillsTableProps {
  bills: CustomerBillDto[];
  busy: boolean;
  onRowClick: (bill: CustomerBillDto) => void;
}

function BillsTable({ bills, busy, onRowClick }: BillsTableProps) {
  return (
    <>
      {/* Desktop table */}
      <div className={`crm-list-table hidden md:block bg-white rounded-2xl border border-neutral-200/80 overflow-visible shadow-sm shadow-neutral-900/[0.03] ${busy ? 'opacity-70 transition-opacity' : ''}`}>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-neutral-100">
                <th className="label-th px-4 py-3 text-left">Bill Ref</th>
                <th className="label-th px-4 py-3 text-left">Customer</th>
                <th className="label-th px-4 py-3 text-left">Status</th>
                <th className="label-th px-4 py-3 text-right">Total</th>
                <th className="label-th px-4 py-3 text-left">Created</th>
                <th className="label-th px-4 py-3 text-right">Age</th>
              </tr>
            </thead>
            <tbody>
              {bills.map((b) => {
                const hint = workflowHint(b);
                return (
                  <tr
                    key={b.id}
                    tabIndex={0}
                    role="button"
                    aria-label={`Open bill ${b.billRef} for ${b.customerName}`}
                    onClick={() => onRowClick(b)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        onRowClick(b);
                      }
                    }}
                    className="border-b border-neutral-50 cursor-pointer hover:bg-amber-50/40 focus-visible:outline-none focus-visible:bg-amber-50/60 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--color-primary)] transition-colors"
                  >
                    <td className="px-4 py-3 font-bold text-primary whitespace-nowrap">{b.billRef}</td>
                    <td className="px-4 py-3">
                      <div className="font-medium text-neutral-700">{b.customerName}</div>
                      <div className="font-mono text-xs text-neutral-400">{b.customerCode}</div>
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex flex-col gap-1 items-start">
                        <StatusBadge status={b.status} />
                        {hint && (
                          <span className="text-[11px] text-neutral-400 italic">{hint}</span>
                        )}
                      </div>
                    </td>
                    <td className="px-4 py-3 text-right font-semibold text-neutral-800 tabular-nums whitespace-nowrap">
                      {formatCurrency(b.totalAmount)}
                    </td>
                    <td className="px-4 py-3 text-neutral-600 font-mono text-xs whitespace-nowrap">{formatDate(b.createdAt)}</td>
                    <td className="px-4 py-3 text-right text-neutral-500 text-xs whitespace-nowrap">{ageLabel(b.createdAt)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Mobile cards */}
      <div className={`md:hidden space-y-3 ${busy ? 'opacity-70 transition-opacity' : ''}`}>
        {bills.map((b) => {
          const hint = workflowHint(b);
          return (
            <button
              key={b.id}
              type="button"
              onClick={() => onRowClick(b)}
              className="w-full text-left bg-white rounded-2xl border border-neutral-200/80 p-4 active:scale-[0.99] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-primary)] transition-transform"
              aria-label={`Open bill ${b.billRef} for ${b.customerName}`}
            >
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="font-bold text-primary text-sm">{b.billRef}</p>
                  <p className="text-xs font-medium text-neutral-600 mt-0.5 truncate">{b.customerName}</p>
                </div>
                <StatusBadge status={b.status} />
              </div>
              {hint && <p className="mt-1.5 text-[11px] text-neutral-400 italic">{hint}</p>}
              <div className="mt-2 flex items-center justify-between">
                <span className="text-sm font-bold text-neutral-900 tabular-nums">{formatCurrency(b.totalAmount)}</span>
                <span className="text-xs text-neutral-400">{ageLabel(b.createdAt)} · {formatDate(b.createdAt)}</span>
              </div>
            </button>
          );
        })}
      </div>
    </>
  );
}
