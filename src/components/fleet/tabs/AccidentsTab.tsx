'use client';

import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useState, useCallback, useRef, useEffect, Fragment } from 'react';
import EmptyState from '@/components/ui/EmptyState';

interface AccidentRow { id: string; [key: string]: unknown; }
interface AccidentResponse { success: boolean; data: AccidentRow[]; }

function s(v: unknown): string { return String(v ?? ''); }

function EditCell({ value, rowId, field, onSave }: { value: string; rowId: string; field: string; onSave: (id: string, key: string, val: string) => void }) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(value);
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => { if (editing) ref.current?.focus(); }, [editing]);
  const commit = useCallback(() => { if (draft.trim() !== value.trim()) onSave(rowId, field, draft.trim()); setEditing(false); }, [draft, value, rowId, field, onSave]);
  if (!editing) return <span className="cursor-pointer rounded px-1 -mx-1 hover:bg-amber-50 hover:outline hover:outline-1 hover:outline-amber-200 min-w-[1.5rem] inline-block" onClick={() => { setDraft(value); setEditing(true); }}>{value || <span className="text-neutral-300">—</span>}</span>;
  return <input ref={ref} value={draft} onChange={(e) => setDraft(e.target.value)} onBlur={commit} onKeyDown={(e) => { if (e.key === 'Enter') commit(); if (e.key === 'Escape') { setDraft(value); setEditing(false); } }} className="w-full rounded border border-amber-300 bg-amber-50 px-1 py-0.5 text-xs outline-none focus:ring-1 focus:ring-amber-400" />;
}

function EditArea({ value, rowId, field, onSave }: { value: string; rowId: string; field: string; onSave: (id: string, key: string, val: string) => void }) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(value);
  const ref = useRef<HTMLTextAreaElement>(null);
  useEffect(() => { if (editing) ref.current?.focus(); }, [editing]);
  const commit = useCallback(() => { if (draft.trim() !== value.trim()) onSave(rowId, field, draft.trim()); setEditing(false); }, [draft, value, rowId, field, onSave]);
  if (!editing) return <div className="cursor-pointer rounded px-1 py-0.5 text-xs text-neutral-700 whitespace-pre-wrap break-words min-h-[1.2rem] hover:bg-amber-50 hover:outline hover:outline-1 hover:outline-amber-200" onClick={() => { setDraft(value); setEditing(true); }}>{value || <span className="text-neutral-300 italic">—</span>}</div>;
  return <textarea ref={ref} value={draft} onChange={(e) => setDraft(e.target.value)} onBlur={commit} onKeyDown={(e) => { if (e.key === 'Escape') { setDraft(value); setEditing(false); } }} rows={2} className="w-full rounded border border-amber-300 bg-amber-50 px-2 py-1 text-xs outline-none focus:ring-1 focus:ring-amber-400 resize-y" />;
}

function InfoCell({ label, value }: { label: string; value: unknown }) {
  const v = String(value ?? '');
  if (!v) return null;
  return <div><span className="text-[11px] text-neutral-500">{label}</span><p className="text-xs text-neutral-700 mt-0.5 whitespace-pre-wrap break-words">{v}</p></div>;
}

export default function AccidentsTab() {
  const queryClient = useQueryClient();
  const [search, setSearch] = useState('');
  const [expandedId, setExpandedId] = useState<string | null>(null);

  const { data, isLoading, isError } = useQuery<AccidentResponse>({
    queryKey: ['fleet-accidents'],
    queryFn: async () => { const res = await fetch('/api/fleet/accidents'); if (!res.ok) throw new Error('Failed'); return res.json(); },
  });

  const mutation = useMutation({
    mutationFn: async ({ id, key, value }: { id: string; key: string; value: string }) => {
      const res = await fetch('/api/fleet/accidents', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id, [key]: value }) });
      if (!res.ok) throw new Error('Save failed');
      return res.json();
    },
    onMutate: async ({ id, key, value }) => {
      await queryClient.cancelQueries({ queryKey: ['fleet-accidents'] });
      const prev = queryClient.getQueryData(['fleet-accidents']);
      queryClient.setQueryData(['fleet-accidents'], (old: AccidentResponse | undefined) => {
        if (!old) return old;
        return { ...old, data: old.data.map((r) => r.id === id ? { ...r, [key]: value } : r) };
      });
      return { prev };
    },
    onError: (_e, _v, ctx) => { if (ctx?.prev) queryClient.setQueryData(['fleet-accidents'], ctx.prev); },
    onSettled: () => queryClient.invalidateQueries({ queryKey: ['fleet-accidents'] }),
  });

  const handleSave = useCallback((id: string, key: string, value: string) => { mutation.mutate({ id, key, value }); }, [mutation]);

  const allItems = data?.data ?? [];
  const items = search.trim()
    ? allItems.filter((r) => ['vehicleNumber', 'accidentNo', 'cce', 'customer', 'description', 'workshop'].some((k) => s(r[k]).toLowerCase().includes(search.toLowerCase())))
    : allItems;

  if (isLoading) return <div className="flex items-center justify-center py-16"><div className="h-5 w-5 animate-spin rounded-full border-2 border-charcoal border-t-transparent" /></div>;
  if (isError) return <div className="p-4"><EmptyState tone="error" title="Failed to load" /></div>;
  if (allItems.length === 0) return <div className="p-4"><EmptyState title="No accident cases" description="No active accident backlog." /></div>;

  return (
    <>
      <div className="flex items-center gap-2 border-b border-neutral-100 px-4 py-2">
        <input type="text" placeholder="Search..." value={search} onChange={(e) => setSearch(e.target.value)} className="flex-1 rounded-lg border border-neutral-200 bg-neutral-50 px-3 py-1.5 text-xs outline-none focus:border-charcoal focus:ring-1 focus:ring-charcoal/20" />
        <span className="text-[11px] text-neutral-500 whitespace-nowrap">{items.length}{search ? ` / ${allItems.length}` : ''} records{mutation.isPending && ' • Saving...'}</span>
      </div>

      <div className="overflow-x-auto">
        <table className="w-full text-xs">
          <thead>
            <tr className="bg-neutral-50/80">
              <th className="px-3 py-2 text-left label-th w-28">Vehicle</th>
              <th className="px-3 py-2 text-left label-th">Acc No</th>
              <th className="px-3 py-2 text-left label-th">CCE</th>
              <th className="px-3 py-2 text-left label-th">Claim</th>
              <th className="px-3 py-2 text-left label-th">Description</th>
              <th className="px-3 py-2 text-left label-th">Customer</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-neutral-100">
            {(() => {
              // Group by section
              const sections: { name: string; rows: typeof items }[] = [];
              let currentSection = '';
              for (const r of items) {
                const sec = s(r.section) || 'Active Backlog';
                if (sec !== currentSection) { sections.push({ name: sec, rows: [] }); currentSection = sec; }
                sections[sections.length - 1].rows.push(r);
              }
              return sections.map((sec) => (
                <Fragment key={sec.name}>
                  <tr className="bg-charcoal">
                    <td colSpan={6} className="px-4 py-2 text-xs font-bold text-white">{sec.name} <span className="ml-2 font-normal text-white/60">({sec.rows.length})</span></td>
                  </tr>
                  {sec.rows.map((r) => {
              const isExpanded = expandedId === r.id;
              return (
                <Fragment key={r.id}>
                  <tr className={`cursor-pointer transition-colors ${isExpanded ? 'bg-amber-50/40' : 'hover:bg-neutral-50/50'}`} onClick={() => setExpandedId(isExpanded ? null : r.id)}>
                    <td className="px-3 py-2">
                      <span className="flex items-center gap-1.5">
                        <svg className={`h-3 w-3 text-neutral-400 transition-transform shrink-0 ${isExpanded ? 'rotate-90' : ''}`} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}><path strokeLinecap="round" strokeLinejoin="round" d="M9 5l7 7-7 7" /></svg>
                        <span className="font-bold text-charcoal">{s(r.vehicleNumber)}</span>
                        {s(r.vehicleType) && <span className={`rounded-md px-1 py-0.5 text-[11px] font-semibold ${s(r.vehicleType) === 'PV' ? 'bg-indigo-100 text-indigo-700' : 'bg-teal-100 text-teal-700'}`}>{s(r.vehicleType)}</span>}
                      </span>
                    </td>
                    <td className="px-3 py-2 text-neutral-600 font-mono">{s(r.accidentNo)}</td>
                    <td className="px-3 py-2 text-neutral-700 font-medium">{s(r.cce)}</td>
                    <td className="px-3 py-2">
                      <span className={`rounded-md px-1.5 py-0.5 text-[11px] font-semibold ${s(r.claimType) === 'R' ? 'bg-blue-100 text-blue-700' : s(r.claimType) === 'TP' ? 'bg-amber-100 text-amber-700' : s(r.claimType).includes('NC') ? 'bg-red-100 text-red-700' : 'bg-neutral-100 text-neutral-600'}`}>{s(r.claimType) || '—'}</span>
                    </td>
                    <td className="px-3 py-2 text-neutral-600 max-w-[250px] truncate" title={s(r.description)}>{s(r.description) || '—'}</td>
                    <td className="px-3 py-2 text-neutral-500 max-w-[180px] truncate" title={s(r.customer)}>{s(r.customer) || '—'}</td>
                  </tr>

                  {isExpanded && (
                    <tr>
                      <td colSpan={6} className="p-0" onClick={(e) => e.stopPropagation()}>
                        <div className="border-t border-b-2 border-neutral-200 bg-white px-6 py-5">
                          {/* Header strip */}
                          <div className="flex items-center gap-3 mb-5 pb-4 border-b border-neutral-100 flex-wrap">
                            <span className="text-sm font-bold text-charcoal">{s(r.vehicleNumber)}</span>
                            <span className="text-xs text-neutral-500">MX #{s(r.accidentNo)}</span>
                            <span className="text-xs text-neutral-400">|</span>
                            <span className="text-xs text-neutral-500">{s(r.customer)}</span>
                            {s(r.daysInWs) && <span className={`ml-auto text-xs font-mono font-bold ${parseInt(s(r.daysInWs)) < 0 ? 'text-red-600' : 'text-neutral-600'}`}>{s(r.daysInWs)} days in WS</span>}
                            {s(r.mxStatus) && <span className="rounded px-2 py-0.5 text-[11px] font-semibold bg-blue-100 text-blue-700">{s(r.mxStatus)}</span>}
                          </div>

                          <div className="grid gap-4 lg:grid-cols-2">
                            {/* Left */}
                            <div className="space-y-4">
                              {/* Accident Details */}
                              <div className="rounded-lg border border-neutral-200 overflow-hidden">
                                <div className="bg-neutral-50 px-4 py-2 border-b border-neutral-200"><h4 className="text-[11px] font-bold text-charcoal">Accident Details</h4></div>
                                <div className="px-4 py-3 grid grid-cols-2 gap-3">
                                  <InfoCell label="Date of Accident" value={r.dateOfAccident} />
                                  <InfoCell label="Reporting Date" value={r.reportingDate} />
                                  <InfoCell label="Order ID" value={r.orderId} />
                                  <div><span className="text-[11px] text-neutral-500">Claim Type</span><div className="mt-0.5"><EditCell value={s(r.claimType)} rowId={r.id} field="claimType" onSave={handleSave} /></div></div>
                                  <div className="col-span-2"><span className="text-[11px] text-neutral-500">Description</span><div className="mt-0.5"><EditArea value={s(r.description)} rowId={r.id} field="description" onSave={handleSave} /></div></div>
                                </div>
                              </div>

                              {/* Workshop & Repair */}
                              <div className="rounded-lg border border-neutral-200 overflow-hidden">
                                <div className="bg-neutral-50 px-4 py-2 border-b border-neutral-200"><h4 className="text-[11px] font-bold text-charcoal">Workshop & Repair</h4></div>
                                <div className="px-4 py-3 grid grid-cols-2 gap-3">
                                  <div><span className="text-[11px] text-neutral-500">Workshop</span><div className="mt-0.5"><EditCell value={s(r.workshop)} rowId={r.id} field="workshop" onSave={handleSave} /></div></div>
                                  <div><span className="text-[11px] text-neutral-500">Est Ready</span><div className="mt-0.5"><EditCell value={s(r.estReady)} rowId={r.id} field="estReady" onSave={handleSave} /></div></div>
                                  <InfoCell label="Est No of Days" value={r.estNoDays} />
                                  <InfoCell label="Date in Workshop" value={r.dateInWs} />
                                  <InfoCell label="Days in Workshop" value={r.daysInWs} />
                                  <InfoCell label="Date Return" value={r.dateReturn} />
                                  <InfoCell label="Replacement Days" value={r.noRplDays} />
                                  <div className="col-span-2"><span className="text-[11px] text-neutral-500">Reason for Long Repair</span><div className="mt-0.5"><EditArea value={s(r.reasonLongRepair)} rowId={r.id} field="reasonLongRepair" onSave={handleSave} /></div></div>
                                </div>
                              </div>

                              {/* Action & Remarks */}
                              <div className="rounded-lg border border-neutral-200 overflow-hidden">
                                <div className="bg-neutral-50 px-4 py-2 border-b border-neutral-200"><h4 className="text-[11px] font-bold text-charcoal">Action & Remarks</h4></div>
                                <div className="px-4 py-3 space-y-3">
                                  <div><span className="text-[11px] text-neutral-500">Action / Follow Up</span><div className="mt-0.5"><EditArea value={s(r.actionFollowUp)} rowId={r.id} field="actionFollowUp" onSave={handleSave} /></div></div>
                                  <div><span className="text-[11px] text-neutral-500">Remarks</span><div className="mt-0.5"><EditArea value={s(r.remarks)} rowId={r.id} field="remarks" onSave={handleSave} /></div></div>
                                  <div><span className="text-[11px] text-neutral-500">Repair Remarks</span><div className="mt-0.5"><EditArea value={s(r.repairRemarks)} rowId={r.id} field="repairRemarks" onSave={handleSave} /></div></div>
                                  <div><span className="text-[11px] text-neutral-500">MX Status</span><div className="mt-0.5"><EditCell value={s(r.mxStatus)} rowId={r.id} field="mxStatus" onSave={handleSave} /></div></div>
                                </div>
                              </div>
                            </div>

                            {/* Right */}
                            <div className="space-y-4">
                              {/* Financial */}
                              <div className="rounded-lg border border-neutral-200 overflow-hidden">
                                <div className="bg-neutral-50 px-4 py-2 border-b border-neutral-200"><h4 className="text-[11px] font-bold text-charcoal">Financial & Excess</h4></div>
                                <div className="px-4 py-3 grid grid-cols-2 gap-3">
                                  <div><span className="text-[11px] text-neutral-500">Excess Billed (Before GST)</span><div className="mt-0.5"><EditCell value={s(r.excessAmount)} rowId={r.id} field="excessAmount" onSave={handleSave} /></div></div>
                                  <div><span className="text-[11px] text-neutral-500">CX Invoice No</span><div className="mt-0.5"><EditCell value={s(r.cxInvoiceNo)} rowId={r.id} field="cxInvoiceNo" onSave={handleSave} /></div></div>
                                  <div className="col-span-2"><span className="text-[11px] text-neutral-500">Undertaking Letter</span><div className="mt-0.5"><EditCell value={s(r.undertakingLetter)} rowId={r.id} field="undertakingLetter" onSave={handleSave} /></div></div>
                                  <div><span className="text-[11px] text-neutral-500">TM Excess</span><div className="mt-0.5"><EditCell value={s(r.tmExcess)} rowId={r.id} field="tmExcess" onSave={handleSave} /></div></div>
                                  <div><span className="text-[11px] text-neutral-500">Customer OD Excess</span><div className="mt-0.5"><EditCell value={s(r.customerOdExcess)} rowId={r.id} field="customerOdExcess" onSave={handleSave} /></div></div>
                                  <div><span className="text-[11px] text-neutral-500">Customer TP Excess</span><div className="mt-0.5"><EditCell value={s(r.customerTpExcess)} rowId={r.id} field="customerTpExcess" onSave={handleSave} /></div></div>
                                  <InfoCell label="MX Acc Excess Customer" value={r.mxAccExcessCustomer} />
                                  <InfoCell label="MX OD Excess" value={r.mxOdExcess} />
                                  <InfoCell label="MX TP Excess" value={r.mxTpExcess} />
                                </div>
                              </div>

                              {/* TP Claim */}
                              <div className="rounded-lg border border-neutral-200 overflow-hidden">
                                <div className="bg-neutral-50 px-4 py-2 border-b border-neutral-200"><h4 className="text-[11px] font-bold text-charcoal">TP Claim</h4></div>
                                <div className="px-4 py-3 grid grid-cols-2 gap-3">
                                  <div><span className="text-[11px] text-neutral-500">TP Insurance</span><div className="mt-0.5"><EditCell value={s(r.tpInsurance)} rowId={r.id} field="tpInsurance" onSave={handleSave} /></div></div>
                                  <div><span className="text-[11px] text-neutral-500">Surveyor Given Day</span><div className="mt-0.5"><EditCell value={s(r.surveyorGivenDay)} rowId={r.id} field="surveyorGivenDay" onSave={handleSave} /></div></div>
                                  <div className="col-span-2"><span className="text-[11px] text-neutral-500">Towing Claim for TP</span><div className="mt-0.5"><EditCell value={s(r.towingClaimTp)} rowId={r.id} field="towingClaimTp" onSave={handleSave} /></div></div>
                                </div>
                              </div>

                              {/* Vehicle & Customer Info (read-only from VLOOKUP) */}
                              <div className="rounded-lg border border-neutral-200 overflow-hidden">
                                <div className="bg-neutral-50 px-4 py-2 border-b border-neutral-200"><h4 className="text-[11px] font-bold text-charcoal">Vehicle & Customer</h4></div>
                                <div className="px-4 py-3 grid grid-cols-2 gap-3">
                                  <InfoCell label="Driver/User" value={r.driverUser} />
                                  <InfoCell label="Customer" value={r.customer} />
                                  <InfoCell label="Current Customer" value={r.currentCustomer} />
                                  <InfoCell label="CCE" value={r.cce} />
                                  <InfoCell label="Sales" value={r.sale} />
                                  <InfoCell label="Sales Code" value={r.saleCode} />
                                  <InfoCell label="Vehicle Type" value={r.vehicleType} />
                                  <InfoCell label="Next SVC Date" value={r.nextSvcDate} />
                                  <InfoCell label="SVC Days to Due" value={r.servicingDaysToDue} />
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
                </Fragment>
              ));
            })()}
          </tbody>
        </table>
      </div>
      <div className="border-t border-neutral-100 px-4 py-2 text-xs text-neutral-400">{items.length} records</div>
    </>
  );
}
