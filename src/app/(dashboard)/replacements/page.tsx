'use client';

import { useState, useCallback, Fragment } from 'react';
import { useSearchParams, useRouter } from 'next/navigation';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { formatDate } from '@/lib/utils';

interface ReplacementVehicle {
  id: string;
  allocation: string | null;
  obuUnit: string | null;
  vehicle: string;
  makeModel: string | null;
  colour: string | null;
  ord: string | null;
  status: string;
  newRemarks: string | null;
  vepInstall: string | null;
  dateOut: string | null;
  daysOut: number | null;
  dateReadyToReturn: string | null;
  remarks: string | null;
  carParkLocation: string | null;
  carParkDriver: string | null;
  inCarCamera: string | null;
  ownership: string | null;
  mileage: number | null;
  location: string | null;
  replacementReason: string | null;
  le: string | null;
  customer: string | null;
  reservationDate: string | null;
  testDriveDate: string | null;
  rollOutDate: string | null;
  rentalPeriodSt: string | null;
  rentalPeriodLt: string | null;
  replacementFor: string | null;
}

interface Stats {
  total: number;
  available: number;
  replacementOut: number;
  workshop: number;
  reserved: number;
  shortTerm: number;
}

const STATUS_COLORS: Record<string, string> = {
  Available: 'bg-emerald-100 text-emerald-700',
  Replacement: 'bg-amber-100 text-amber-700',
  Workshop: 'bg-violet-100 text-violet-700',
  'Pending Close Rental': 'bg-rose-100 text-rose-700',
  'Pending QC': 'bg-yellow-100 text-yellow-700',
  'Reserved For Replacement': 'bg-blue-100 text-blue-700',
  'Test Drive': 'bg-cyan-100 text-cyan-700',
  'Short Term': 'bg-orange-100 text-orange-700',
  'Reserved For Short Term': 'bg-sky-100 text-sky-700',
  Interim: 'bg-indigo-100 text-indigo-700',
};

const STATUS_ROW: Record<string, string> = {
  Replacement: 'bg-amber-50/50',
  Workshop: 'bg-violet-50/40',
  'Reserved For Replacement': 'bg-blue-50/30',
};

const STATUS_OPTIONS = ['Available', 'Workshop', 'Replacement', 'Pending Close Rental', 'Pending QC', 'Reserved For Replacement', 'Test Drive', 'Short Term', 'Reserved For Short Term', 'Interim'];

function s(v: unknown): string { return v != null ? String(v) : ''; }

function EditCell({ value, field, id, onSave }: { value: string; field: string; id: string; onSave: (id: string, key: string, val: string) => void }) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(value);
  if (editing) {
    return (
      <input
        autoFocus
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={() => { if (draft !== value) onSave(id, field, draft); setEditing(false); }}
        onKeyDown={(e) => { if (e.key === 'Enter') { if (draft !== value) onSave(id, field, draft); setEditing(false); } if (e.key === 'Escape') { setDraft(value); setEditing(false); } }}
        className="h-6 w-full rounded border border-neutral-300 bg-white px-1.5 text-xs focus:border-charcoal focus:outline-none"
      />
    );
  }
  return (
    <span className="cursor-pointer hover:bg-neutral-100 rounded px-1 -mx-1 min-h-[20px] inline-block" onClick={() => setEditing(true)} title="Click to edit">
      {value || <span className="text-neutral-300">—</span>}
    </span>
  );
}

function EditArea({ value, field, id, onSave }: { value: string; field: string; id: string; onSave: (id: string, key: string, val: string) => void }) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(value);
  if (editing) {
    return (
      <textarea
        autoFocus
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={() => { if (draft !== value) onSave(id, field, draft); setEditing(false); }}
        onKeyDown={(e) => { if (e.key === 'Escape') { setDraft(value); setEditing(false); } }}
        className="w-full rounded border border-neutral-300 bg-white px-2 py-1.5 text-xs focus:border-charcoal focus:outline-none min-h-[60px] resize-y"
      />
    );
  }
  return (
    <div className="cursor-pointer hover:bg-neutral-100 rounded px-1 -mx-1 text-xs text-neutral-700 whitespace-pre-wrap" onClick={() => setEditing(true)} title="Click to edit">
      {value || <span className="text-neutral-300">—</span>}
    </div>
  );
}

function FieldRow({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <span className="text-[10px] font-bold text-neutral-400 uppercase tracking-wider">{label}</span>
      <div className="mt-0.5 text-xs text-neutral-700">{children}</div>
    </div>
  );
}

export default function ReplacementPoolPage() {
  const searchParams = useSearchParams();
  const router = useRouter();
  const assignVehicle = searchParams.get('assign');
  const [statusFilter, setStatusFilter] = useState('');
  const [search, setSearch] = useState('');
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const queryClient = useQueryClient();

  const { data, isLoading } = useQuery<{ success: boolean; data: ReplacementVehicle[]; stats: Stats }>({
    queryKey: ['replacements', statusFilter, search],
    queryFn: async () => {
      const params = new URLSearchParams();
      if (statusFilter) params.set('status', statusFilter);
      if (search) params.set('q', search);
      const res = await fetch(`/api/fleet/replacements?${params}`);
      return res.json();
    },
  });

  const mutation = useMutation({
    mutationFn: async ({ id, key, value }: { id: string; key: string; value: string }) => {
      const res = await fetch('/api/fleet/replacements', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id, [key]: value }),
      });
      if (!res.ok) throw new Error('Save failed');
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['replacements'] }),
  });

  const handleAssign = useCallback((poolVehicleId: string) => {
    if (!assignVehicle) return;
    mutation.mutate({ id: poolVehicleId, key: 'replacementFor', value: assignVehicle }, {
      onSuccess: () => {
        router.replace('/replacements');
      },
    });
  }, [assignVehicle, mutation, router]);

  const handleSave = useCallback((id: string, key: string, value: string) => {
    mutation.mutate({ id, key, value });
  }, [mutation]);

  const vehicles = data?.data ?? [];
  const stats = data?.stats ?? { total: 0, available: 0, replacementOut: 0, workshop: 0, reserved: 0, shortTerm: 0 };

  return (
    <div className="space-y-4 animate-fade-in">
      {/* Assign banner */}
      {assignVehicle && (
        <div className="flex items-center justify-between rounded-xl bg-amber-50 border border-amber-200 px-4 py-3">
          <div className="flex items-center gap-2">
            <svg className="w-5 h-5 text-amber-600" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}><path strokeLinecap="round" strokeLinejoin="round" d="M13 16h-1v-4h-1m1-4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" /></svg>
            <span className="text-sm font-semibold text-amber-800">
              Assigning replacement for <span className="font-bold">{assignVehicle}</span> — click the checkbox to assign
            </span>
          </div>
          <a href="/replacements" className="text-xs text-amber-600 hover:text-amber-800 font-semibold">Cancel</a>
        </div>
      )}

      {/* Header */}
      <div>
        <p className="label-eyebrow">Replacement Pool</p>
        <h1 className="text-xl font-bold text-charcoal mt-1">Vehicle Availability</h1>
        <p className="text-sm text-neutral-500 mt-0.5">{vehicles.length} vehicles</p>
      </div>

      {/* Stats */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2">
        {[
          { label: 'Total', value: stats.total, color: 'text-charcoal' },
          { label: 'Available', value: stats.available, color: 'text-emerald-600' },
          { label: 'Replacement Out', value: stats.replacementOut, color: 'text-amber-600' },
          { label: 'Workshop', value: stats.workshop, color: 'text-violet-600' },
          { label: 'Reserved', value: stats.reserved, color: 'text-blue-600' },
          { label: 'Short Term', value: stats.shortTerm, color: 'text-orange-600' },
        ].map((st) => (
          <div key={st.label} className="card-industrial p-3 text-center">
            <p className="text-[10px] font-bold text-neutral-400 uppercase tracking-wider">{st.label}</p>
            <p className={`text-2xl font-bold ${st.color}`}>{st.value}</p>
          </div>
        ))}
      </div>

      {/* Filters */}
      <div className="flex flex-wrap items-center gap-3">
        <div className="flex-1 min-w-[200px]">
          <input
            type="text"
            placeholder="Search vehicle, model, customer, remarks..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="h-10 w-full rounded-xl border border-neutral-200 bg-white px-4 text-sm placeholder:text-neutral-400 focus:border-charcoal focus:outline-none"
          />
        </div>
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="h-10 rounded-xl border border-neutral-200 bg-white px-3 text-sm focus:border-charcoal focus:outline-none"
        >
          <option value="">All statuses</option>
          {STATUS_OPTIONS.map((opt) => <option key={opt} value={opt}>{opt}</option>)}
        </select>
      </div>

      {/* Table */}
      <div className="card-industrial overflow-hidden">
        {isLoading ? (
          <div className="flex items-center justify-center py-20">
            <div className="h-5 w-5 animate-spin rounded-full border-2 border-charcoal border-t-transparent" />
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="bg-neutral-50/80 border-b border-neutral-200">
                  {assignVehicle && <th className="px-3 py-2.5 w-10" />}
                  <th className="px-3 py-2.5 text-left label-th w-24">Allocation</th>
                  <th className="px-3 py-2.5 text-left label-th w-24">Vehicle</th>
                  <th className="px-3 py-2.5 text-left label-th">Make & Model</th>
                  <th className="px-3 py-2.5 text-left label-th w-20">Status</th>
                  <th className="px-3 py-2.5 text-left label-th w-24">Date Out</th>
                  <th className="px-3 py-2.5 text-right label-th w-16">Days</th>
                  <th className="px-3 py-2.5 text-left label-th w-24">Replacement For</th>
                  <th className="px-3 py-2.5 text-left label-th w-20">Car Park</th>
                  <th className="px-3 py-2.5 text-left label-th w-28">Customer</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-neutral-100">
                {vehicles.map((v) => {
                  const isExpanded = expandedId === v.id;
                  return (
                    <Fragment key={v.id}>
                      <tr
                        className={`cursor-pointer transition-colors ${STATUS_ROW[v.status] ?? ''} ${isExpanded ? 'bg-neutral-50' : 'hover:bg-neutral-50/50'}`}
                        onClick={() => setExpandedId(isExpanded ? null : v.id)}
                      >
                        {assignVehicle && (
                          <td className="px-3 py-2.5 text-center" onClick={(e) => e.stopPropagation()}>
                            {!v.replacementFor ? (
                              <button
                                onClick={() => handleAssign(v.id)}
                                className="w-5 h-5 rounded border-2 border-neutral-300 hover:border-charcoal hover:bg-charcoal/5 transition-colors flex items-center justify-center"
                                title={`Assign ${assignVehicle} to ${v.vehicle}`}
                              >
                                {mutation.isPending && mutation.variables?.id === v.id ? (
                                  <div className="w-3 h-3 animate-spin rounded-full border border-charcoal border-t-transparent" />
                                ) : null}
                              </button>
                            ) : (
                              <span className="text-[10px] text-neutral-400" title={`Already assigned to ${v.replacementFor}`}>
                                <svg className="w-4 h-4 text-emerald-500" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}><path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" /></svg>
                              </span>
                            )}
                          </td>
                        )}
                        <td className="px-3 py-2.5 text-neutral-500 whitespace-nowrap">{s(v.allocation) || '—'}</td>
                        <td className="px-3 py-2.5">
                          <span className="flex items-center gap-1.5">
                            <svg className={`h-3 w-3 text-neutral-400 shrink-0 transition-transform ${isExpanded ? 'rotate-90' : ''}`} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}><path strokeLinecap="round" strokeLinejoin="round" d="M9 5l7 7-7 7" /></svg>
                            <span className="font-bold text-charcoal">{v.vehicle}</span>
                          </span>
                        </td>
                        <td className="px-3 py-2.5 text-neutral-600 max-w-[250px] truncate" title={s(v.makeModel)}>{s(v.makeModel) || '—'}</td>
                        <td className="px-3 py-2.5" onClick={(e) => e.stopPropagation()}>
                          <select
                            value={v.status}
                            onChange={(e) => handleSave(v.id, 'status', e.target.value)}
                            className={`h-6 rounded-lg border-0 px-2 text-[10px] font-semibold focus:outline-none ${STATUS_COLORS[v.status] ?? 'bg-neutral-100 text-neutral-600'}`}
                          >
                            {STATUS_OPTIONS.map((opt) => <option key={opt} value={opt}>{opt}</option>)}
                          </select>
                        </td>
                        <td className="px-3 py-2.5 text-neutral-500 whitespace-nowrap">{v.dateOut ? formatDate(v.dateOut) : '—'}</td>
                        <td className="px-3 py-2.5 text-right">
                          {v.daysOut != null ? (
                            <span className={`font-semibold ${v.daysOut >= 7 ? 'text-red-600' : v.daysOut >= 3 ? 'text-amber-600' : 'text-neutral-600'}`}>
                              {v.daysOut}d
                            </span>
                          ) : '—'}
                        </td>
                        <td className="px-3 py-2.5" onClick={(e) => e.stopPropagation()}>
                          <EditCell value={s(v.replacementFor)} field="replacementFor" id={v.id} onSave={handleSave} />
                        </td>
                        <td className="px-3 py-2.5 text-neutral-500 whitespace-nowrap">{s(v.carParkLocation) || '—'}</td>
                        <td className="px-3 py-2.5 text-neutral-600 max-w-[150px] truncate" title={s(v.customer)}>{s(v.customer) || '—'}</td>
                      </tr>

                      {/* Expanded detail */}
                      {isExpanded && (
                        <tr>
                          <td colSpan={assignVehicle ? 10 : 9} className="p-0" onClick={(e) => e.stopPropagation()}>
                            <div className="border-t border-b-2 border-neutral-200 bg-white px-6 py-5">
                              {/* Header */}
                              <div className="flex items-center gap-3 mb-4 pb-3 border-b border-neutral-100">
                                <span className="text-sm font-bold text-charcoal">{v.vehicle}</span>
                                <span className="text-xs text-neutral-500">{s(v.makeModel)}</span>
                                <span className="text-xs text-neutral-400">|</span>
                                <span className="text-xs text-neutral-500">{s(v.colour)}</span>
                                <span className={`ml-auto inline-block rounded-full px-2.5 py-0.5 text-[10px] font-semibold ${STATUS_COLORS[v.status] ?? 'bg-neutral-100 text-neutral-600'}`}>{v.status}</span>
                              </div>

                              {/* Remarks (prominent) */}
                              <div className="mb-4 p-3 rounded-lg bg-neutral-50 border border-neutral-100">
                                <span className="text-[10px] font-bold text-neutral-400 uppercase tracking-wider">Remarks</span>
                                <div className="mt-1">
                                  <EditArea value={s(v.remarks)} field="remarks" id={v.id} onSave={handleSave} />
                                </div>
                              </div>

                              {/* Detail grid */}
                              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-x-6 gap-y-3">
                                <FieldRow label="Allocation"><EditCell value={s(v.allocation)} field="allocation" id={v.id} onSave={handleSave} /></FieldRow>
                                <FieldRow label="OBU Unit"><span className="text-xs">{s(v.obuUnit) || '—'}</span></FieldRow>
                                <FieldRow label="Colour"><span className="text-xs">{s(v.colour) || '—'}</span></FieldRow>
                                <FieldRow label="VEP Install"><span className="text-xs">{s(v.vepInstall) || '—'}</span></FieldRow>
                                <FieldRow label="Date Out"><span className="text-xs">{v.dateOut ? formatDate(v.dateOut) : '—'}</span></FieldRow>
                                <FieldRow label="Days Out">
                                  {v.daysOut != null ? (
                                    <span className={`text-xs font-semibold ${v.daysOut >= 7 ? 'text-red-600' : v.daysOut >= 3 ? 'text-amber-600' : ''}`}>{v.daysOut} days</span>
                                  ) : <span className="text-xs">—</span>}
                                </FieldRow>
                                <FieldRow label="Return Date"><span className="text-xs">{v.dateReadyToReturn ? formatDate(v.dateReadyToReturn) : '—'}</span></FieldRow>
                                <FieldRow label="Car Park"><EditCell value={s(v.carParkLocation)} field="carParkLocation" id={v.id} onSave={handleSave} /></FieldRow>
                                <FieldRow label="Car Park (Driver)"><EditCell value={s(v.carParkDriver)} field="carParkDriver" id={v.id} onSave={handleSave} /></FieldRow>
                                <FieldRow label="In-Car Camera"><EditCell value={s(v.inCarCamera)} field="inCarCamera" id={v.id} onSave={handleSave} /></FieldRow>
                                <FieldRow label="Ownership"><EditCell value={s(v.ownership)} field="ownership" id={v.id} onSave={handleSave} /></FieldRow>
                                <FieldRow label="Mileage"><EditCell value={s(v.mileage)} field="mileage" id={v.id} onSave={handleSave} /></FieldRow>
                                <FieldRow label="Location"><EditCell value={s(v.location)} field="location" id={v.id} onSave={handleSave} /></FieldRow>
                                <FieldRow label="Customer"><EditCell value={s(v.customer)} field="customer" id={v.id} onSave={handleSave} /></FieldRow>
                                <FieldRow label="LE"><EditCell value={s(v.le)} field="le" id={v.id} onSave={handleSave} /></FieldRow>
                                <FieldRow label="New Remarks"><EditCell value={s(v.newRemarks)} field="newRemarks" id={v.id} onSave={handleSave} /></FieldRow>
                              </div>

                              {/* Replacement / Rental details */}
                              <div className="mt-4 pt-3 border-t border-neutral-100">
                                <span className="text-[10px] font-bold text-neutral-400 uppercase tracking-wider">Replacement & Rental</span>
                                <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-x-6 gap-y-3 mt-2">
                                  <FieldRow label="Reason"><EditCell value={s(v.replacementReason)} field="replacementReason" id={v.id} onSave={handleSave} /></FieldRow>
                                  <FieldRow label="Reservation Date"><span className="text-xs">{v.reservationDate ? formatDate(v.reservationDate) : '—'}</span></FieldRow>
                                  <FieldRow label="Test Drive Date"><EditCell value={s(v.testDriveDate)} field="testDriveDate" id={v.id} onSave={handleSave} /></FieldRow>
                                  <FieldRow label="Roll-out Date"><span className="text-xs">{v.rollOutDate ? formatDate(v.rollOutDate) : '—'}</span></FieldRow>
                                  <FieldRow label="Rental (Short Term)"><EditCell value={s(v.rentalPeriodSt)} field="rentalPeriodSt" id={v.id} onSave={handleSave} /></FieldRow>
                                  <FieldRow label="Rental (Long Term)"><EditCell value={s(v.rentalPeriodLt)} field="rentalPeriodLt" id={v.id} onSave={handleSave} /></FieldRow>
                                </div>
                              </div>
                            </div>
                          </td>
                        </tr>
                      )}
                    </Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {mutation.isPending && (
        <div className="fixed bottom-4 right-4 bg-charcoal text-white text-xs px-3 py-2 rounded-lg shadow-lg animate-fade-in">
          Saving...
        </div>
      )}
    </div>
  );
}
