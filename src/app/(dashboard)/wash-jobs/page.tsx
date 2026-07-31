'use client';

import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useState, useId } from 'react';
import { useJobUpdate } from '@/hooks/useJobMutation';
import PageHeader from '@/components/ui/PageHeader';
import ExportButton from '@/components/ui/ExportButton';
import EmptyState from '@/components/ui/EmptyState';
import Input from '@/components/ui/Input';
import Button from '@/components/ui/Button';
import StatusBadge from '@/components/ui/StatusBadge';
import Spinner from '@/components/ui/spinner';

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
  const [vehicleNumber, setVehicleNumber] = useState('');
  const [washVendor, setWashVendor] = useState('');
  const [notes, setNotes] = useState('');
  const queryClient = useQueryClient();
  const washVehicleId = useId();
  const washVendorId = useId();
  const washNotesId = useId();
  const updateJob = useJobUpdate();

  const { data, isLoading } = useQuery<{ success: boolean; data: WashJob[] }>({
    queryKey: ['wash-jobs'],
    queryFn: async () => {
      const res = await fetch('/api/wash-jobs');
      if (!res.ok) throw new Error('Failed to load wash jobs');
      return res.json();
    },
  });

  const createMutation = useMutation({
    mutationFn: async (payload: Record<string, unknown>) => {
      const res = await fetch('/api/wash-jobs', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) });
      if (!res.ok) { const err = await res.json(); throw new Error(err.error); }
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['wash-jobs'] });
      setShowCreate(false);
      setVehicleNumber(''); setWashVendor(''); setNotes('');
    },
  });

  const jobs = data?.data ?? [];
  const pending = jobs.filter((j) => j.status === 'PENDING');
  const active = jobs.filter((j) => j.status === 'IN_PROGRESS');
  const completed = jobs.filter((j) => j.status === 'COMPLETED');

  return (
    <div className="space-y-5 animate-fade-in">
      <PageHeader
        eyebrow="Wash Jobs"
        title="Vehicle wash tracking"
        description={`${pending.length} pending • ${active.length} in progress • ${completed.length} completed`}
        actions={
          <>
            <ExportButton items={[{ type: 'wash-jobs', label: 'Wash Jobs' }]} />
            <Button onClick={() => setShowCreate(true)}>
              + Schedule Wash
            </Button>
          </>
        }
      />

      {showCreate && (
        <div className="card p-5">
          <h3 className="text-sm font-semibold text-charcoal">Schedule Vehicle Wash</h3>
          <form
            onSubmit={(e) => {
              // react-doctor-disable-next-line react-doctor/no-prevent-default -- client-only form using TanStack Query mutation, no SSR submission
              e.preventDefault();
              createMutation.mutate({ vehicleNumber, washVendor, notes: notes || undefined });
            }}
            className="mt-4 space-y-3"
          >
            <div className="grid gap-3 sm:grid-cols-3">
              <Input id={washVehicleId} label="Vehicle Plate" required type="text" value={vehicleNumber} onChange={(e) => setVehicleNumber(e.target.value.toUpperCase())} placeholder="e.g. SNU8247B" />
              <Input id={washVendorId} label="Wash Vendor" required type="text" value={washVendor} onChange={(e) => setWashVendor(e.target.value)} placeholder="e.g. AutoSpa" />
              <Input id={washNotesId} label="Notes" type="text" value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Optional remarks" />
            </div>
            {createMutation.isError && <p className="text-xs text-red-600">{createMutation.error.message}</p>}
            <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-2">
              <Button variant="outline" onClick={() => setShowCreate(false)}>Cancel</Button>
              <Button type="submit" disabled={createMutation.isPending}>
                {createMutation.isPending ? 'Creating...' : 'Schedule Wash'}
              </Button>
            </div>
          </form>
        </div>
      )}

      <div className="card overflow-hidden p-0">
        {isLoading ? (
          <div className="flex items-center justify-center py-20"><Spinner /></div>
        ) : jobs.length === 0 ? (
          <EmptyState
            bare
            title="No wash jobs yet"
            description="Schedule a wash to start tracking vehicles heading to vendors."
            action={
              <Button variant="outline" onClick={() => setShowCreate(true)}>
                + Schedule Wash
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
                    <tr key={j.id} className="hover:bg-amber-50/30 transition-colors">
                      <td className="px-4 py-3">
                        <p className="font-semibold text-charcoal">{j.sourceVehicle?.vehicleNumber ?? '—'}</p>
                        <p className="text-xs text-neutral-400 truncate max-w-[160px]">{j.sourceVehicle?.model}</p>
                      </td>
                      <td className="px-4 py-3 text-neutral-600">{j.washVendor ?? '—'}</td>
                      <td className="px-4 py-3 text-xs text-neutral-500 max-w-[200px] truncate">{j.notes ?? '—'}</td>
                      {/* react-doctor-disable-next-line react-doctor/rendering-hydration-mismatch-time -- locale formatting of a server-provided ISO string; element already suppresses hydration warning */}
                      <td className="px-4 py-3 text-xs text-neutral-500" suppressHydrationWarning>{new Date(j.createdAt).toLocaleDateString('en-SG', { day: 'numeric', month: 'short', timeZone: 'Asia/Singapore' })}</td>
                      <td className="px-4 py-3"><StatusBadge status={j.status} size="sm" /></td>
                      <td className="px-4 py-3">
                        {j.status === 'PENDING' && <Button size="compact" variant="outline" onClick={() => updateJob.mutate({ jobId: j.id, payload: { status: 'IN_PROGRESS' } })} className="bg-sky-100 text-sky-700 border-sky-200 hover:bg-sky-200">Start</Button>}
                        {j.status === 'IN_PROGRESS' && <Button size="compact" variant="outline" onClick={() => updateJob.mutate({ jobId: j.id, payload: { status: 'COMPLETED' } })} className="bg-emerald-100 text-emerald-700 border-emerald-200 hover:bg-emerald-200">Complete</Button>}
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
                      <p className="font-semibold text-charcoal">{j.sourceVehicle?.vehicleNumber ?? '—'}</p>
                      <p className="text-xs text-neutral-500 truncate">{j.sourceVehicle?.model}</p>
                    </div>
                    <StatusBadge status={j.status} size="sm" className="shrink-0" />
                  </div>
                  <div className="flex flex-wrap gap-x-3 gap-y-1 text-xs text-neutral-500">
                    {j.washVendor && <span>{j.washVendor}</span>}
                    {/* react-doctor-disable-next-line react-doctor/rendering-hydration-mismatch-time -- locale formatting of a server-provided ISO string; element already suppresses hydration warning */}
                    <span suppressHydrationWarning>{new Date(j.createdAt).toLocaleDateString('en-SG', { day: 'numeric', month: 'short', timeZone: 'Asia/Singapore' })}</span>
                  </div>
                  {j.status === 'PENDING' && <Button size="compact" variant="outline" onClick={() => updateJob.mutate({ jobId: j.id, payload: { status: 'IN_PROGRESS' } })} className="bg-sky-100 text-sky-700 border-sky-200 hover:bg-sky-200">Start</Button>}
                  {j.status === 'IN_PROGRESS' && <Button size="compact" variant="outline" onClick={() => updateJob.mutate({ jobId: j.id, payload: { status: 'COMPLETED' } })} className="bg-emerald-100 text-emerald-700 border-emerald-200 hover:bg-emerald-200">Complete</Button>}
                </div>
              ))}
            </div>
          </>
        )}
      </div>
    </div>
  );
}
