'use client';

import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import PageHeader from '@/components/ui/PageHeader';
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

function typeBadge(type: string | null) {
  if (!type) return <span className="text-neutral-300">—</span>;
  const colors: Record<string, string> = {
    PV: 'bg-indigo-100 text-indigo-700',
    CV: 'bg-teal-100 text-teal-700',
    BV: 'bg-purple-100 text-purple-700',
  };
  return (
    <span className={`inline-block rounded-full px-2 py-0.5 text-[11px] font-semibold ${colors[type] ?? 'bg-neutral-100 text-neutral-600'}`}>
      {type}
    </span>
  );
}

const STATUS_OPTIONS = [
  { value: '', label: 'All statuses' },
  ...Object.entries(STATUS_LABELS).map(([value, label]) => ({ value, label })),
];

export default function FleetPage() {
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
    <div className="space-y-5 animate-fade-in">
      <PageHeader eyebrow="Fleet" title="Vehicle browser" description={`${meta.total.toLocaleString()} vehicles • tap any row to edit`} />

      {/* Filters */}
      <div className="card p-4">
        <div className="grid gap-3 sm:grid-cols-2 lg:flex lg:flex-wrap">
          <input
            type="text"
            value={search}
            onChange={(e) => { setSearch(e.target.value); setPage(1); }}
            placeholder="Search plate, model, CCE..."
            aria-label="Search fleet"
            className="h-10 rounded-xl border border-neutral-200 bg-white px-4 text-sm text-charcoal placeholder:text-neutral-400 focus:border-charcoal focus:outline-none sm:col-span-2 lg:col-span-1 lg:max-w-xs lg:flex-1"
          />
          <select
            value={typeFilter}
            onChange={(e) => { setTypeFilter(e.target.value); setPage(1); }}
            aria-label="Filter by vehicle type"
            className="h-10 rounded-xl border border-neutral-200 bg-white px-3 text-sm text-charcoal focus:border-charcoal focus:outline-none"
          >
            <option value="">All types</option>
            <option value="PV">PV — Passenger</option>
            <option value="CV">CV — Commercial</option>
            <option value="BV">BV — Bus</option>
          </select>
          <select
            value={statusFilter}
            onChange={(e) => { setStatusFilter(e.target.value); setPage(1); }}
            aria-label="Filter by status"
            className="h-10 rounded-xl border border-neutral-200 bg-white px-3 text-sm text-charcoal focus:border-charcoal focus:outline-none"
          >
            {STATUS_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>{opt.label}</option>
            ))}
          </select>
          <input
            type="text"
            value={cceFilter}
            onChange={(e) => { setCceFilter(e.target.value); setPage(1); }}
            placeholder="Filter by CCE..."
            aria-label="Filter by CCE owner"
            className="h-10 rounded-xl border border-neutral-200 bg-white px-4 text-sm text-charcoal placeholder:text-neutral-400 focus:border-charcoal focus:outline-none lg:w-40"
          />
          {(search || typeFilter || cceFilter || statusFilter) && (
            <button
              onClick={() => { setSearch(''); setTypeFilter(''); setCceFilter(''); setStatusFilter(''); setPage(1); }}
              className="h-10 rounded-xl bg-neutral-100 px-4 text-sm font-medium text-neutral-600 hover:bg-neutral-200 sm:col-span-2 lg:col-span-1"
            >
              Clear
            </button>
          )}
        </div>
      </div>

      {/* Table */}
      <div className="card overflow-hidden p-0">
        {isLoading ? (
          <div className="flex items-center justify-center py-20">
            <div className="h-5 w-5 animate-spin rounded-full border-2 border-charcoal border-t-transparent" />
          </div>
        ) : isError ? (
          <div className="px-6 py-12 text-center text-sm text-red-500">Failed to load fleet data</div>
        ) : vehicles.length === 0 ? (
          <EmptyState title="No vehicles match" description="Adjust your search or filter to see more vehicles." />
        ) : (
          <>
            {/* Desktop: table */}
            <div className="hidden lg:block overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-neutral-100 bg-neutral-50/50">
                    <th className="px-4 py-3 text-left text-[11px] font-semibold uppercase tracking-[0.12em] text-neutral-400">Plate</th>
                    <th className="px-4 py-3 text-left text-[11px] font-semibold uppercase tracking-[0.12em] text-neutral-400">Model</th>
                    <th className="px-4 py-3 text-left text-[11px] font-semibold uppercase tracking-[0.12em] text-neutral-400">Type</th>
                    <th className="px-4 py-3 text-left text-[11px] font-semibold uppercase tracking-[0.12em] text-neutral-400">CCE</th>
                    <th className="px-4 py-3 text-left text-[11px] font-semibold uppercase tracking-[0.12em] text-neutral-400">Status</th>
                    <th className="px-4 py-3 text-left text-[11px] font-semibold uppercase tracking-[0.12em] text-neutral-400">Days Out</th>
                    <th className="px-4 py-3 text-left text-[11px] font-semibold uppercase tracking-[0.12em] text-neutral-400">Service</th>
                    <th className="px-4 py-3 text-left text-[11px] font-semibold uppercase tracking-[0.12em] text-neutral-400">Workshop</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-neutral-100">
                  {vehicles.map((v) => (
                    <tr key={v.id} className="hover:bg-neutral-50/50 transition-colors">
                      <td className="px-4 py-3 font-semibold text-charcoal">
                        <button
                          type="button"
                          onClick={() => setSelectedVehicleId(v.id)}
                          aria-label={`Open details for ${v.vehicleNumber}`}
                          className="text-charcoal hover:text-charcoal/80 underline-offset-2 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-charcoal rounded"
                        >
                          {v.vehicleNumber}
                        </button>
                      </td>
                      <td className="px-4 py-3 text-neutral-600 max-w-[220px] truncate">{v.model}</td>
                      <td className="px-4 py-3">{typeBadge(v.vehicleType)}</td>
                      <td className="px-4 py-3" onClick={(e) => e.stopPropagation()}>
                        <InlineEditCell
                          mode="text"
                          value={v.cceOwner ?? ''}
                          placeholder="—"
                          onSave={(val) => overrideMutation.mutate({ vehicleId: v.id, payload: { cceOwner: val } })}
                          isLoading={overrideMutation.isPending}
                        />
                      </td>
                      <td className="px-4 py-3" onClick={(e) => e.stopPropagation()}>
                        <StatusDropdown
                          vehicleId={v.id}
                          currentStatus={v.currentStatus}
                          allowedTransitions={getAllowedTransitions(v.currentStatus ?? 'AVAILABLE')}
                        />
                      </td>
                      <td className="px-4 py-3">
                        <DaysOutBadge daysOut={v.daysOut} />
                      </td>
                      <td className="px-4 py-3">
                        <ServicingBadge level={v.servicingAlert} daysUntilDue={v.servicingDays} />
                      </td>
                      <td className="px-4 py-3 text-neutral-500 max-w-[140px] truncate text-xs">
                        {v.workshopName ?? v.workshopPreference ?? <span className="text-neutral-300">—</span>}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Mobile/Tablet: card rows */}
            <div className="lg:hidden divide-y divide-neutral-100">
              {vehicles.map((v) => (
                <button
                  key={v.id}
                  onClick={() => setSelectedVehicleId(v.id)}
                  className="w-full flex flex-col gap-2 px-4 py-3 text-left hover:bg-neutral-50/50 transition-colors focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-charcoal"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <span className="font-semibold text-charcoal">{v.vehicleNumber}</span>
                        {typeBadge(v.vehicleType)}
                      </div>
                      <p className="mt-0.5 text-xs text-neutral-500 truncate">{v.model}</p>
                    </div>
                    <div className="shrink-0 flex flex-col items-end gap-1">
                      <span className={`inline-block rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                        v.currentStatus === 'AVAILABLE' ? 'bg-emerald-100 text-emerald-700' :
                        v.currentStatus === 'WORKSHOP' ? 'bg-red-100 text-red-700' :
                        v.currentStatus === 'REPLACEMENT_OUT' ? 'bg-amber-100 text-amber-700' :
                        'bg-neutral-100 text-neutral-600'
                      }`}>
                        {v.currentStatus?.replace(/_/g, ' ') ?? 'No Status'}
                      </span>
                      {v.daysOut !== null && <DaysOutBadge daysOut={v.daysOut} />}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-neutral-500">
                    {v.cceOwner && <span>CCE: {v.cceOwner}</span>}
                    {(v.workshopName ?? v.workshopPreference) && <span>WS: {v.workshopName ?? v.workshopPreference}</span>}
                    {v.servicingAlert && (
                      <span className="inline-flex items-center gap-1">
                        Svc: <ServicingBadge level={v.servicingAlert} daysUntilDue={v.servicingDays} />
                      </span>
                    )}
                  </div>
                </button>
              ))}
            </div>
          </>
        )}

        {/* Pagination */}
        {meta.totalPages > 1 && (
          <div className="flex flex-col gap-3 border-t border-neutral-100 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
            <p className="text-xs sm:text-sm text-neutral-500 text-center sm:text-left">
              {((page - 1) * limit) + 1}–{Math.min(page * limit, meta.total)} of {meta.total.toLocaleString()}
            </p>
            <div className="flex items-center justify-center gap-2">
              <button
                onClick={() => setPage(p => Math.max(1, p - 1))}
                disabled={page === 1}
                aria-label="Previous page"
                className="min-h-[40px] min-w-[80px] rounded-lg border border-neutral-200 px-3 py-1.5 text-sm font-medium text-charcoal disabled:opacity-40 hover:bg-neutral-50"
              >
                Previous
              </button>
              <span className="text-sm text-neutral-500 px-2 min-w-[60px] text-center">
                {page} / {meta.totalPages}
              </span>
              <button
                onClick={() => setPage(p => Math.min(meta.totalPages, p + 1))}
                disabled={page >= meta.totalPages}
                aria-label="Next page"
                className="min-h-[40px] min-w-[80px] rounded-lg border border-neutral-200 px-3 py-1.5 text-sm font-medium text-charcoal disabled:opacity-40 hover:bg-neutral-50"
              >
                Next
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Vehicle Detail Drawer */}
      <VehicleDetailDrawer vehicleId={selectedVehicleId} onClose={() => setSelectedVehicleId(null)} />
    </div>
  );
}
