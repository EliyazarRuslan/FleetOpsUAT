'use client';

import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import EmptyState from '@/components/ui/EmptyState';
import StatusDropdown from '@/components/fleet/StatusDropdown';
import DaysOutBadge from '@/components/fleet/DaysOutBadge';
import ServicingBadge from '@/components/fleet/ServicingBadge';
import VehicleDetailDrawer from '@/components/fleet/VehicleDetailDrawer';
import InlineEditCell from '@/components/ui/InlineEditCell';
import { useOverrideUpdate } from '@/hooks/useFleetMutation';
import { getAllowedTransitions, STATUS_LABELS } from '@/server/status/transitions';

interface FleetVehicle {
  id: string;
  vehicleNumber: string;
  model: string;
  vehicleType: string | null;
  vehicleClass: string | null;
  location: string | null;
  workshopPreference: string | null;
  cceOwner: string | null;
  backupOwner: string | null;
  currentStatus: string | null;
  statusSource: string | null;
  dateOut: string | null;
  dateReadyToReturn: string | null;
  workshopName: string | null;
  statusNotes: string | null;
  daysOut: number | null;
  servicingAlert: string | null;
  servicingDays: number | null;
}

interface FleetResponse {
  success: boolean;
  data: FleetVehicle[];
  meta: { total: number; page: number; limit: number; totalPages: number };
}

const STATUS_OPTIONS = [
  { value: '', label: 'All statuses' },
  ...Object.entries(STATUS_LABELS).map(([value, label]) => ({ value, label })),
];

export default function FleetListingTab() {
  const [search, setSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState('');
  const [cceFilter, setCceFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [page, setPage] = useState(1);
  const [selectedVehicleId, setSelectedVehicleId] = useState<string | null>(null);
  const limit = 50;
  const overrideMutation = useOverrideUpdate();

  const queryString = new URLSearchParams({
    ...(search && { q: search }),
    ...(typeFilter && { type: typeFilter }),
    ...(cceFilter && { cce: cceFilter }),
    ...(statusFilter && { status: statusFilter }),
    page: String(page),
    limit: String(limit),
  }).toString();

  const { data, isLoading, isError } = useQuery<FleetResponse>({
    queryKey: ['fleet', search, typeFilter, cceFilter, statusFilter, page],
    queryFn: async () => {
      const res = await fetch(`/api/fleet?${queryString}`);
      if (!res.ok) throw new Error('Failed to fetch');
      return res.json();
    },
  });

  const vehicles = data?.data ?? [];
  const meta = data?.meta ?? { total: 0, page: 1, limit: 50, totalPages: 0 };

  return (
    <>
      {/* Filters */}
      <div className="border-b border-neutral-100 px-4 py-3">
        <div className="grid gap-2 sm:grid-cols-2 lg:flex lg:flex-wrap">
          <input
            type="text"
            value={search}
            onChange={(e) => { setSearch(e.target.value); setPage(1); }}
            placeholder="Search plate, model, CCE..."
            aria-label="Search fleet"
            className="h-9 rounded-lg border border-neutral-200 bg-white px-3 text-xs focus:border-charcoal focus:outline-none sm:col-span-2 lg:max-w-xs lg:flex-1"
          />
          <select value={typeFilter} onChange={(e) => { setTypeFilter(e.target.value); setPage(1); }} aria-label="Filter by type" className="h-9 rounded-lg border border-neutral-200 bg-white px-2 text-xs focus:border-charcoal focus:outline-none">
            <option value="">All types</option>
            <option value="PV">PV</option><option value="CV">CV</option><option value="BV">BV</option>
          </select>
          <select value={statusFilter} onChange={(e) => { setStatusFilter(e.target.value); setPage(1); }} aria-label="Filter by status" className="h-9 rounded-lg border border-neutral-200 bg-white px-2 text-xs focus:border-charcoal focus:outline-none">
            {STATUS_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
          </select>
          <input
            type="text"
            value={cceFilter}
            onChange={(e) => { setCceFilter(e.target.value); setPage(1); }}
            placeholder="Filter CCE..."
            aria-label="Filter by CCE"
            className="h-9 rounded-lg border border-neutral-200 bg-white px-3 text-xs focus:border-charcoal focus:outline-none lg:w-32"
          />
          {(search || typeFilter || cceFilter || statusFilter) && (
            <button onClick={() => { setSearch(''); setTypeFilter(''); setCceFilter(''); setStatusFilter(''); setPage(1); }} className="h-9 rounded-lg bg-neutral-100 px-3 text-xs font-medium text-neutral-600 hover:bg-neutral-200">Clear</button>
          )}
        </div>
      </div>

      {/* Table */}
      {isLoading ? (
        <div className="flex items-center justify-center py-16" role="status" aria-busy="true">
          <div className="h-5 w-5 animate-spin rounded-full border-2 border-charcoal border-t-transparent" />
        </div>
      ) : isError ? (
        <div className="px-4 py-8"><EmptyState tone="error" title="Failed to load fleet" /></div>
      ) : vehicles.length === 0 ? (
        <div className="px-4 py-8"><EmptyState title="No vehicles match" description="Adjust filters." /></div>
      ) : (
        <>
          {/* Desktop */}
          <div className="hidden lg:block overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="bg-neutral-50/80">
                  <th className="px-2 py-2 text-left label-th">Vehicle</th>
                  <th className="px-2 py-2 text-left label-th">Model</th>
                  <th className="px-2 py-2 text-left label-th w-10">Type</th>
                  <th className="px-2 py-2 text-left label-th">CCE</th>
                  <th className="px-2 py-2 text-left label-th">Workshop</th>
                  <th className="px-2 py-2 text-left label-th">Status</th>
                  <th className="px-2 py-2 text-left label-th">Days</th>
                  <th className="px-2 py-2 text-left label-th">SVC Alert</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-neutral-100">
                {vehicles.map((v) => (
                  <tr key={v.id} className="hover:bg-neutral-50/50">
                    <td className="px-2 py-2">
                      <button type="button" onClick={() => setSelectedVehicleId(v.id)} aria-label={`Open ${v.vehicleNumber}`} className="font-bold text-charcoal hover:underline underline-offset-2">{v.vehicleNumber}</button>
                    </td>
                    <td className="px-2 py-2 text-neutral-600 max-w-[180px] truncate" title={v.model}>{v.model}</td>
                    <td className="px-2 py-2">
                      {v.vehicleType && <span className={`inline-block rounded-md px-1.5 py-0.5 text-[10px] font-semibold ${v.vehicleType === 'PV' ? 'bg-indigo-100 text-indigo-700' : v.vehicleType === 'CV' ? 'bg-teal-100 text-teal-700' : 'bg-neutral-100 text-neutral-600'}`}>{v.vehicleType}</span>}
                    </td>
                    <td className="px-2 py-2" onClick={(e) => e.stopPropagation()}>
                      <InlineEditCell mode="text" value={v.cceOwner ?? ''} placeholder="—" onSave={(val) => overrideMutation.mutate({ vehicleId: v.id, payload: { cceOwner: val } })} isLoading={overrideMutation.isPending} />
                    </td>
                    <td className="px-2 py-2 text-neutral-500 max-w-[120px] truncate text-[11px]">{v.workshopName ?? v.workshopPreference ?? '—'}</td>
                    <td className="px-2 py-2" onClick={(e) => e.stopPropagation()}>
                      <StatusDropdown vehicleId={v.id} currentStatus={v.currentStatus} allowedTransitions={getAllowedTransitions(v.currentStatus ?? 'AVAILABLE')} />
                    </td>
                    <td className="px-2 py-2"><DaysOutBadge daysOut={v.daysOut} /></td>
                    <td className="px-2 py-2"><ServicingBadge level={v.servicingAlert} daysUntilDue={v.servicingDays} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* Mobile */}
          <div className="lg:hidden divide-y divide-neutral-100">
            {vehicles.map((v) => (
              <button key={v.id} onClick={() => setSelectedVehicleId(v.id)} className="w-full flex flex-col gap-1.5 px-4 py-3 text-left hover:bg-neutral-50/50">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5">
                      <span className="font-bold text-charcoal">{v.vehicleNumber}</span>
                      {v.vehicleType && <span className={`rounded-md px-1 py-0.5 text-[9px] font-semibold ${v.vehicleType === 'PV' ? 'bg-indigo-100 text-indigo-700' : 'bg-teal-100 text-teal-700'}`}>{v.vehicleType}</span>}
                    </div>
                    <p className="text-[11px] text-neutral-500 truncate">{v.model}</p>
                  </div>
                  <div className="shrink-0 flex flex-col items-end gap-1">
                    <span className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${v.currentStatus === 'AVAILABLE' ? 'bg-emerald-100 text-emerald-700' : v.currentStatus === 'WORKSHOP' ? 'bg-red-100 text-red-700' : 'bg-neutral-100 text-neutral-600'}`}>{v.currentStatus?.replace(/_/g, ' ') ?? 'No Status'}</span>
                    {v.servicingAlert && <ServicingBadge level={v.servicingAlert} daysUntilDue={v.servicingDays} />}
                  </div>
                </div>
                <div className="flex flex-wrap gap-x-3 gap-y-0.5 text-[11px] text-neutral-500">
                  {v.cceOwner && <span>CCE: {v.cceOwner}</span>}
                  {v.daysOut !== null && <span>Out: <DaysOutBadge daysOut={v.daysOut} /></span>}
                </div>
              </button>
            ))}
          </div>

          {/* Pagination */}
          {meta.totalPages > 1 && (
            <div className="flex flex-col gap-2 border-t border-neutral-100 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
              <p className="text-xs text-neutral-500 text-center sm:text-left">{((page - 1) * limit) + 1}–{Math.min(page * limit, meta.total)} of {meta.total.toLocaleString()}</p>
              <div className="flex items-center justify-center gap-2">
                <button onClick={() => setPage((p) => Math.max(1, p - 1))} disabled={page === 1} aria-label="Previous" className="min-h-[36px] min-w-[70px] rounded-lg border border-neutral-200 px-3 py-1 text-xs font-medium disabled:opacity-40 hover:bg-neutral-50">Prev</button>
                <span className="text-xs text-neutral-500">{page}/{meta.totalPages}</span>
                <button onClick={() => setPage((p) => Math.min(meta.totalPages, p + 1))} disabled={page >= meta.totalPages} aria-label="Next" className="min-h-[36px] min-w-[70px] rounded-lg border border-neutral-200 px-3 py-1 text-xs font-medium disabled:opacity-40 hover:bg-neutral-50">Next</button>
              </div>
            </div>
          )}
        </>
      )}

      <VehicleDetailDrawer vehicleId={selectedVehicleId} onClose={() => setSelectedVehicleId(null)} />
    </>
  );
}
