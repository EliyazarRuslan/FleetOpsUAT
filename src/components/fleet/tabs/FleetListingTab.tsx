'use client';

import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useState, useCallback, useRef, useEffect, Fragment } from 'react';
import EmptyState from '@/components/ui/EmptyState';

interface FleetVehicle {
  id: string;
  [key: string]: unknown;
}

interface FleetResponse {
  success: boolean;
  data: FleetVehicle[];
  meta: { total: number; page: number; limit: number; totalPages: number };
}

// Inline edit - single line
function EditCell({ value, rowId, field, onSave }: { value: string; rowId: string; field: string; onSave: (id: string, key: string, val: string) => void }) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(value);
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => { if (editing) ref.current?.focus(); }, [editing]);
  const commit = useCallback(() => {
    if (draft.trim() !== value.trim()) onSave(rowId, field, draft.trim());
    setEditing(false);
  }, [draft, value, rowId, field, onSave]);

  if (!editing) return (
    <button type="button" className="cursor-pointer rounded px-1 -mx-1 hover:bg-amber-50 hover:outline hover:outline-1 hover:outline-amber-200 min-w-[1.5rem] inline-block text-left" onClick={() => { setDraft(value); setEditing(true); }} aria-label={`Edit ${field}`} title="Click to edit">
      {value || <span className="text-neutral-300">—</span>}
    </button>
  );
  return <input ref={ref} value={draft} onChange={(e) => setDraft(e.target.value)} onBlur={commit} onKeyDown={(e) => { if (e.key === 'Enter') commit(); if (e.key === 'Escape') { setDraft(value); setEditing(false); } }} className="w-full rounded border border-amber-300 bg-amber-50 px-1 py-0.5 text-xs outline-none focus:ring-1 focus:ring-amber-400" />;
}

// Inline edit - date picker
function EditDate({ label, value, rowId, field, onSave }: { label: string; value: string; rowId: string; field: string; onSave: (id: string, key: string, val: string) => void }) {
  const [editing, setEditing] = useState(false);
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => { if (editing) ref.current?.showPicker?.(); }, [editing]);

  // Parse "25 Mar 2026" → "2026-03-25" for input[type=date]
  const toISO = (v: string) => {
    if (!v) return '';
    const d = new Date(v);
    if (isNaN(d.getTime())) return '';
    return d.toISOString().split('T')[0];
  };
  // Format "2026-03-25" → "25 Mar 2026"
  const toDisplay = (iso: string) => {
    if (!iso) return '';
    const d = new Date(iso + 'T00:00:00');
    return d.toLocaleDateString('en-SG', { day: 'numeric', month: 'short', year: 'numeric' });
  };

  if (!editing) return (
    <div>
      <span className="text-xs text-neutral-500">{label}</span>
      <button type="button" className="mt-0.5 block w-full text-left cursor-pointer rounded px-1 -mx-1 hover:bg-amber-50 hover:outline hover:outline-1 hover:outline-amber-200 text-xs text-neutral-700" onClick={() => setEditing(true)} aria-label={`Edit ${field}`} title="Click to edit date">
        {value || <span className="text-neutral-300">—</span>}
      </button>
    </div>
  );

  return (
    <div>
      <span className="text-xs text-neutral-500">{label}</span>
      <input
        ref={ref}
        type="date"
        defaultValue={toISO(value)}
        onChange={(e) => {
          const formatted = toDisplay(e.target.value);
          if (formatted && formatted !== value) onSave(rowId, field, formatted);
          setEditing(false);
        }}
        onBlur={() => setEditing(false)}
        className="mt-0.5 w-full rounded border border-amber-300 bg-amber-50 px-1 py-0.5 text-xs outline-none focus:ring-1 focus:ring-amber-400"
      />
    </div>
  );
}

// Inline edit - multi-line
function EditArea({ value, rowId, field, onSave }: { value: string; rowId: string; field: string; onSave: (id: string, key: string, val: string) => void }) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(value);
  const ref = useRef<HTMLTextAreaElement>(null);
  useEffect(() => { if (editing) ref.current?.focus(); }, [editing]);
  const commit = useCallback(() => {
    if (draft.trim() !== value.trim()) onSave(rowId, field, draft.trim());
    setEditing(false);
  }, [draft, value, rowId, field, onSave]);

  if (!editing) return (
    <button type="button" className="cursor-pointer rounded px-1 py-0.5 text-xs text-neutral-700 whitespace-pre-wrap break-words min-h-[1.2rem] w-full text-left hover:bg-amber-50 hover:outline hover:outline-1 hover:outline-amber-200 transition-colors" onClick={() => { setDraft(value); setEditing(true); }} aria-label={`Edit ${field}`} title="Click to edit">
      {value || <span className="text-neutral-300 italic">—</span>}
    </button>
  );
  return <textarea ref={ref} value={draft} onChange={(e) => setDraft(e.target.value)} onBlur={commit} onKeyDown={(e) => { if (e.key === 'Escape') { setDraft(value); setEditing(false); } }} rows={2} className="w-full rounded border border-amber-300 bg-amber-50 px-2 py-1 text-xs outline-none focus:ring-1 focus:ring-amber-400 resize-y" />;
}

// Read-only info cell
function InfoCell({ label, value }: { label: string; value: unknown }) {
  const v = String(value ?? '');
  if (!v) return null;
  return (
    <div>
      <span className="text-xs font-semibold uppercase tracking-wider text-neutral-400">{label}</span>
      <p className="text-xs text-neutral-700 mt-0.5 whitespace-pre-wrap break-words">{v}</p>
    </div>
  );
}

function servicingBadge(level: string | null) {
  if (!level) return null;
  if (level.includes('4.Overdue')) return { text: 'OVERDUE', cls: 'bg-red-100 text-red-700' };
  if (level.includes('3.Servicing Due')) return { text: 'SVC DUE', cls: 'bg-orange-100 text-orange-700' };
  if (level.includes('2.Due Soon')) return { text: 'DUE SOON', cls: 'bg-yellow-100 text-yellow-700' };
  if (level.includes('1.Not Due')) return { text: 'OK', cls: 'bg-emerald-100 text-emerald-700' };
  return null;
}

function s(v: unknown): string { return String(v ?? ''); }

export default function FleetListingTab() {
  const queryClient = useQueryClient();
  const [search, setSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState('');
  const [cceFilter, setCceFilter] = useState('');
  const [overdueFilter, setOverdueFilter] = useState('');
  const [page, setPage] = useState(1);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const limit = 100;

  const queryString = new URLSearchParams({
    ...(search && { q: search }),
    ...(typeFilter && { type: typeFilter }),
    ...(cceFilter && { cce: cceFilter }),
    ...(overdueFilter && { overdue: overdueFilter }),
    page: String(page),
    limit: String(limit),
  }).toString();

  const { data, isLoading, isError } = useQuery<FleetResponse>({
    queryKey: ['fleet-listing', search, typeFilter, cceFilter, overdueFilter, page],
    queryFn: async () => {
      const res = await fetch(`/api/fleet?${queryString}`);
      if (!res.ok) throw new Error('Failed');
      return res.json();
    },
  });

  const mutation = useMutation({
    mutationFn: async ({ id, key, value }: { id: string; key: string; value: string }) => {
      const res = await fetch('/api/fleet', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id, [key]: value }) });
      if (!res.ok) throw new Error('Save failed');
      return res.json();
    },
    onMutate: async ({ id, key, value }) => {
      await queryClient.cancelQueries({ queryKey: ['fleet-listing'] });
      const prev = queryClient.getQueryData(['fleet-listing', search, typeFilter, cceFilter, overdueFilter, page]);
      queryClient.setQueryData(['fleet-listing', search, typeFilter, cceFilter, overdueFilter, page], (old: FleetResponse | undefined) => {
        if (!old) return old;
        return { ...old, data: old.data.map((v) => v.id === id ? { ...v, [key]: value } : v) };
      });
      return { prev };
    },
    onError: (_e, _v, ctx) => { if (ctx?.prev) queryClient.setQueryData(['fleet-listing', search, typeFilter, cceFilter, overdueFilter, page], ctx.prev); },
    onSettled: () => queryClient.invalidateQueries({ queryKey: ['fleet-listing'] }),
  });

  const handleSave = useCallback((id: string, key: string, value: string) => { mutation.mutate({ id, key, value }); }, [mutation]);

  const vehicles = data?.data ?? [];
  const meta = data?.meta ?? { total: 0, page: 1, limit: 100, totalPages: 0 };

  return (
    <>
      {/* Filters */}
      <div className="border-b border-neutral-100 px-4 py-2">
        <div className="grid gap-2 sm:grid-cols-2 lg:flex lg:flex-wrap lg:items-center">
          <input type="text" value={search} onChange={(e) => { setSearch(e.target.value); setPage(1); }} placeholder="Search plate, model, customer, CCE..." className="h-8 rounded-lg border border-neutral-200 bg-white px-3 text-xs focus:border-charcoal focus:outline-none sm:col-span-2 lg:max-w-xs lg:flex-1" />
          <select value={typeFilter} onChange={(e) => { setTypeFilter(e.target.value); setPage(1); }} className="h-8 rounded-lg border border-neutral-200 bg-white px-2 text-xs">
            <option value="">All types</option>
            <option value="PV">PV</option><option value="CV">CV</option><option value="BV">BV</option>
          </select>
          <select value={overdueFilter} onChange={(e) => { setOverdueFilter(e.target.value); setPage(1); }} className="h-8 rounded-lg border border-neutral-200 bg-white px-2 text-xs">
            <option value="">All servicing</option>
            <option value="servicing">Overdue / Due</option>
          </select>
          <input type="text" value={cceFilter} onChange={(e) => { setCceFilter(e.target.value); setPage(1); }} placeholder="Filter CCE..." className="h-8 rounded-lg border border-neutral-200 bg-white px-3 text-xs focus:border-charcoal focus:outline-none lg:w-28" />
          {(search || typeFilter || cceFilter || overdueFilter) && (
            <button onClick={() => { setSearch(''); setTypeFilter(''); setCceFilter(''); setOverdueFilter(''); setPage(1); }} className="h-8 rounded-lg bg-neutral-100 px-3 text-xs font-medium text-neutral-600 hover:bg-neutral-200">Clear</button>
          )}
          <span className="text-xs text-neutral-500 ml-auto">{meta.total.toLocaleString()} vehicles{mutation.isPending && ' • Saving...'}</span>
        </div>
      </div>

      {isLoading ? (
        <div className="flex items-center justify-center py-16"><div className="h-5 w-5 animate-spin rounded-full border-2 border-charcoal border-t-transparent" /></div>
      ) : isError ? (
        <div className="px-4 py-8"><EmptyState tone="error" title="Failed to load fleet" /></div>
      ) : vehicles.length === 0 ? (
        <div className="px-4 py-8"><EmptyState title="No vehicles match" description="Adjust filters." /></div>
      ) : (
        <>
          {/* Desktop / Tablet table */}
          <div className="hidden md:block overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="bg-neutral-50/80">
                  <th className="px-3 py-2 text-left label-th w-28">Vehicle</th>
                  <th className="px-3 py-2 text-left label-th">Customer</th>
                  <th className="px-3 py-2 text-left label-th">Model</th>
                  <th className="px-3 py-2 text-left label-th">CCE</th>
                  <th className="px-3 py-2 text-left label-th">Backup</th>
                  <th className="px-3 py-2 text-left label-th">Salesperson</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-neutral-100">
                {vehicles.map((v) => {
                  const isExpanded = expandedId === v.id;
                  const svcBadge = servicingBadge(s(v.servicingOverdue));

                  return (
                    <Fragment key={v.id}>
                      <tr className={`cursor-pointer transition-colors ${isExpanded ? 'bg-amber-50/40' : 'hover:bg-neutral-50/50'}`} onClick={() => setExpandedId(isExpanded ? null : v.id)}>
                        <td className="px-3 py-2">
                          <span className="flex items-center gap-1.5">
                            <svg className={`h-3 w-3 text-neutral-400 transition-transform shrink-0 ${isExpanded ? 'rotate-90' : ''}`} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}><path strokeLinecap="round" strokeLinejoin="round" d="M9 5l7 7-7 7" /></svg>
                            <span className="font-bold text-charcoal">{s(v.vehicleNumber)}</span>
                            {s(v.vehicleType) && <span className={`rounded-md px-1 py-0.5 text-xs font-semibold ${s(v.vehicleType) === 'PV' ? 'bg-indigo-100 text-indigo-700' : s(v.vehicleType) === 'CV' ? 'bg-teal-100 text-teal-700' : 'bg-neutral-100 text-neutral-600'}`}>{s(v.vehicleType)}</span>}
                          </span>
                        </td>
                        <td className="px-3 py-2 text-neutral-600 max-w-[200px] truncate" title={s(v.customerName)}>{s(v.customerName) || '—'}</td>
                        <td className="px-3 py-2 text-neutral-600 max-w-[200px] truncate" title={s(v.model)}>{s(v.model) || '—'}</td>
                        <td className="px-3 py-2 text-neutral-700 font-medium">{s(v.cceOwner) || '—'}</td>
                        <td className="px-3 py-2 text-neutral-500">{s(v.backupCce) || '—'}</td>
                        <td className="px-3 py-2 text-neutral-500">{s(v.salesman) || '—'}</td>
                      </tr>

                      {isExpanded && (
                        <tr>
                          <td colSpan={6} className="p-0" onClick={(e) => e.stopPropagation()}>
                            <div className="border-t border-b-2 border-neutral-200 bg-white px-6 py-5">
                              {/* Header strip with key metrics */}
                              <div className="flex items-center gap-3 mb-5 pb-4 border-b border-neutral-100">
                                <span className="text-sm font-bold text-charcoal">{s(v.vehicleNumber)}</span>
                                <span className="text-xs text-neutral-500">{s(v.model)}</span>
                                <span className="text-xs text-neutral-400">|</span>
                                <span className="text-xs text-neutral-500">{s(v.customerName)}</span>
                                <div className="ml-auto flex items-center gap-3">
                                  {svcBadge && <span className={`rounded px-2 py-0.5 text-xs font-semibold ${svcBadge.cls}`}>{svcBadge.text}</span>}
                                  {s(v.servicingDaysToDue) && <span className={`text-xs font-mono font-bold ${parseInt(s(v.servicingDaysToDue)) < 0 ? 'text-red-600' : 'text-neutral-600'}`}>SVC {s(v.servicingDaysToDue)}d</span>}
                                  {s(v.ltaDaysToDue) && <span className="text-xs font-mono text-neutral-500">LTA {s(v.ltaDaysToDue)}d</span>}
                                  {s(v.avpDaysToDue) && <span className="text-xs font-mono text-neutral-500">AVP {s(v.avpDaysToDue)}d</span>}
                                </div>
                              </div>

                              {/* Two-column card layout */}
                              <div className="grid gap-4 lg:grid-cols-2">
                                {/* Left column */}
                                <div className="space-y-4">
                                  {/* Operations Card */}
                                  <div className="rounded-lg border border-neutral-200 overflow-hidden">
                                    <div className="bg-neutral-50 px-4 py-2 border-b border-neutral-200">
                                      <h4 className="text-xs font-bold text-charcoal">Operations</h4>
                                    </div>
                                    <div className="px-4 py-3 grid grid-cols-2 gap-3">
                                      <div><span className="text-xs text-neutral-500">Workshop</span><div className="mt-0.5"><EditCell value={s(v.workshop)} rowId={v.id} field="workshop" onSave={handleSave} /></div></div>
                                      <div><span className="text-xs text-neutral-500">Accident To</span><div className="mt-0.5"><EditCell value={s(v.accidentTo)} rowId={v.id} field="accidentTo" onSave={handleSave} /></div></div>
                                      <div><span className="text-xs text-neutral-500">Towing Vendor</span><div className="mt-0.5"><EditCell value={s(v.towingVendor)} rowId={v.id} field="towingVendor" onSave={handleSave} /></div></div>
                                      <div><span className="text-xs text-neutral-500">Tow Phone</span><div className="mt-0.5"><EditCell value={s(v.towPhone)} rowId={v.id} field="towPhone" onSave={handleSave} /></div></div>
                                    </div>
                                  </div>

                                  {/* Servicing Card */}
                                  <div className="rounded-lg border border-neutral-200 overflow-hidden">
                                    <div className="bg-neutral-50 px-4 py-2 border-b border-neutral-200">
                                      <h4 className="text-xs font-bold text-charcoal">Servicing</h4>
                                    </div>
                                    <div className="px-4 py-3">
                                      <div className="grid grid-cols-3 gap-3 text-xs">
                                        <InfoCell label="Interval" value={s(v.servicingIntervalMonths) ? `${s(v.servicingIntervalMonths)} mo / ${s(v.servicingIntervalKm)} km` : ''} />
                                        <InfoCell label="Last SVC" value={s(v.lastServicingDate) ? `${s(v.lastServicingDate)} (${s(v.lastServicingMileage)} km)` : ''} />
                                        <InfoCell label="Next SVC" value={s(v.nextServicingDate) ? `${s(v.nextServicingDate)} (${s(v.nextServicingMileage)} km)` : ''} />
                                      </div>
                                      <div className="grid grid-cols-3 gap-3 mt-3">
                                        <div><span className="text-xs text-neutral-500">App Booked</span><div className="mt-0.5"><EditCell value={s(v.servicingAppBooked)} rowId={v.id} field="servicingAppBooked" onSave={handleSave} /></div></div>
                                        <div><span className="text-xs text-neutral-500">Cannot Miss</span><div className="mt-0.5"><EditCell value={s(v.servicingCannotMiss)} rowId={v.id} field="servicingCannotMiss" onSave={handleSave} /></div></div>
                                        <div><span className="text-xs text-neutral-500">FMP</span><div className="mt-0.5"><EditCell value={s(v.dpsFmp)} rowId={v.id} field="dpsFmp" onSave={handleSave} /></div></div>
                                      </div>
                                    </div>
                                  </div>

                                  {/* Inspections Card */}
                                  <div className="rounded-lg border border-neutral-200 overflow-hidden">
                                    <div className="bg-neutral-50 px-4 py-2 border-b border-neutral-200">
                                      <h4 className="text-xs font-bold text-charcoal">Inspections & Compliance</h4>
                                    </div>
                                    <div className="px-4 py-3 grid grid-cols-3 gap-3">
                                      <EditDate label="LTA Open" value={s(v.ltaOpenDate)} rowId={v.id} field="ltaOpenDate" onSave={handleSave} />
                                      <EditDate label="LTA Due" value={s(v.ltaDueDate)} rowId={v.id} field="ltaDueDate" onSave={handleSave} />
                                      <div><span className="text-xs text-neutral-500">LTA Arranged</span><div className="mt-0.5"><EditCell value={s(v.ltaArranged)} rowId={v.id} field="ltaArranged" onSave={handleSave} /></div></div>
                                      <EditDate label="AVP Due" value={s(v.avpDueDate)} rowId={v.id} field="avpDueDate" onSave={handleSave} />
                                      <div><span className="text-xs text-neutral-500">VEP Install</span><div className="mt-0.5"><EditCell value={s(v.vepInstall)} rowId={v.id} field="vepInstall" onSave={handleSave} /></div></div>
                                      <InfoCell label="Accident Repair" value={v.accidentRepair} />
                                      <InfoCell label="Vehicle Recall" value={v.vehicleRecall} />
                                      <InfoCell label="Car Track" value={v.withCarTrack} />
                                      <InfoCell label="OBU By" value={v.obuInstallBy} />
                                    </div>
                                  </div>
                                </div>

                                {/* Right column */}
                                <div className="space-y-4">
                                  {/* Registration Card */}
                                  <div className="rounded-lg border border-neutral-200 overflow-hidden">
                                    <div className="bg-neutral-50 px-4 py-2 border-b border-neutral-200">
                                      <h4 className="text-xs font-bold text-charcoal">Registration & Contract</h4>
                                    </div>
                                    <div className="px-4 py-3 grid grid-cols-3 gap-3">
                                      <InfoCell label="Reg Date" value={v.regDate} />
                                      <InfoCell label="Type" value={v.typeOfVehicle} />
                                      <InfoCell label="Age" value={v.ageOfVehicle ? `${Number(Number(v.ageOfVehicle).toFixed(1))} yrs` : ''} />
                                      <InfoCell label="Contract Start" value={v.contractStartDate} />
                                      <InfoCell label="Contract End" value={v.contractEndDate} />
                                      <InfoCell label="COE End" value={v.coeEnd} />
                                      <InfoCell label="No Repl Clause" value={v.noReplClause} />
                                      <div><span className="text-xs text-neutral-500">Transport Charges</span><div className="mt-0.5"><EditCell value={s(v.transportCharges)} rowId={v.id} field="transportCharges" onSave={handleSave} /></div></div>
                                      <div><span className="text-xs text-neutral-500">PIC Contract</span><div className="mt-0.5"><EditCell value={s(v.picContract)} rowId={v.id} field="picContract" onSave={handleSave} /></div></div>
                                    </div>
                                  </div>

                                  {/* Keys Card */}
                                  <div className="rounded-lg border border-neutral-200 overflow-hidden">
                                    <div className="bg-neutral-50 px-4 py-2 border-b border-neutral-200">
                                      <h4 className="text-xs font-bold text-charcoal">Keys</h4>
                                    </div>
                                    <div className="px-4 py-3 grid grid-cols-2 gap-3">
                                      <InfoCell label="Remote Key" value={v.keyRemote} />
                                      <InfoCell label="Manual Key" value={v.keyManual} />
                                      <InfoCell label="Press Remote" value={v.keyPressRemote} />
                                      <InfoCell label="Press Manual" value={v.keyPressManual} />
                                    </div>
                                  </div>

                                  {/* Remarks Card */}
                                  <div className="rounded-lg border border-neutral-200 overflow-hidden">
                                    <div className="bg-neutral-50 px-4 py-2 border-b border-neutral-200">
                                      <h4 className="text-xs font-bold text-charcoal">Remarks</h4>
                                    </div>
                                    <div className="px-4 py-3 space-y-3">
                                      <div><span className="text-xs text-neutral-500 block mb-1">Warranty</span><EditArea value={s(v.warrantyRemarks)} rowId={v.id} field="warrantyRemarks" onSave={handleSave} /></div>
                                      <div className="grid grid-cols-2 gap-3">
                                        <div><span className="text-xs text-neutral-500 block mb-1">Remarks 1</span><EditArea value={s(v.remarks1)} rowId={v.id} field="remarks1" onSave={handleSave} /></div>
                                        <div><span className="text-xs text-neutral-500 block mb-1">Remarks 2</span><EditArea value={s(v.remarks2)} rowId={v.id} field="remarks2" onSave={handleSave} /></div>
                                      </div>
                                      <div><span className="text-xs text-neutral-500 block mb-1">User Remarks</span><EditArea value={s(v.userRemarks)} rowId={v.id} field="userRemarks" onSave={handleSave} /></div>
                                    </div>
                                  </div>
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

          {/* Mobile cards */}
          <div className="md:hidden divide-y divide-neutral-100">
            {vehicles.map((v) => {
              const svcBadge = servicingBadge(s(v.servicingOverdue));
              return (
                <div
                  key={v.id}
                  className="px-4 py-3 space-y-1 cursor-pointer hover:bg-neutral-50/50 min-h-[44px]"
                  onClick={() => setExpandedId(expandedId === v.id ? null : v.id)}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0 flex-1">
                      <span className="flex items-center gap-1.5">
                        <svg className={`h-3 w-3 text-neutral-400 transition-transform shrink-0 ${expandedId === v.id ? 'rotate-90' : ''}`} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}><path strokeLinecap="round" strokeLinejoin="round" d="M9 5l7 7-7 7" /></svg>
                        <span className="font-bold text-charcoal text-sm">{s(v.vehicleNumber)}</span>
                        {s(v.vehicleType) && <span className={`rounded-md px-1 py-0.5 text-xs font-semibold ${s(v.vehicleType) === 'PV' ? 'bg-indigo-100 text-indigo-700' : s(v.vehicleType) === 'CV' ? 'bg-teal-100 text-teal-700' : 'bg-neutral-100 text-neutral-600'}`}>{s(v.vehicleType)}</span>}
                      </span>
                      <p className="text-xs text-neutral-500 truncate mt-0.5">{s(v.customerName) || '—'}</p>
                    </div>
                    {svcBadge && <span className={`rounded px-2 py-0.5 text-xs font-semibold shrink-0 ${svcBadge.cls}`}>{svcBadge.text}</span>}
                  </div>
                  <div className="flex flex-wrap gap-x-3 gap-y-0.5 text-xs text-neutral-500">
                    {s(v.model) && <span>Model: {s(v.model)}</span>}
                    {s(v.cceOwner) && <span>CCE: {s(v.cceOwner)}</span>}
                    {s(v.salesman) && <span>Sales: {s(v.salesman)}</span>}
                  </div>
                  {expandedId === v.id && (
                    <div className="pt-3 space-y-4" onClick={(e) => e.stopPropagation()}>
                      {/* Operations */}
                      <div className="rounded-lg border border-neutral-200 overflow-hidden">
                        <div className="bg-neutral-50 px-3 py-1.5 border-b border-neutral-200">
                          <h4 className="text-xs font-bold text-charcoal">Operations</h4>
                        </div>
                        <div className="px-3 py-2 grid grid-cols-2 gap-2">
                          <div><span className="text-xs text-neutral-500">Workshop</span><div className="mt-0.5"><EditCell value={s(v.workshop)} rowId={v.id} field="workshop" onSave={handleSave} /></div></div>
                          <div><span className="text-xs text-neutral-500">Accident To</span><div className="mt-0.5"><EditCell value={s(v.accidentTo)} rowId={v.id} field="accidentTo" onSave={handleSave} /></div></div>
                          <div><span className="text-xs text-neutral-500">Towing Vendor</span><div className="mt-0.5"><EditCell value={s(v.towingVendor)} rowId={v.id} field="towingVendor" onSave={handleSave} /></div></div>
                          <div><span className="text-xs text-neutral-500">Tow Phone</span><div className="mt-0.5"><EditCell value={s(v.towPhone)} rowId={v.id} field="towPhone" onSave={handleSave} /></div></div>
                        </div>
                      </div>
                      {/* Servicing */}
                      <div className="rounded-lg border border-neutral-200 overflow-hidden">
                        <div className="bg-neutral-50 px-3 py-1.5 border-b border-neutral-200">
                          <h4 className="text-xs font-bold text-charcoal">Servicing</h4>
                        </div>
                        <div className="px-3 py-2 space-y-2">
                          <div className="grid grid-cols-2 gap-2 text-xs">
                            <InfoCell label="Last SVC" value={s(v.lastServicingDate)} />
                            <InfoCell label="Next SVC" value={s(v.nextServicingDate)} />
                          </div>
                          <div className="grid grid-cols-2 gap-2">
                            <div><span className="text-xs text-neutral-500">App Booked</span><div className="mt-0.5"><EditCell value={s(v.servicingAppBooked)} rowId={v.id} field="servicingAppBooked" onSave={handleSave} /></div></div>
                            <div><span className="text-xs text-neutral-500">FMP</span><div className="mt-0.5"><EditCell value={s(v.dpsFmp)} rowId={v.id} field="dpsFmp" onSave={handleSave} /></div></div>
                          </div>
                        </div>
                      </div>
                      {/* Remarks */}
                      <div className="rounded-lg border border-neutral-200 overflow-hidden">
                        <div className="bg-neutral-50 px-3 py-1.5 border-b border-neutral-200">
                          <h4 className="text-xs font-bold text-charcoal">Remarks</h4>
                        </div>
                        <div className="px-3 py-2 space-y-2">
                          <div><span className="text-xs text-neutral-500 block mb-1">Warranty</span><EditArea value={s(v.warrantyRemarks)} rowId={v.id} field="warrantyRemarks" onSave={handleSave} /></div>
                          <div><span className="text-xs text-neutral-500 block mb-1">User Remarks</span><EditArea value={s(v.userRemarks)} rowId={v.id} field="userRemarks" onSave={handleSave} /></div>
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          {meta.totalPages > 1 && (
            <div className="flex items-center justify-between border-t border-neutral-100 px-4 py-2">
              <p className="text-xs text-neutral-500">{((page - 1) * limit) + 1}–{Math.min(page * limit, meta.total)} of {meta.total.toLocaleString()}</p>
              <div className="flex items-center gap-2">
                <button onClick={() => setPage((p) => Math.max(1, p - 1))} disabled={page === 1} className="rounded-lg border border-neutral-200 px-3 py-1 text-xs font-medium disabled:opacity-40 hover:bg-neutral-50">Prev</button>
                <span className="text-xs text-neutral-500">{page}/{meta.totalPages}</span>
                <button onClick={() => setPage((p) => Math.min(meta.totalPages, p + 1))} disabled={page >= meta.totalPages} className="rounded-lg border border-neutral-200 px-3 py-1 text-xs font-medium disabled:opacity-40 hover:bg-neutral-50">Next</button>
              </div>
            </div>
          )}
        </>
      )}
    </>
  );
}
