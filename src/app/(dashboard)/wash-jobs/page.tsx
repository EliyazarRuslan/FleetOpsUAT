'use client';

import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { useJobUpdate } from '@/hooks/useJobMutation';
import Page from '@/components/ui/Page';
import PageHeader from '@/components/ui/PageHeader';
import ExportButton from '@/components/ui/ExportButton';
import EmptyState from '@/components/ui/EmptyState';
import ErrorState from '@/components/ui/ErrorState';
import Button from '@/components/ui/Button';
import StatusBadge from '@/components/ui/StatusBadge';
import Spinner from '@/components/ui/spinner';
import { PlateCell, TruncCell } from '@/components/ui/table';
import { fmtDate } from '@/lib/format/date';
import WashJobFormModal from './_components/WashJobFormModal';

interface WashJob {
  id: string;
  title: string;
  status: string;
  washVendor: string | null;
  notes: string | null;
  createdAt: string;
  sourceVehicle: { vehicleNumber: string; model: string } | null;
}

export default function WashJobsPage() {
  const [showCreate, setShowCreate] = useState(false);
  const updateJob = useJobUpdate();

  const { data, isLoading, isError, error, refetch } = useQuery<{ success: boolean; data: WashJob[] }>({
    queryKey: ['wash-jobs'],
    queryFn: async () => {
      const res = await fetch('/api/wash-jobs');
      if (!res.ok) throw new Error('Failed to load wash jobs');
      return res.json();
    },
  });

  const jobs = data?.data ?? [];
  const pending = jobs.filter((j) => j.status === 'PENDING');
  const active = jobs.filter((j) => j.status === 'IN_PROGRESS');
  const completed = jobs.filter((j) => j.status === 'COMPLETED');

  return (
    <Page>
      <PageHeader
        title="Wash jobs"
        description={`${pending.length} pending • ${active.length} in progress • ${completed.length} completed`}
        actions={
          <>
            <ExportButton items={[{ type: 'wash-jobs', label: 'Wash jobs' }]} rowCount={data ? jobs.length : undefined} />
            <Button onClick={() => setShowCreate(true)}>
              + Schedule wash
            </Button>
          </>
        }
      />

      {showCreate && <WashJobFormModal onClose={() => setShowCreate(false)} />}

      <div className="card overflow-hidden p-0">
        {isLoading ? (
          <div className="flex items-center justify-center py-20"><Spinner /></div>
        ) : isError ? (
          <ErrorState bare what="wash jobs" error={error} onRetry={refetch} />
        ) : jobs.length === 0 ? (
          <EmptyState
            bare
            title="No wash jobs yet"
            description="Schedule a wash to start tracking vehicles heading to vendors."
            action={
              <Button variant="outline" onClick={() => setShowCreate(true)}>
                + Schedule wash
              </Button>
            }
          />
        ) : (
          <>
            <div className="crm-list-table hidden md:block overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-neutral-100">
                    <th className="px-4 py-3 text-left label-th">Vehicle</th>
                    <th className="px-4 py-3 text-left label-th">Vendor</th>
                    <th className="px-4 py-3 text-left label-th">Notes</th>
                    <th className="px-4 py-3 text-left label-th">Created</th>
                    <th className="px-4 py-3 text-left label-th">Status</th>
                    <th className="px-4 py-3 text-left label-th">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-neutral-100">
                  {jobs.map((j) => (
                    <tr key={j.id} className="hover:bg-[var(--status-warning-bg)]/30 transition-colors">
                      <td className="px-4 py-3">
                        <p><PlateCell plate={j.sourceVehicle?.vehicleNumber} className="font-semibold" /></p>
                        <p className="text-xs text-neutral-500 truncate max-w-[160px]">{j.sourceVehicle?.model}</p>
                      </td>
                      <td className="px-4 py-3 text-neutral-600">{j.washVendor ?? '—'}</td>
                      <td className="px-4 py-3 text-xs text-neutral-500 max-w-[200px]"><TruncCell text={j.notes} className="max-w-[200px]" /></td>
                      <td className="px-4 py-3 text-xs text-neutral-500 whitespace-nowrap tabular-nums">{fmtDate(j.createdAt, '—')}</td>
                      <td className="px-4 py-3"><StatusBadge status={j.status} size="sm" /></td>
                      <td className="px-4 py-3">
                        {j.status === 'PENDING' && <Button size="compact" variant="outline" onClick={() => updateJob.mutate({ jobId: j.id, payload: { status: 'IN_PROGRESS' } })} className="bg-[var(--status-info-bg)] text-[var(--status-info-fg)] border-[var(--status-info-border)] hover:bg-[var(--status-info-border)]">Start</Button>}
                        {j.status === 'IN_PROGRESS' && <Button size="compact" variant="outline" onClick={() => updateJob.mutate({ jobId: j.id, payload: { status: 'COMPLETED' } })} className="bg-[var(--status-success-bg)] text-[var(--status-success-fg)] border-[var(--status-success-border)] hover:bg-[var(--status-success-border)]">Complete</Button>}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="md:hidden divide-y divide-neutral-100">
              {jobs.map((j) => (
                <div key={j.id} className="px-4 py-3 space-y-2">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0 flex-1">
                      <p><PlateCell plate={j.sourceVehicle?.vehicleNumber} className="font-semibold" /></p>
                      <p className="text-xs text-neutral-500 truncate">{j.sourceVehicle?.model}</p>
                    </div>
                    <StatusBadge status={j.status} size="sm" className="shrink-0" />
                  </div>
                  <div className="flex flex-wrap gap-x-3 gap-y-1 text-xs text-neutral-500">
                    {j.washVendor && <span>{j.washVendor}</span>}
                    <span className="tabular-nums">{fmtDate(j.createdAt, '—')}</span>
                  </div>
                  {j.status === 'PENDING' && <Button size="compact" variant="outline" onClick={() => updateJob.mutate({ jobId: j.id, payload: { status: 'IN_PROGRESS' } })} className="bg-[var(--status-info-bg)] text-[var(--status-info-fg)] border-[var(--status-info-border)] hover:bg-[var(--status-info-border)]">Start</Button>}
                  {j.status === 'IN_PROGRESS' && <Button size="compact" variant="outline" onClick={() => updateJob.mutate({ jobId: j.id, payload: { status: 'COMPLETED' } })} className="bg-[var(--status-success-bg)] text-[var(--status-success-fg)] border-[var(--status-success-border)] hover:bg-[var(--status-success-border)]">Complete</Button>}
                </div>
              ))}
            </div>
          </>
        )}
      </div>
    </Page>
  );
}
