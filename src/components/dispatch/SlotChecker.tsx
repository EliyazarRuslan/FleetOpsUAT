'use client';

import { useQuery } from '@tanstack/react-query';
import { useState, useId } from 'react';
import Dialog from '@/components/ui/Dialog';

// ── Types ──────────────────────────────────────────────────

interface AvailableVehicle {
  id: string;
  vehicleNumber: string;
  model: string;
  vehicleType: string | null;
  vehicleClass: string | null;
  location: string | null;
  cceOwner: string | null;
}

interface AvailabilityResponse {
  success: boolean;
  data: AvailableVehicle[];
  summary: { totalAvailable: number; totalBlocked: number; totalBooked: number; byType: Record<string, number> };
}

interface SlotJob {
  id: string;
  title: string;
  jobType: string;
  status: string;
  priority: string;
  time: string | null;
  vehicle: string | null;
  pic: string | null;
  branchCode: string | null;
}

interface TimeSlot {
  id: string;
  label: string;
  jobs: SlotJob[];
  totalJobs: number;
  assignedPics: string[];
  unassignedCount: number;
}

interface SlotsResponse {
  success: boolean;
  data: {
    date: string;
    dateLabel: string;
    slots: TimeSlot[];
    summary: { totalJobs: number; totalPics: number; pics: string[]; statusCounts: Record<string, number> };
  };
}

// ── Helpers ────────────────────────────────────────────────

function typeBadge(type: string | null) {
  if (!type) return null;
  const colors: Record<string, string> = { PV: 'bg-indigo-100 text-indigo-700', CV: 'bg-teal-100 text-teal-700', BV: 'bg-purple-100 text-purple-700' };
  return <span className={`inline-block rounded-full px-2 py-0.5 text-[11px] font-semibold ${colors[type] ?? 'bg-neutral-100 text-neutral-600'}`}>{type}</span>;
}

const STATUS_DOT: Record<string, string> = {
  PENDING: 'bg-neutral-400',
  IN_PROGRESS: 'bg-sky-500',
  COMPLETED: 'bg-emerald-500',
  PENDING_QC: 'bg-amber-500',
  CANCELLED: 'bg-red-400',
};

const PRIORITY_RING: Record<string, string> = {
  URGENT: 'ring-2 ring-red-400',
  HIGH: 'ring-2 ring-amber-400',
};

// ── Component ──────────────────────────────────────────────

interface SlotCheckerProps {
  isOpen: boolean;
  onClose: () => void;
}

export default function SlotChecker({ isOpen, onClose }: SlotCheckerProps) {
  const [tab, setTab] = useState<'time' | 'vehicle'>('time');
  const [search, setSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState('');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [slotDate, setSlotDate] = useState(() => new Date().toISOString().slice(0, 10));
  const slotDateId = useId();
  const searchId = useId();
  const dateFromId = useId();
  const dateToId = useId();

  // Vehicle availability query
  const vehicleParams = new URLSearchParams({
    ...(search && { q: search }),
    ...(typeFilter && { type: typeFilter }),
    ...(dateFrom && { from: dateFrom }),
    ...(dateTo && { to: dateTo }),
    limit: '50',
  }).toString();

  const { data: availData, isLoading: availLoading } = useQuery<AvailabilityResponse>({
    queryKey: ['availability', search, typeFilter, dateFrom, dateTo],
    queryFn: async () => { const res = await fetch(`/api/availability?${vehicleParams}`); return res.json(); },
    enabled: isOpen && tab === 'vehicle',
  });

  // Time slots query
  const { data: slotsData, isLoading: slotsLoading } = useQuery<SlotsResponse>({
    queryKey: ['slots', slotDate],
    queryFn: async () => { const res = await fetch(`/api/slots?date=${slotDate}`); return res.json(); },
    enabled: isOpen && tab === 'time',
  });

  if (!isOpen) return null;

  const vehicles = availData?.data ?? [];
  const summary = availData?.summary;
  const slots = slotsData?.data;

  return (
    <Dialog isOpen onClose={onClose} variant="drawer-right" ariaLabel="Slot availability">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-neutral-100 px-6 py-4">
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-[0.2em] text-neutral-400">Slot Check</p>
            <h2 className="mt-1 text-lg font-semibold text-charcoal">Availability</h2>
          </div>
          <button onClick={onClose} aria-label="Close" className="flex h-10 w-10 items-center justify-center rounded-lg text-neutral-400 hover:bg-neutral-100 hover:text-charcoal">
            <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
            </svg>
          </button>
        </div>

        {/* Tabs */}
        <div className="flex border-b border-neutral-100">
          <button
            onClick={() => setTab('time')}
            className={`flex-1 px-4 py-3 text-sm font-semibold ${tab === 'time' ? 'border-b-2 border-charcoal text-charcoal' : 'text-neutral-400 hover:text-neutral-600'}`}
          >
            Time Slots
          </button>
          <button
            onClick={() => setTab('vehicle')}
            className={`flex-1 px-4 py-3 text-sm font-semibold ${tab === 'vehicle' ? 'border-b-2 border-charcoal text-charcoal' : 'text-neutral-400 hover:text-neutral-600'}`}
          >
            Vehicle Pool
          </button>
        </div>

        {/* ── Time Slots Tab ── */}
        {tab === 'time' && (
          <>
            <div className="flex items-center gap-3 border-b border-neutral-100 px-6 py-3">
              <div className="flex items-center gap-2">
                <label htmlFor={slotDateId} className="label-th shrink-0">Date</label>
                <input
                  id={slotDateId}
                  type="date"
                  value={slotDate}
                  onChange={(e) => setSlotDate(e.target.value)}
                  className="h-9 rounded-xl border border-neutral-200 px-3 text-sm focus:border-charcoal focus:outline-none"
                />
              </div>
              {slots && (
                <div className="flex gap-3 text-xs">
                  <span className="font-semibold text-charcoal">{slots.summary.totalJobs} jobs</span>
                  <span className="text-neutral-400">{slots.summary.totalPics} PICs active</span>
                </div>
              )}
            </div>

            {/* PIC utilization bar */}
            {slots && slots.summary.pics.length > 0 && (
              <div className="flex flex-wrap gap-1.5 border-b border-neutral-100 px-6 py-3">
                {slots.summary.pics.map((pic) => {
                  const jobCount = slots.slots.reduce((n, s) => n + s.jobs.filter((j) => j.pic === pic).length, 0);
                  return (
                    <span key={pic} className="rounded-full bg-neutral-100 px-2.5 py-0.5 text-[11px] font-medium text-neutral-600">
                      {pic} <span className="text-neutral-400">({jobCount})</span>
                    </span>
                  );
                })}
              </div>
            )}

            <div className="flex-1 overflow-y-auto">
              {slotsLoading ? (
                <div className="flex items-center justify-center py-20">
                  <div className="h-5 w-5 animate-spin rounded-full border-2 border-charcoal border-t-transparent" />
                </div>
              ) : !slots ? (
                <div className="px-6 py-12 text-center text-sm text-neutral-400">No data</div>
              ) : (
                <div className="divide-y divide-neutral-100">
                  {slots.slots.map((slot) => (
                    <div key={slot.id} className="px-6 py-4">
                      <div className="flex items-center justify-between">
                        <div className="flex items-center gap-2">
                          <span className="text-sm font-semibold text-charcoal">{slot.label}</span>
                          <span className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                            slot.totalJobs === 0 ? 'bg-emerald-100 text-emerald-700' :
                            slot.totalJobs >= 8 ? 'bg-red-100 text-red-700' :
                            slot.totalJobs >= 5 ? 'bg-amber-100 text-amber-700' :
                            'bg-sky-100 text-sky-700'
                          }`}>
                            {slot.totalJobs === 0 ? 'Open' : `${slot.totalJobs} jobs`}
                          </span>
                        </div>
                        {slot.unassignedCount > 0 && (
                          <span className="text-[11px] font-semibold text-red-500">
                            {slot.unassignedCount} unassigned
                          </span>
                        )}
                      </div>

                      {slot.totalJobs > 0 && (
                        <div className="mt-3 space-y-1.5">
                          {slot.jobs.map((j) => (
                            <div
                              key={j.id}
                              className={`flex items-center gap-2 rounded-lg bg-neutral-50 px-3 py-2 ${PRIORITY_RING[j.priority] ?? ''}`}
                            >
                              <div className={`h-2 w-2 shrink-0 rounded-full ${STATUS_DOT[j.status] ?? 'bg-neutral-300'}`} />
                              <div className="flex-1 min-w-0">
                                <p className="text-xs font-medium text-charcoal truncate">{j.title}</p>
                                <p className="text-[11px] text-neutral-400">
                                  {j.time ?? 'TBD'} {j.vehicle && `• ${j.vehicle}`} {j.pic && `• ${j.pic}`}
                                </p>
                              </div>
                              <span className="shrink-0 rounded bg-neutral-200 px-1.5 py-0.5 text-[10px] font-medium text-neutral-500">
                                {j.jobType.replace(/_/g, ' ')}
                              </span>
                            </div>
                          ))}
                        </div>
                      )}

                      {slot.totalJobs === 0 && (
                        <p className="mt-2 text-xs text-neutral-400">No jobs in this window — available for scheduling</p>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          </>
        )}

        {/* ── Vehicle Pool Tab ── */}
        {tab === 'vehicle' && (
          <>
            <div className="border-b border-neutral-100 px-6 py-4">
              <div className="grid grid-cols-2 gap-3">
                <div className="col-span-2">
                  <label htmlFor={searchId} className="label-th">Search</label>
                  <input id={searchId} type="text" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search plate, model, CCE..." className="mt-1 h-10 w-full rounded-xl border border-neutral-200 px-3 text-sm focus:border-charcoal focus:outline-none" />
                </div>
                <div>
                  <label htmlFor={dateFromId} className="text-[10px] font-semibold uppercase text-neutral-400">From</label>
                  <input id={dateFromId} type="date" value={dateFrom} onChange={(e) => setDateFrom(e.target.value)} className="mt-1 h-9 w-full rounded-xl border border-neutral-200 px-3 text-sm focus:border-charcoal focus:outline-none" />
                </div>
                <div>
                  <label htmlFor={dateToId} className="text-[10px] font-semibold uppercase text-neutral-400">To</label>
                  <input id={dateToId} type="date" value={dateTo} onChange={(e) => setDateTo(e.target.value)} className="mt-1 h-9 w-full rounded-xl border border-neutral-200 px-3 text-sm focus:border-charcoal focus:outline-none" />
                </div>
              </div>
              <div className="mt-3 flex gap-2">
                <button onClick={() => setTypeFilter('')} className={`rounded-full px-3 py-1 text-xs font-semibold ${!typeFilter ? 'bg-charcoal text-white' : 'bg-neutral-100 text-neutral-600 hover:bg-neutral-200'}`}>
                  All {summary ? `(${summary.totalAvailable})` : ''}
                </button>
                {summary && Object.entries(summary.byType).sort(([,a], [,b]) => b - a).map(([type, count]) => (
                  <button key={type} onClick={() => setTypeFilter(typeFilter === type ? '' : type)} className={`rounded-full px-3 py-1 text-xs font-semibold ${typeFilter === type ? 'bg-charcoal text-white' : 'bg-neutral-100 text-neutral-600 hover:bg-neutral-200'}`}>
                    {type} ({count})
                  </button>
                ))}
              </div>
            </div>

            {summary && (
              <div className="flex gap-4 border-b border-neutral-100 px-6 py-3">
                <div className="text-center"><p className="text-xl font-semibold text-emerald-600">{summary.totalAvailable}</p><p className="text-[10px] font-semibold uppercase text-neutral-400">Available</p></div>
                <div className="text-center"><p className="text-xl font-semibold text-amber-600">{summary.totalBlocked}</p><p className="text-[10px] font-semibold uppercase text-neutral-400">In Use</p></div>
                {summary.totalBooked > 0 && <div className="text-center"><p className="text-xl font-semibold text-red-600">{summary.totalBooked}</p><p className="text-[10px] font-semibold uppercase text-neutral-400">Booked</p></div>}
              </div>
            )}

            <div className="flex-1 overflow-y-auto">
              {availLoading ? (
                <div className="flex items-center justify-center py-20"><div className="h-5 w-5 animate-spin rounded-full border-2 border-charcoal border-t-transparent" /></div>
              ) : vehicles.length === 0 ? (
                <div className="px-6 py-12 text-center text-sm text-neutral-400">No vehicles available</div>
              ) : (
                <div className="divide-y divide-neutral-100">
                  {vehicles.map((v) => (
                    <div key={v.id} className="flex items-center gap-4 px-6 py-3 hover:bg-neutral-50/50 transition-colors">
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="font-semibold text-charcoal text-sm">{v.vehicleNumber}</span>
                          {typeBadge(v.vehicleType)}
                        </div>
                        <p className="mt-0.5 text-xs text-neutral-500 truncate">{v.model}</p>
                      </div>
                      <div className="text-right text-xs text-neutral-500 shrink-0">
                        {v.cceOwner && <p>{v.cceOwner}</p>}
                        {v.location && <p className="text-neutral-400">{v.location}</p>}
                      </div>
                      <span className="inline-block shrink-0 rounded-full bg-emerald-100 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-700">Available</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </>
        )}
    </Dialog>
  );
}
