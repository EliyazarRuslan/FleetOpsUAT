'use client';

import { useMemo, useState } from 'react';
import { useQuery, keepPreviousData } from '@tanstack/react-query';
import Button from '@/components/ui/Button';
import Input from '@/components/ui/Input';
import Select from '@/components/ui/Select';
import StatCard from '@/components/ui/StatCard';
import StatusBadge from '@/components/ui/StatusBadge';
import EmptyState from '@/components/ui/EmptyState';
import ErrorInlineAlert from '@/components/ui/ErrorInlineAlert';
import { SkeletonTable } from '@/components/ui/Skeleton';
import { formatCurrency, formatDate } from '@/lib/utils';
import ClaimReviewModal from './ClaimReviewModal';
import {
  CATEGORY_OPTIONS,
  CATEGORY_TONE,
  STATUS_OPTIONS,
  STATUS_TONE,
  humanizeCategory,
  type ClaimCategory,
  type ClaimStatus,
  type CustomerClaimDto,
} from './claimTypes';

interface ClaimsResponse {
  success: boolean;
  data: CustomerClaimDto[];
  error?: string;
}

function PhotoCount({ count }: { count: number }) {
  return (
    <span className="inline-flex items-center gap-1 text-xs text-neutral-500" title={`${count} photo${count === 1 ? '' : 's'}`}>
      <svg className="size-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5} aria-hidden>
        <path
          strokeLinecap="round"
          strokeLinejoin="round"
          d="M2.25 15.75l5.159-5.159a2.25 2.25 0 013.182 0l5.159 5.159m-1.5-1.5l1.409-1.409a2.25 2.25 0 013.182 0l2.909 2.909m-18 3.75h16.5a1.5 1.5 0 001.5-1.5V6a1.5 1.5 0 00-1.5-1.5H3.75A1.5 1.5 0 002.25 6v12a1.5 1.5 0 001.5 1.5zm10.5-11.25h.008v.008h-.008V8.25zm.375 0a.375.375 0 11-.75 0 .375.375 0 01.75 0z"
        />
      </svg>
      {count}
    </span>
  );
}

/** Compact relative age, e.g. "3d", "5h", "just now". */
function ageLabel(iso: string): string {
  const then = new Date(iso).getTime();
  if (Number.isNaN(then)) return '—';
  const diffMs = Date.now() - then;
  if (diffMs < 60_000) return 'just now';
  const mins = Math.floor(diffMs / 60_000);
  if (mins < 60) return `${mins}m`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours}h`;
  const days = Math.floor(hours / 24);
  return `${days}d`;
}

export default function ClaimsTab() {
  const [status, setStatus] = useState<ClaimStatus | ''>('');
  const [category, setCategory] = useState<ClaimCategory | ''>('');
  const [customerCode, setCustomerCode] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');

  const [activeClaimId, setActiveClaimId] = useState<string | null>(null);

  const filters = { status, category, customerCode, from, to };
  const queryKey = ['customer-claims', filters] as const;

  const { data, isPending, isError, error, refetch, isFetching } = useQuery<ClaimsResponse>({
    queryKey,
    queryFn: async () => {
      const params = new URLSearchParams();
      if (status) params.set('status', status);
      if (category) params.set('category', category);
      if (customerCode.trim()) params.set('customerCode', customerCode.trim());
      if (from) params.set('from', from);
      if (to) params.set('to', to);

      const res = await fetch(`/api/customer-claims?${params.toString()}`);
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
      if (!res.ok || !json.success) {
        throw new Error(json.error || `HTTP ${res.status}`);
      }
      return json;
    },
    placeholderData: keepPreviousData,
    staleTime: 30_000,
    refetchInterval: 30_000,
    refetchOnWindowFocus: false,
  });

  const claims = useMemo(() => data?.data ?? [], [data]);

  const stats = useMemo(() => {
    let submitted = 0;
    let approved = 0;
    let rejected = 0;
    let billed = 0;
    for (const c of claims) {
      if (c.status === 'SUBMITTED') submitted += 1;
      else if (c.status === 'APPROVED') approved += 1;
      else if (c.status === 'REJECTED') rejected += 1;
      else if (c.status === 'BILLED') billed += 1;
    }
    return { submitted, approved, rejected, billed };
  }, [claims]);

  const hasFilters = Boolean(status || category || customerCode || from || to);

  const clearFilters = () => {
    setStatus('');
    setCategory('');
    setCustomerCode('');
    setFrom('');
    setTo('');
  };

  return (
    <div className="space-y-5">
      {/* Stat cards */}
      <div className="signature-stats grid grid-cols-2 gap-4 md:grid-cols-4">
        <StatCard
          title="Submitted"
          value={stats.submitted}
          icon="M3 8l7.89 5.26a2 2 0 002.22 0L21 8m-9 13H5a2 2 0 01-2-2V5a2 2 0 012-2h14a2 2 0 012 2v14a2 2 0 01-2 2z"
          color="blue"
        />
        <StatCard
          title="Approved"
          value={stats.approved}
          icon="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z"
          color="green"
        />
        <StatCard
          title="Rejected"
          value={stats.rejected}
          icon="M10 14l2-2m0 0l2-2m-2 2l-2-2m2 2l2 2m7-2a9 9 0 11-18 0 9 9 0 0118 0z"
          color="red"
        />
        <StatCard
          title="Billed"
          value={stats.billed}
          icon="M12 8c-1.657 0-3 .895-3 2s1.343 2 3 2 3 .895 3 2-1.343 2-3 2m0-8c1.11 0 2.08.402 2.599 1M12 8V7m0 1v8m0 0v1m0-1c-1.11 0-2.08-.402-2.599-1M21 12a9 9 0 11-18 0 9 9 0 0118 0z"
          color="orange"
        />
      </div>

      {/* Filter bar */}
      <div className="flex flex-wrap items-end gap-2">
        <Select
          value={status}
          onChange={(e) => setStatus(e.target.value as ClaimStatus | '')}
          options={STATUS_OPTIONS.map((s) => ({ label: s.label, value: s.value }))}
          className="w-40"
          aria-label="Filter by status"
        />
        <Select
          value={category}
          onChange={(e) => setCategory(e.target.value as ClaimCategory | '')}
          options={[
            { label: 'All Categories', value: '' },
            ...CATEGORY_OPTIONS.map((c) => ({ label: c.label, value: c.value })),
          ]}
          className="w-44"
          aria-label="Filter by category"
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
          <Button variant="ghost" size="sm" onClick={clearFilters}>
            Clear filters
          </Button>
        )}
      </div>

      {isError && (
        <ErrorInlineAlert
          message={error instanceof Error ? error.message : 'Failed to load field claims'}
          action={
            <Button variant="ghost" size="compact" onClick={() => void refetch()}>
              Retry
            </Button>
          }
        />
      )}

      {isPending ? (
        <SkeletonTable rows={8} cols={7} />
      ) : claims.length === 0 ? (
        <EmptyState
          title="No field claims"
          description={
            hasFilters
              ? 'No claims match the current filters.'
              : 'Field claims submitted by claimants will appear here for review.'
          }
        />
      ) : (
        <>
          {/* Desktop table */}
          <div className="crm-list-table hidden overflow-hidden rounded-2xl border border-neutral-200/80 bg-surface-raised shadow-sm shadow-neutral-900/[0.03] md:block">
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-neutral-100">
                    <th className="label-th px-4 py-3 text-left">Ref</th>
                    <th className="label-th px-4 py-3 text-left">Category</th>
                    <th className="label-th px-4 py-3 text-right">Amount</th>
                    <th className="label-th px-4 py-3 text-left">Claimant</th>
                    <th className="label-th px-4 py-3 text-left">Status</th>
                    <th className="label-th px-4 py-3 text-left">Photos</th>
                    <th className="label-th px-4 py-3 text-right">Age</th>
                  </tr>
                </thead>
                <tbody>
                  {claims.map((c) => (
                    <tr
                      key={c.id}
                      onClick={() => setActiveClaimId(c.id)}
                      tabIndex={0}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          setActiveClaimId(c.id);
                        }
                      }}
                      className="cursor-pointer border-b border-neutral-50 transition-colors hover:bg-[var(--status-warning-bg)]/30 focus-visible:bg-[var(--status-warning-bg)]/40 focus-visible:outline-none"
                      aria-label={`Review claim ${c.claimRef}`}
                    >
                      <td className="px-4 py-3 font-bold text-primary-accessible">{c.claimRef}</td>
                      <td className="px-4 py-3">
                        <StatusBadge tone={CATEGORY_TONE[c.category]} size="sm">
                          {humanizeCategory(c.category)}
                        </StatusBadge>
                      </td>
                      <td className="px-4 py-3 text-right font-semibold tabular-nums text-neutral-700">
                        {formatCurrency(Number(c.amount))}
                      </td>
                      <td className="px-4 py-3">
                        <div className="font-medium text-neutral-700">{c.claimantName || '—'}</div>
                        <div className="font-mono text-xs text-neutral-400">{c.claimantEmail || ''}</div>
                      </td>
                      <td className="px-4 py-3">
                        <StatusBadge status={c.status} tone={STATUS_TONE[c.status]} />
                      </td>
                      <td className="px-4 py-3">
                        <PhotoCount count={c.photos?.length ?? 0} />
                      </td>
                      <td className="px-4 py-3 text-right font-mono text-xs text-neutral-500">
                        {ageLabel(c.createdAt)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* Mobile cards */}
          <div className="space-y-3 md:hidden">
            {claims.map((c) => (
              <button
                key={c.id}
                type="button"
                onClick={() => setActiveClaimId(c.id)}
                className="block w-full rounded-2xl border border-neutral-200/80 bg-surface-raised p-4 text-left transition-colors active:bg-neutral-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-primary)] focus-visible:ring-offset-2"
                aria-label={`Review claim ${c.claimRef}`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <p className="text-sm font-bold text-primary-accessible">{c.claimRef}</p>
                    <p className="mt-0.5 text-xs text-neutral-500">{c.claimantName || '—'}</p>
                  </div>
                  <StatusBadge status={c.status} tone={STATUS_TONE[c.status]} />
                </div>
                <div className="mt-2 flex items-center justify-between">
                  <StatusBadge tone={CATEGORY_TONE[c.category]} size="sm">
                    {humanizeCategory(c.category)}
                  </StatusBadge>
                  <span className="text-sm font-bold tabular-nums text-ink">
                    {formatCurrency(Number(c.amount))}
                  </span>
                </div>
                <div className="mt-3 flex items-center justify-between border-t border-neutral-100 pt-3 text-xs text-neutral-400">
                  <PhotoCount count={c.photos?.length ?? 0} />
                  <span className="font-mono">{ageLabel(c.createdAt)} · {formatDate(c.createdAt)}</span>
                </div>
              </button>
            ))}
          </div>
        </>
      )}

      {isFetching && !isPending && (
        <p className="text-right text-xs text-neutral-400" aria-live="polite">
          Refreshing…
        </p>
      )}

      <ClaimReviewModal claimId={activeClaimId} onClose={() => setActiveClaimId(null)} />
    </div>
  );
}
