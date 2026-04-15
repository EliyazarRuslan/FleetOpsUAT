'use client';

import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import PageHeader from '@/components/ui/PageHeader';
import EmptyState from '@/components/ui/EmptyState';

interface WorkshopJob {
  id: string;
  vehicleId: string;
  workshopName: string;
  workOrderNumber: string | null;
  repairType: string;
  status: string;
  mileageIn: number | null;
  quotationAmount: number | null;
  quotationStatus: string | null;
  estimatedReadyAt: string | null;
  checkedInAt: string;
  completedAt: string | null;
  notes: string | null;
  daysInWorkshop: number;
  vehicle: { vehicleNumber: string; model: string; vehicleType: string | null; cceOwner: string | null };
  createdBy: { fullName: string } | null;
}

const STATUS_COLORS: Record<string, string> = {
  CHECK_IN: 'bg-sky-100 text-sky-700',
  PENDING: 'bg-amber-100 text-amber-700',
  ONGOING: 'bg-indigo-100 text-indigo-700',
  ADDITIONAL_QUOTE: 'bg-orange-100 text-orange-700',
  COMPLETED: 'bg-emerald-100 text-emerald-700',
  CANCELLED: 'bg-neutral-200 text-neutral-500',
};

const STATUS_TRANSITIONS: Record<string, { value: string; label: string }[]> = {
  CHECK_IN: [{ value: 'PENDING', label: 'Pending Parts' }, { value: 'ONGOING', label: 'Start Repair' }],
  PENDING: [{ value: 'ONGOING', label: 'Start Repair' }],
  ONGOING: [{ value: 'COMPLETED', label: 'Mark Complete' }, { value: 'ADDITIONAL_QUOTE', label: 'Additional Quote' }],
  ADDITIONAL_QUOTE: [{ value: 'ONGOING', label: 'Resume Repair' }],
};

const REPAIR_TYPES = [
  { value: 'SERVICING', label: 'Servicing' },
  { value: 'ACCIDENT_REPAIR', label: 'Accident Repair' },
  { value: 'LTA_INSPECTION', label: 'LTA Inspection' },
  { value: 'GENERAL_REPAIR', label: 'General Repair' },
  { value: 'BODY_WORK', label: 'Body Work' },
];

export default function WorkshopPage() {
  const [showCreate, setShowCreate] = useState(false);
  const [vehicleNumber, setVehicleNumber] = useState('');
  const [workshopName, setWorkshopName] = useState('');
  const [repairType, setRepairType] = useState('SERVICING');
  const [mileageIn, setMileageIn] = useState('');
  const [wsNotes, setWsNotes] = useState('');
  const queryClient = useQueryClient();

  const { data, isLoading } = useQuery<{ success: boolean; data: WorkshopJob[] }>({
    queryKey: ['workshop'],
    queryFn: async () => {
      const res = await fetch('/api/workshop');
      return res.json();
    },
    refetchInterval: 30_000,
  });

  const createMutation = useMutation({
    mutationFn: async (payload: Record<string, unknown>) => {
      const res = await fetch('/api/workshop', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) });
      if (!res.ok) { const err = await res.json(); throw new Error(err.error); }
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['workshop'] });
      queryClient.invalidateQueries({ queryKey: ['fleet'] });
      queryClient.invalidateQueries({ queryKey: ['command-center'] });
      setShowCreate(false);
      setVehicleNumber(''); setWorkshopName(''); setRepairType('SERVICING'); setMileageIn(''); setWsNotes('');
    },
  });

  const updateMutation = useMutation({
    mutationFn: async ({ id, payload }: { id: string; payload: Record<string, unknown> }) => {
      const res = await fetch(`/api/workshop?id=${id}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) });
      if (!res.ok) { const err = await res.json(); throw new Error(err.error); }
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['workshop'] });
      queryClient.invalidateQueries({ queryKey: ['fleet'] });
      queryClient.invalidateQueries({ queryKey: ['command-center'] });
    },
  });

  const jobs = data?.data ?? [];

  return (
    <div className="space-y-5 animate-fade-in">
      <PageHeader
        eyebrow="Workshop"
        title="Workshop job tracker"
        description={`${jobs.length} active jobs • 30s auto-refresh`}
        actions={
          <button
            onClick={() => setShowCreate(true)}
            className="min-h-[40px] rounded-xl bg-charcoal px-4 py-2 text-sm font-medium text-white hover:bg-neutral-800"
          >
            + Check In Vehicle
          </button>
        }
      />

      {showCreate && (
        <div className="card p-5">
          <h3 className="text-sm font-semibold text-charcoal">Check-in Vehicle to Workshop</h3>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              createMutation.mutate({
                vehicleNumber,
                workshopName,
                repairType,
                mileageIn: mileageIn ? parseInt(mileageIn) : undefined,
                notes: wsNotes || undefined,
              });
            }}
            className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4"
          >
            <input type="text" value={vehicleNumber} onChange={(e) => setVehicleNumber(e.target.value.toUpperCase())} placeholder="Vehicle plate" className="h-10 rounded-xl border border-neutral-200 px-3 text-sm focus:border-charcoal focus:outline-none" required />
            <input type="text" value={workshopName} onChange={(e) => setWorkshopName(e.target.value)} placeholder="Workshop name" className="h-10 rounded-xl border border-neutral-200 px-3 text-sm focus:border-charcoal focus:outline-none" required />
            <select value={repairType} onChange={(e) => setRepairType(e.target.value)} className="h-10 rounded-xl border border-neutral-200 px-3 text-sm focus:border-charcoal focus:outline-none">
              {REPAIR_TYPES.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}
            </select>
            <input type="number" value={mileageIn} onChange={(e) => setMileageIn(e.target.value)} placeholder="Mileage in" className="h-10 rounded-xl border border-neutral-200 px-3 text-sm focus:border-charcoal focus:outline-none" />
            <input type="text" value={wsNotes} onChange={(e) => setWsNotes(e.target.value)} placeholder="Notes (optional)" className="sm:col-span-2 h-10 rounded-xl border border-neutral-200 px-3 text-sm focus:border-charcoal focus:outline-none" />
            <div className="sm:col-span-2 flex gap-2">
              <button type="submit" disabled={createMutation.isPending} className="rounded-xl bg-charcoal px-4 py-2 text-sm font-medium text-white hover:bg-neutral-800 disabled:opacity-50">
                {createMutation.isPending ? 'Creating...' : 'Check In'}
              </button>
              <button type="button" onClick={() => setShowCreate(false)} className="rounded-xl border border-neutral-200 px-4 py-2 text-sm text-neutral-600 hover:bg-neutral-50">Cancel</button>
            </div>
            {createMutation.isError && <p className="col-span-4 text-xs text-red-500">{createMutation.error.message}</p>}
          </form>
        </div>
      )}

      <div className="card overflow-hidden p-0">
        {isLoading ? (
          <div className="flex items-center justify-center py-20">
            <div className="h-5 w-5 animate-spin rounded-full border-2 border-charcoal border-t-transparent" />
          </div>
        ) : jobs.length === 0 ? (
          <EmptyState
            tone="success"
            title="No active workshop jobs"
            description="Check in a vehicle to start tracking workshop progress."
            action={
              <button
                onClick={() => setShowCreate(true)}
                className="min-h-[40px] rounded-xl border border-neutral-200 px-4 py-2 text-sm font-medium text-charcoal hover:bg-neutral-50"
              >
                + Check In Vehicle
              </button>
            }
          />
        ) : (
          <>
            {/* Desktop table */}
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-neutral-100 bg-neutral-50/50">
                    <th className="px-4 py-3 text-left label-th">Vehicle</th>
                    <th className="px-4 py-3 text-left label-th">Workshop</th>
                    <th className="px-4 py-3 text-left label-th">Type</th>
                    <th className="px-4 py-3 text-left label-th">Status</th>
                    <th className="px-4 py-3 text-left label-th">Days In</th>
                    <th className="px-4 py-3 text-left label-th">Est. Ready</th>
                    <th className="px-4 py-3 text-left label-th">Quote</th>
                    <th className="px-4 py-3 text-left label-th">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-neutral-100">
                  {jobs.map((j) => (
                    <tr key={j.id} className="hover:bg-neutral-50/50 transition-colors">
                      <td className="px-4 py-3">
                        <p className="font-semibold text-charcoal">{j.vehicle.vehicleNumber}</p>
                        <p className="text-xs text-neutral-400 truncate max-w-[160px]">{j.vehicle.model}</p>
                      </td>
                      <td className="px-4 py-3 text-neutral-600">{j.workshopName}</td>
                      <td className="px-4 py-3"><span className="rounded-full bg-neutral-100 px-2 py-0.5 text-[11px] font-medium text-neutral-600">{j.repairType.replace(/_/g, ' ')}</span></td>
                      <td className="px-4 py-3"><span className={`inline-block rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${STATUS_COLORS[j.status] ?? 'bg-neutral-100'}`}>{j.status.replace(/_/g, ' ')}</span></td>
                      <td className="px-4 py-3"><span className={`text-sm font-medium ${j.daysInWorkshop >= 7 ? 'text-red-600' : j.daysInWorkshop >= 3 ? 'text-amber-600' : 'text-neutral-600'}`}>{j.daysInWorkshop}d</span></td>
                      <td className="px-4 py-3 text-xs text-neutral-500">{j.estimatedReadyAt ? new Date(j.estimatedReadyAt).toLocaleDateString('en-SG', { day: 'numeric', month: 'short' }) : '—'}</td>
                      <td className="px-4 py-3 text-xs">{j.quotationAmount ? `$${j.quotationAmount.toLocaleString()}` : '—'}{j.quotationStatus && <span className={`ml-1 rounded px-1 py-0.5 text-[10px] ${j.quotationStatus === 'APPROVED' ? 'bg-emerald-100 text-emerald-700' : j.quotationStatus === 'REJECTED' ? 'bg-red-100 text-red-700' : 'bg-amber-100 text-amber-700'}`}>{j.quotationStatus}</span>}</td>
                      <td className="px-4 py-3">{(STATUS_TRANSITIONS[j.status] ?? []).length > 0 && <select aria-label="Change status" className="h-10 rounded-lg border border-neutral-200 bg-white px-2 text-xs text-charcoal focus:border-charcoal focus:outline-none" value="" onChange={(e) => { if (e.target.value) updateMutation.mutate({ id: j.id, payload: { status: e.target.value } }); }}><option value="" disabled>Action...</option>{(STATUS_TRANSITIONS[j.status] ?? []).map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}</select>}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Mobile cards */}
            <div className="md:hidden divide-y divide-neutral-100">
              {jobs.map((j) => (
                <div key={j.id} className="px-4 py-3 space-y-2">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0 flex-1">
                      <p className="font-semibold text-charcoal">{j.vehicle.vehicleNumber}</p>
                      <p className="text-xs text-neutral-500 truncate">{j.vehicle.model}</p>
                    </div>
                    <span className={`shrink-0 inline-block rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${STATUS_COLORS[j.status] ?? 'bg-neutral-100'}`}>{j.status.replace(/_/g, ' ')}</span>
                  </div>
                  <div className="flex flex-wrap gap-x-3 gap-y-1 text-xs text-neutral-500">
                    <span>{j.workshopName}</span>
                    <span className="rounded-full bg-neutral-100 px-2 py-0.5 font-medium text-neutral-600">{j.repairType.replace(/_/g, ' ')}</span>
                    <span className={j.daysInWorkshop >= 7 ? 'text-red-600 font-medium' : j.daysInWorkshop >= 3 ? 'text-amber-600' : ''}>{j.daysInWorkshop}d</span>
                    {j.quotationAmount && <span>${j.quotationAmount.toLocaleString()}</span>}
                  </div>
                  {(STATUS_TRANSITIONS[j.status] ?? []).length > 0 && (
                    <div className="flex flex-wrap gap-2 pt-1">
                      {(STATUS_TRANSITIONS[j.status] ?? []).map((t) => (
                        <button key={t.value} onClick={() => updateMutation.mutate({ id: j.id, payload: { status: t.value } })} className="min-h-[36px] rounded-lg border border-neutral-200 px-3 py-1.5 text-xs font-medium text-charcoal hover:bg-neutral-50">{t.label}</button>
                      ))}
                    </div>
                  )}
                </div>
              ))}
            </div>
          </>
        )}
      </div>
    </div>
  );
}
