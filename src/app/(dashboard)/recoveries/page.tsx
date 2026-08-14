'use client';

import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import PageHeader from '@/components/ui/PageHeader';
import EmptyState from '@/components/ui/EmptyState';
import Button from '@/components/ui/Button';
import StatusBadge from '@/components/ui/StatusBadge';
import Spinner from '@/components/ui/spinner';
import CreateJobModal from '@/app/(dashboard)/command-center/_components/CreateJobModal';
import { todaySg } from '@/lib/sgTime';
import RecoveryCasesTable from './_components/RecoveryCasesTable';
import type { BreakdownCase } from './_lib/types';

export default function RecoveriesPage() {
  // Recovery/Breakdown quick-create — same CreateJobModal flow as the planner
  // (Breakdown slot locked, CCR/SRT Job PIC), moved here so Recoveries owns it.
  const [showAddBreakdown, setShowAddBreakdown] = useState(false);
  const queryClient = useQueryClient();

  const { data, isLoading } = useQuery<{ success: boolean; data: BreakdownCase[] }>({
    queryKey: ['breakdowns'],
    queryFn: async () => {
      const res = await fetch('/api/breakdowns?includeResolved=true');
      if (!res.ok) throw new Error(`Failed to load breakdowns (HTTP ${res.status})`);
      return res.json();
    },
    refetchInterval: 15_000,
  });

  const updateMutation = useMutation({
    mutationFn: async ({ id, payload }: { id: string; payload: Record<string, unknown> }) => {
      const res = await fetch(`/api/breakdowns/${id}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) });
      if (!res.ok) { const err = await res.json(); throw new Error(err.error); }
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['breakdowns'] });
      queryClient.invalidateQueries({ queryKey: ['command-center'] });
      queryClient.invalidateQueries({ queryKey: ['fleet'] });
    },
  });

  const cases = data?.data ?? [];
  const openCases = cases.filter((c) => c.status === 'OPEN');
  const resolvedCases = cases.filter((c) => c.status === 'RESOLVED');

  const closeCase = (c: BreakdownCase) => {
    if (!window.confirm(`Close the case for ${c.vehicle.vehicleNumber}? It moves to Resolved.`)) return;
    updateMutation.mutate({ id: c.id, payload: { status: 'RESOLVED' } });
  };

  return (
    <div className="space-y-5 animate-fade-in">
      <PageHeader
        eyebrow="Recoveries"
        title="Breakdown & Recovery"
        description={`${openCases.length} open cases • 15s auto-refresh`}
        actions={
          <button
            type="button"
            onClick={() => setShowAddBreakdown(true)}
            title="Add a Recovery/Breakdown job — goes onto the planner's Breakdown slot and opens a case here"
            className="inline-flex h-9 items-center gap-1.5 rounded-full border border-red-300 bg-red-50 px-3.5 text-xs font-semibold text-red-700 hover:bg-red-100 transition-colors"
          >
            <span className="size-1.5 rounded-full bg-red-600" aria-hidden />
            Recovery/Breakdown
          </button>
        }
      />

      {/* Open Cases */}
      {isLoading ? (
        <div className="flex items-center justify-center py-20"><Spinner /></div>
      ) : openCases.length === 0 ? (
        <EmptyState
          tone="success"
          icon={
            <svg className="size-6" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} aria-hidden>
              <path strokeLinecap="round" strokeLinejoin="round" d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z" />
            </svg>
          }
          title="All clear"
          description={<>No active recovery cases. {resolvedCases.length > 0 && `${resolvedCases.length} resolved today.`}</>}
          action={
            <Button variant="outline" onClick={() => setShowAddBreakdown(true)}>
              Recovery/Breakdown
            </Button>
          }
        />
      ) : (
        <RecoveryCasesTable
          cases={openCases}
          onCloseCase={closeCase}
          closingCaseId={updateMutation.isPending ? updateMutation.variables?.id ?? null : null}
        />
      )}

      {/* Resolved (collapsed) */}
      {resolvedCases.length > 0 && (
        <details className="group">
          <summary className="cursor-pointer text-sm font-semibold text-neutral-400 hover:text-neutral-600">
            {resolvedCases.length} resolved cases
          </summary>
          <div className="mt-3 space-y-2">
            {resolvedCases.slice(0, 20).map((c) => (
              <div key={c.id} className="card flex items-center gap-4 p-4 opacity-70">
                <span className="font-semibold text-charcoal text-sm">{c.vehicle.vehicleNumber}</span>
                <span className="text-xs text-neutral-500 truncate flex-1">{c.summary}</span>
                {c.mobilePhotos && c.mobilePhotos.length > 0 && (
                  <div className="flex items-center gap-1">
                    {c.mobilePhotos.slice(0, 4).map((p) => (
                      <a
                        key={p.id}
                        href={p.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="block size-9 overflow-hidden rounded border border-neutral-200 hover:ring-2 hover:ring-primary"
                      >
                        {/* eslint-disable-next-line @next/next/no-img-element -- evidence thumbnail served from /public/uploads */}
                        <img src={p.url} alt="Mobile evidence" className="size-full object-cover" loading="lazy" /> {/* react-doctor-disable-line react-doctor/nextjs-no-img-element -- user-uploaded evidence thumbnail from /public/uploads; fixed-size, no responsive srcset needed */}
                      </a>
                    ))}
                    {c.mobilePhotos.length > 4 && (
                      <span className="text-xs text-neutral-400">+{c.mobilePhotos.length - 4}</span>
                    )}
                  </div>
                )}
                <StatusBadge status={c.severity} size="sm" />
                <StatusBadge status="RESOLVED" size="sm" />
                {/* react-doctor-disable-next-line react-doctor/rendering-hydration-mismatch-time -- locale formatting of a server-provided ISO string; element already suppresses hydration warning */}
                <span className="text-xs text-neutral-400" suppressHydrationWarning>{c.resolvedAt ? new Date(c.resolvedAt).toLocaleDateString('en-SG', { timeZone: 'Asia/Singapore' }) : ''}</span>
              </div>
            ))}
          </div>
        </details>
      )}

      {/* Recovery/Breakdown quick-create — planner CreateJobModal, Breakdown
          slot locked; the POST replicates the job into a case on this page. */}
      {showAddBreakdown && (
        <CreateJobModal
          date={todaySg()}
          pics={[]}
          breakdownFlow
          onClose={() => setShowAddBreakdown(false)}
          onCreated={() => {
            setShowAddBreakdown(false);
            queryClient.invalidateQueries({ queryKey: ['breakdowns'] });
            queryClient.invalidateQueries({ queryKey: ['breakdowns-open'] });
            queryClient.invalidateQueries({ queryKey: ['detailing'] });
          }}
        />
      )}
    </div>
  );
}
