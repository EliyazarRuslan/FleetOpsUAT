'use client';

import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useState, useId } from 'react';
import { useJobUpdate } from '@/hooks/useJobMutation';
import PageHeader from '@/components/ui/PageHeader';
import EmptyState from '@/components/ui/EmptyState';

interface WashJob {
  id: string;
  title: string;
  status: string;
  washVendor: string | null;
  notes: string | null;
  createdAt: string;
  sourceVehicle: { vehicleNumber: string; model: string } | null;
}

const STATUS_COLORS: Record<string, string> = {
  PENDING: 'bg-amber-100 text-amber-700',
  IN_PROGRESS: 'bg-sky-100 text-sky-700',
  COMPLETED: 'bg-emerald-100 text-emerald-700',
  CANCELLED: 'bg-neutral-200 text-neutral-500',
};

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
          <button
            onClick={() => setShowCreate(true)}
            className="min-h-[40px] rounded-xl bg-charcoal px-4 py-2 text-sm font-medium text-white hover:bg-neutral-800"
          >
            + Schedule Wash
          </button>
        }
      />

      {showCreate && (
        <div className="card p-5">
          <h3 className="text-sm font-semibold text-charcoal">Schedule Vehicle Wash</h3>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              createMutation.mutate({ vehicleNumber, washVendor, notes: notes || undefined });
            }}
            className="mt-4 space-y-3"
          >
            <div className="grid gap-3 sm:grid-cols-3">
              <div>
                <label htmlFor={washVehicleId} className="label-th">Vehicle Plate *</label>
                <input id={washVehicleId} type="text" value={vehicleNumber} onChange={(e) => setVehicleNumber(e.target.value.toUpperCase())} placeholder="e.g. SNU8247B" className="mt-1 h-10 w-full rounded-xl border border-neutral-200 px-3 text-sm focus:border-charcoal focus:outline-none" required />
              </div>
              <div>
                <label htmlFor={washVendorId} className="label-th">Wash Vendor *</label>
                <input id={washVendorId} type="text" value={washVendor} onChange={(e) => setWashVendor(e.target.value)} placeholder="e.g. AutoSpa" className="mt-1 h-10 w-full rounded-xl border border-neutral-200 px-3 text-sm focus:border-charcoal focus:outline-none" required />
              </div>
              <div>
                <label htmlFor={washNotesId} className="label-th">Notes</label>
                <input id={washNotesId} type="text" value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Optional remarks" className="mt-1 h-10 w-full rounded-xl border border-neutral-200 px-3 text-sm focus:border-charcoal focus:outline-none" />
              </div>
            </div>
            {createMutation.isError && <p className="text-xs text-red-600">{createMutation.error.message}</p>}
            <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-2">
              <button type="button" onClick={() => setShowCreate(false)} className="min-h-[40px] rounded-xl border border-neutral-200 px-4 text-sm text-neutral-600 hover:bg-neutral-50">Cancel</button>
              <button type="submit" disabled={createMutation.isPending} className="min-h-[40px] rounded-xl bg-charcoal px-4 text-sm font-medium text-white hover:bg-neutral-800 disabled:opacity-50">
                {createMutation.isPending ? 'Creating...' : 'Schedule Wash'}
              </button>
            </div>
          </form>
        </div>
      )}

      <div className="card overflow-hidden p-0">
        {isLoading ? (
          <div className="flex items-center justify-center py-20"><div className="h-5 w-5 animate-spin rounded-full border-2 border-charcoal border-t-transparent" /></div>
        ) : jobs.length === 0 ? (
          <EmptyState
            title="No wash jobs yet"
            description="Schedule a wash to start tracking vehicles heading to vendors."
            action={
              <button
                onClick={() => setShowCreate(true)}
                className="min-h-[40px] rounded-xl border border-neutral-200 px-4 py-2 text-sm font-medium text-charcoal hover:bg-neutral-50"
              >
                + Schedule Wash
              </button>
            }
          />
        ) : (
          <>
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-neutral-100 bg-neutral-50/50">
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
                    <tr key={j.id} className="hover:bg-neutral-50/50 transition-colors">
                      <td className="px-4 py-3">
                        <p className="font-semibold text-charcoal">{j.sourceVehicle?.vehicleNumber ?? '—'}</p>
                        <p className="text-xs text-neutral-400 truncate max-w-[160px]">{j.sourceVehicle?.model}</p>
                      </td>
                      <td className="px-4 py-3 text-neutral-600">{j.washVendor ?? '—'}</td>
                      <td className="px-4 py-3 text-xs text-neutral-500 max-w-[200px] truncate">{j.notes ?? '—'}</td>
                      <td className="px-4 py-3 text-xs text-neutral-500">{new Date(j.createdAt).toLocaleDateString('en-SG', { day: 'numeric', month: 'short' })}</td>
                      <td className="px-4 py-3"><span className={`inline-block rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${STATUS_COLORS[j.status] ?? 'bg-neutral-100'}`}>{j.status.replace(/_/g, ' ')}</span></td>
                      <td className="px-4 py-3">
                        {j.status === 'PENDING' && <button onClick={() => updateJob.mutate({ jobId: j.id, payload: { status: 'IN_PROGRESS' } })} className="min-h-[36px] rounded-lg bg-sky-100 px-3 py-1.5 text-xs font-medium text-sky-700 hover:bg-sky-200">Start</button>}
                        {j.status === 'IN_PROGRESS' && <button onClick={() => updateJob.mutate({ jobId: j.id, payload: { status: 'COMPLETED' } })} className="min-h-[36px] rounded-lg bg-emerald-100 px-3 py-1.5 text-xs font-medium text-emerald-700 hover:bg-emerald-200">Complete</button>}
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
                    <span className={`shrink-0 inline-block rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${STATUS_COLORS[j.status] ?? 'bg-neutral-100'}`}>{j.status.replace(/_/g, ' ')}</span>
                  </div>
                  <div className="flex flex-wrap gap-x-3 gap-y-1 text-xs text-neutral-500">
                    {j.washVendor && <span>{j.washVendor}</span>}
                    <span>{new Date(j.createdAt).toLocaleDateString('en-SG', { day: 'numeric', month: 'short' })}</span>
                  </div>
                  {j.status === 'PENDING' && <button onClick={() => updateJob.mutate({ jobId: j.id, payload: { status: 'IN_PROGRESS' } })} className="min-h-[36px] rounded-lg bg-sky-100 px-3 py-1.5 text-xs font-medium text-sky-700 hover:bg-sky-200">Start</button>}
                  {j.status === 'IN_PROGRESS' && <button onClick={() => updateJob.mutate({ jobId: j.id, payload: { status: 'COMPLETED' } })} className="min-h-[36px] rounded-lg bg-emerald-100 px-3 py-1.5 text-xs font-medium text-emerald-700 hover:bg-emerald-200">Complete</button>}
                </div>
              ))}
            </div>
          </>
        )}
      </div>
    </div>
  );
}
