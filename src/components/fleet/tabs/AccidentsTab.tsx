'use client';

import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState, useCallback, useEffect, Fragment } from 'react';
import EmptyState from '@/components/ui/EmptyState';
import Button from '@/components/ui/Button';
import Spinner from '@/components/ui/spinner';
import StatusBadge, { type StatusTone } from '@/components/ui/StatusBadge';
import SaveBar from '@/components/ui/SaveBar';
import { useStagedEdits } from '@/hooks/useStagedEdits';
import { useUnsavedGuard } from '@/hooks/useUnsavedGuard';
import { useEditableFields } from '@/hooks/useEditableFields';
import { normalizeSalesperson } from '@/lib/salesperson';

interface AccidentRow { id: string; [key: string]: unknown; }
interface AccidentResponse { success: boolean; data: AccidentRow[]; }

function s(v: unknown): string { return String(v ?? ''); }

const SECTIONS = [
  'Active Backlog',
  'AETOS (PENDING FOR ARRANGEMENT)',
  'PENDING FOR ARRANGEMENT (DURING NEXT SERVICING APPOINTMENT)4771',
  'REPAIR DONE PENDING FOR BILLING',
  '- TO CHECK / BILL UPON CLOSE RENTAL -',
  'Repudiate Case TO CHECK / BILL UPON CLOSE RENTAL -',
  'In Workshop',
  'Repair Completed',
];

const SECTION_SHORT: Record<string, string> = {
  'Active Backlog': 'Active Backlog',
  'AETOS (PENDING FOR ARRANGEMENT)': 'Aetos — Pending Arrangement',
  'PENDING FOR ARRANGEMENT (DURING NEXT SERVICING APPOINTMENT)4771': 'Pending Arrangement (Next Servicing)',
  'REPAIR DONE PENDING FOR BILLING': 'Repair Done — Pending Billing',
  '- TO CHECK / BILL UPON CLOSE RENTAL -': 'Check / Bill on Close Rental',
  'Repudiate Case TO CHECK / BILL UPON CLOSE RENTAL -': 'Repudiate Case',
  'In Workshop': 'In Workshop',
  'Repair Completed': 'Repair Completed',
};

function EditCell({ value, rowId, field, onSave, disabled = false }: { value: string; rowId: string; field: string; onSave: (id: string, key: string, val: string) => void; disabled?: boolean }) {
  // react-doctor-disable-next-line react-doctor/rerender-state-only-in-handlers -- editing IS read in render: `if (!editing) return <button .../>` branches the JSX
  const [editing, setEditing] = useState(false);
  // react-doctor-disable-next-line react-doctor/no-derived-useState -- user-editable draft; reset from prop when entering edit mode
  const [draft, setDraft] = useState(value);
  const commit = useCallback(() => { if (draft.trim() !== value.trim()) onSave(rowId, field, draft.trim()); setEditing(false); }, [draft, value, rowId, field, onSave]);
  // Detail-panel surface — always-visible box: white/bordered when editable,
  // grey when the role has no grant.
  if (disabled) return <span aria-label={`${field} (read-only)`} title="Your role has no edit permission for this field" className="flex min-h-8 w-full cursor-not-allowed items-center rounded-lg border border-neutral-200 bg-neutral-100 px-2.5 py-1 text-left text-xs text-neutral-500">{value || <span className="text-neutral-300">-</span>}</span>;
  if (!editing) return <button type="button" aria-label={`Edit ${field}`} title="Click to edit" className="interactive flex min-h-8 w-full cursor-pointer items-center rounded-lg border border-neutral-200 bg-white px-2.5 py-1 text-left text-xs hover:border-charcoal" onClick={() => { setDraft(value); setEditing(true); }}>{value || <span className="text-neutral-300">-</span>}</button>;
  return <input ref={(el) => { el?.focus(); }} aria-label={`Edit ${field}`} value={draft} onChange={(e) => setDraft(e.target.value)} onBlur={commit} onKeyDown={(e) => { if (e.key === 'Enter') commit(); if (e.key === 'Escape') { setDraft(value); setEditing(false); } }} className="min-h-8 w-full rounded-lg border border-amber-300 bg-amber-50 px-2.5 py-1 text-xs outline-none focus:ring-1 focus:ring-amber-400" />;
}

function EditArea({ value, rowId, field, onSave, disabled = false }: { value: string; rowId: string; field: string; onSave: (id: string, key: string, val: string) => void; disabled?: boolean }) {
  // react-doctor-disable-next-line react-doctor/rerender-state-only-in-handlers -- editing IS read in render: `if (!editing) return <button .../>` branches the JSX
  const [editing, setEditing] = useState(false);
  // react-doctor-disable-next-line react-doctor/no-derived-useState -- user-editable draft; reset from prop when entering edit mode
  const [draft, setDraft] = useState(value);
  const commit = useCallback(() => { if (draft.trim() !== value.trim()) onSave(rowId, field, draft.trim()); setEditing(false); }, [draft, value, rowId, field, onSave]);
  if (disabled) return <span aria-label={`${field} (read-only)`} title="Your role has no edit permission for this field" className="block min-h-[3.25rem] w-full cursor-not-allowed whitespace-pre-wrap break-words rounded-lg border border-neutral-200 bg-neutral-100 px-2.5 py-1.5 text-left text-xs text-neutral-500">{value || <span className="text-neutral-300 italic">-</span>}</span>;
  if (!editing) return <button type="button" aria-label={`Edit ${field}`} title="Click to edit" className="interactive block min-h-[3.25rem] w-full cursor-pointer whitespace-pre-wrap break-words rounded-lg border border-neutral-200 bg-white px-2.5 py-1.5 text-left text-xs text-neutral-700 hover:border-charcoal" onClick={() => { setDraft(value); setEditing(true); }}>{value || <span className="text-neutral-300 italic">-</span>}</button>;
  return <textarea ref={(el) => { el?.focus(); }} aria-label={`Edit ${field}`} value={draft} onChange={(e) => setDraft(e.target.value)} onBlur={commit} onKeyDown={(e) => { if (e.key === 'Escape') { setDraft(value); setEditing(false); } }} rows={2} className="w-full rounded border border-amber-300 bg-amber-50 px-2 py-1 text-xs outline-none focus:ring-1 focus:ring-amber-400 resize-y" />;
}

function InfoCell({ label, value }: { label: string; value: unknown }) {
  const v = String(value ?? '');
  if (!v) return null;
  return <div><span className="text-xs text-neutral-500">{label}</span><p className="text-xs text-neutral-700 mt-0.5 whitespace-pre-wrap break-words">{v}</p></div>;
}

// Claim-type → semantic tone mapping. Keeps the decal palette consistent with
// the global status-token set (StatusBadge backs all callers).
function claimTypeTone(claim: string): StatusTone {
  if (claim === 'R') return 'info';
  if (claim === 'TP') return 'warning';
  if (claim.includes('NC')) return 'danger';
  return 'neutral';
}

interface AccidentDetailBodyProps {
  r: AccidentRow;
  handleSave: (id: string, field: string, value: string) => void;
  canEdit: (field: string) => boolean;
}

/**
 * Expanded accident-row detail body. Extracted from the table row so the
 * dense card grid stays within the JSX depth budget; behaviour is unchanged.
 */
function AccidentDetailBody({ r, handleSave, canEdit }: AccidentDetailBodyProps) {
  return (
      <div className="border-t border-b-2 border-neutral-200 bg-white px-6 py-5">
        <div className="flex items-center gap-3 mb-5 pb-4 border-b border-neutral-100 flex-wrap">
          <span className="text-sm font-bold text-charcoal">{s(r.vehicleNumber)}</span>
          <span className="text-xs text-neutral-500">MX #{s(r.accidentNo)}</span>
          <span className="text-xs text-neutral-400">|</span>
          <span className="text-xs text-neutral-500">{s(r.customer)}</span>
          {s(r.daysInWs) && <span className={`ml-auto text-xs font-mono font-bold ${parseInt(s(r.daysInWs)) < 0 ? 'text-red-600' : 'text-neutral-600'}`}>{s(r.daysInWs)} days in WS</span>}
          {s(r.mxStatus) && <StatusBadge tone="info" size="sm">{s(r.mxStatus)}</StatusBadge>}
        </div>
        <div className="grid gap-4 lg:grid-cols-2">
          <div className="space-y-4">
            <div className="rounded-lg border border-neutral-200 overflow-hidden">
              <div className="bg-neutral-50 px-4 py-2 border-b border-neutral-200"><h4 className="text-xs font-semibold text-charcoal">Accident Details</h4></div>
              <div className="px-4 py-3 grid grid-cols-2 gap-3">
                <InfoCell label="Date of Accident" value={r.dateOfAccident} />
                <InfoCell label="Reporting Date" value={r.reportingDate} />
                <InfoCell label="Order ID" value={r.orderId} />
                <div><span className="text-xs text-neutral-500">Claim Type</span><div className="mt-0.5"><EditCell value={s(r.claimType)} rowId={r.id} field="claimType" onSave={handleSave} disabled={!canEdit('claimType')} /></div></div>
                <div className="col-span-2"><span className="text-xs text-neutral-500">Description</span><div className="mt-0.5"><EditArea value={s(r.description)} rowId={r.id} field="description" onSave={handleSave} disabled={!canEdit('description')} /></div></div>
              </div>
            </div>
            <div className="rounded-lg border border-neutral-200 overflow-hidden">
              <div className="bg-neutral-50 px-4 py-2 border-b border-neutral-200"><h4 className="text-xs font-semibold text-charcoal">Workshop & Repair</h4></div>
              <div className="px-4 py-3 grid grid-cols-2 gap-3">
                <div><span className="text-xs text-neutral-500">Workshop</span><div className="mt-0.5"><EditCell value={s(r.workshop)} rowId={r.id} field="workshop" onSave={handleSave} disabled={!canEdit('workshop')} /></div></div>
                <InfoCell label="Days in Workshop" value={r.daysInWs} />
                <InfoCell label="Date in Workshop" value={r.dateInWs} />
                <InfoCell label="Date Return" value={r.dateReturn} />
                <div className="col-span-2"><span className="text-xs text-neutral-500">Reason Long Repair</span><div className="mt-0.5"><EditArea value={s(r.reasonLongRepair)} rowId={r.id} field="reasonLongRepair" onSave={handleSave} /></div></div>
              </div>
            </div>
            <div className="rounded-lg border border-neutral-200 overflow-hidden">
              <div className="bg-neutral-50 px-4 py-2 border-b border-neutral-200"><h4 className="text-xs font-semibold text-charcoal">Action & Remarks</h4></div>
              <div className="px-4 py-3 space-y-3">
                <div><span className="text-xs text-neutral-500">Action / Follow Up</span><div className="mt-0.5"><EditArea value={s(r.actionFollowUp)} rowId={r.id} field="actionFollowUp" onSave={handleSave} /></div></div>
                <div><span className="text-xs text-neutral-500">Remarks</span><div className="mt-0.5"><EditArea value={s(r.remarks)} rowId={r.id} field="remarks" onSave={handleSave} disabled={!canEdit('remarks')} /></div></div>
                <div><span className="text-xs text-neutral-500">Repair Remarks</span><div className="mt-0.5"><EditArea value={s(r.repairRemarks)} rowId={r.id} field="repairRemarks" onSave={handleSave} /></div></div>
                <div><span className="text-xs text-neutral-500">MX Status</span><div className="mt-0.5"><EditCell value={s(r.mxStatus)} rowId={r.id} field="mxStatus" onSave={handleSave} disabled={!canEdit('mxStatus')} /></div></div>
              </div>
            </div>
          </div>
          <div className="space-y-4">
            <div className="rounded-lg border border-neutral-200 overflow-hidden">
              <div className="bg-neutral-50 px-4 py-2 border-b border-neutral-200"><h4 className="text-xs font-semibold text-charcoal">Financial & Excess</h4></div>
              <div className="px-4 py-3 grid grid-cols-2 gap-3">
                <div><span className="text-xs text-neutral-500">Excess Billed</span><div className="mt-0.5"><EditCell value={s(r.excessAmount)} rowId={r.id} field="excessAmount" onSave={handleSave} disabled={!canEdit('excessAmount')} /></div></div>
                <div><span className="text-xs text-neutral-500">CX Invoice</span><div className="mt-0.5"><EditCell value={s(r.cxInvoiceNo)} rowId={r.id} field="cxInvoiceNo" onSave={handleSave} /></div></div>
                <div><span className="text-xs text-neutral-500">TM Excess</span><div className="mt-0.5"><EditCell value={s(r.tmExcess)} rowId={r.id} field="tmExcess" onSave={handleSave} /></div></div>
                <div><span className="text-xs text-neutral-500">OD Excess</span><div className="mt-0.5"><EditCell value={s(r.customerOdExcess)} rowId={r.id} field="customerOdExcess" onSave={handleSave} /></div></div>
                <div><span className="text-xs text-neutral-500">TP Excess</span><div className="mt-0.5"><EditCell value={s(r.customerTpExcess)} rowId={r.id} field="customerTpExcess" onSave={handleSave} /></div></div>
                <div><span className="text-xs text-neutral-500">Malaysia Excess</span><div className="mt-0.5"><EditCell value={s(r.malaysiaExcess)} rowId={r.id} field="malaysiaExcess" onSave={handleSave} /></div></div>
                <div><span className="text-xs text-neutral-500">Windscreen Excess</span><div className="mt-0.5"><EditCell value={s(r.windscreenExcess)} rowId={r.id} field="windscreenExcess" onSave={handleSave} /></div></div>
                <InfoCell label="MX OD Excess" value={r.mxOdExcess} />
                <InfoCell label="MX TP Excess" value={r.mxTpExcess} />
              </div>
            </div>
            <div className="rounded-lg border border-neutral-200 overflow-hidden">
              <div className="bg-neutral-50 px-4 py-2 border-b border-neutral-200"><h4 className="text-xs font-semibold text-charcoal">TP Claim</h4></div>
              <div className="px-4 py-3 grid grid-cols-2 gap-3">
                <div><span className="text-xs text-neutral-500">TP Insurance</span><div className="mt-0.5"><EditCell value={s(r.tpInsurance)} rowId={r.id} field="tpInsurance" onSave={handleSave} /></div></div>
                <div><span className="text-xs text-neutral-500">Surveyor Day</span><div className="mt-0.5"><EditCell value={s(r.surveyorGivenDay)} rowId={r.id} field="surveyorGivenDay" onSave={handleSave} /></div></div>
                <div className="col-span-2"><span className="text-xs text-neutral-500">Towing Claim TP</span><div className="mt-0.5"><EditCell value={s(r.towingClaimTp)} rowId={r.id} field="towingClaimTp" onSave={handleSave} /></div></div>
              </div>
            </div>
            <div className="rounded-lg border border-neutral-200 overflow-hidden">
              <div className="bg-neutral-50 px-4 py-2 border-b border-neutral-200"><h4 className="text-xs font-semibold text-charcoal">Vehicle & Customer</h4></div>
              <div className="px-4 py-3 grid grid-cols-2 gap-3">
                <InfoCell label="Customer" value={r.customer} />
                <InfoCell label="Current Customer" value={r.currentCustomer} />
                <InfoCell label="CCE" value={r.cce} />
                <InfoCell label="Sales" value={r.sale} />
                <InfoCell label="Vehicle Type" value={r.vehicleType} />
                <InfoCell label="Next SVC" value={r.nextSvcDate} />
              </div>
            </div>
          </div>
        </div>
      </div>
  );
}

export default function AccidentsTab() {
  const queryClient = useQueryClient();
  const [search, setSearch] = useState('');
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [showAdd, setShowAdd] = useState(false);
  const [collapsedSections, setCollapsedSections] = useState<Record<string, boolean>>({});

  const editableFields = useEditableFields('accidents');
  const canEdit = (f: string) => editableFields === null || editableFields.has(f);

  const { data, isLoading, isError } = useQuery<AccidentResponse>({
    queryKey: ['fleet-accidents'],
    queryFn: async () => { const res = await fetch('/api/fleet/accidents'); if (!res.ok) throw new Error('Failed'); return res.json(); },
  });

  const { stage: handleSave, save, discard, isDirty, count, saving } = useStagedEdits({
    queryKey: ['fleet-accidents'],
    patchRow: async (id, fields) => {
      const res = await fetch('/api/fleet/accidents', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id, ...fields }) });
      if (!res.ok) throw new Error('Save failed');
    },
    applyOptimistic: (old, id, field, value) => {
      const data = old as AccidentResponse | undefined;
      if (!data) return old;
      return { ...data, data: data.data.map((r) => r.id === id ? { ...r, [field]: value } : r) };
    },
  });

  useUnsavedGuard(isDirty);

  const handleSectionChange = useCallback((row: AccidentRow, value: string) => {
    // Section mutation. When value === 'In Workshop', the PATCH /api/fleet/accidents
    // server-side side-effect creates a workshop_jobs row (with duplicate guard).
    handleSave(row.id, 'section', value);
  }, [handleSave]);

  const allItems = data?.data ?? [];
  const visibleItems = allItems.filter((r) => s(r.section) !== 'Repair Completed');
  const items = search.trim()
    ? visibleItems.filter((r) => ['vehicleNumber', 'accidentNo', 'cce', 'customer', 'description', 'workshop'].some((k) => s(r[k]).toLowerCase().includes(search.toLowerCase())))
    : visibleItems;

  // Group by section
  const grouped: { name: string; shortName: string; rows: typeof items }[] = [];
  const sectionOrder = new Map<string, typeof items>();
  for (const r of items) {
    const sec = s(r.section) || 'Active Backlog';
    if (!sectionOrder.has(sec)) sectionOrder.set(sec, []);
    sectionOrder.get(sec)!.push(r);
  }
  for (const [name, rows] of sectionOrder) {
    grouped.push({ name, shortName: SECTION_SHORT[name] || name, rows });
  }

  if (isLoading) return <><SaveBar count={count} saving={saving} onSave={save} onDiscard={discard} /><div className="flex items-center justify-center py-16"><Spinner size="sm" /></div></>;
  if (isError) return <><SaveBar count={count} saving={saving} onSave={save} onDiscard={discard} /><div className="p-4"><EmptyState tone="error" title="Failed to load" /></div></>;
  if (allItems.length === 0) return <><SaveBar count={count} saving={saving} onSave={save} onDiscard={discard} /><div className="p-4"><EmptyState title="No accident cases" /></div></>;

  return (
    <>
      <SaveBar count={count} saving={saving} onSave={save} onDiscard={discard} />
      {/* Search + Add */}
      <div className="flex items-center gap-2 border-b border-neutral-100 px-4 py-2">
        <input type="text" aria-label="Search accidents" placeholder="Search vehicle, CCE, customer..." value={search} onChange={(e) => setSearch(e.target.value)} className="flex-1 rounded-lg border border-neutral-200 bg-neutral-50 px-3 py-1.5 text-xs outline-none focus:border-charcoal" />
        <Button size="compact" onClick={() => setShowAdd(true)}
          icon={<svg className="size-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}><path strokeLinecap="round" strokeLinejoin="round" d="M12 4.5v15m7.5-7.5h-15" /></svg>}>
          Add Accident
        </Button>
        <span className="text-xs text-neutral-500 whitespace-nowrap">{items.length} records{saving && ' • Saving...'}</span>
      </div>

      {/* Add Form */}
      {showAdd && <AddAccidentForm onClose={() => setShowAdd(false)} onCreated={() => { setShowAdd(false); queryClient.invalidateQueries({ queryKey: ['fleet-accidents'] }); }} />}

      {/* Table with sections — gold list-page header band */}
      <div className="crm-list-table overflow-x-auto">
        <table className="w-full text-xs">
          <thead>
            <tr>
              <th className="p-3 text-left label-th w-28">Vehicle</th>
              <th className="p-3 text-left label-th">Acc No</th>
              <th className="p-3 text-left label-th">CCE</th>
              <th className="p-3 text-left label-th">Claim</th>
              <th className="p-3 text-left label-th">Description</th>
              <th className="p-3 text-left label-th w-36">Move To</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-neutral-100">
      {grouped.map((sec) => {
        const isCollapsed = collapsedSections[sec.name];
        return (
          <Fragment key={sec.name}>
            <tr
              className="bg-charcoal cursor-pointer"
              tabIndex={0}
              onClick={() => setCollapsedSections(p => ({ ...p, [sec.name]: !p[sec.name] }))}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  setCollapsedSections(p => ({ ...p, [sec.name]: !p[sec.name] }));
                }
              }}
            >
              <td colSpan={6} className="px-4 py-2">
                <span className="flex items-center gap-2">
                  <svg className={`size-3 text-white/60 transition-transform ${isCollapsed ? '' : 'rotate-90'}`} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}><path strokeLinecap="round" strokeLinejoin="round" d="M9 5l7 7-7 7" /></svg>
                  <span className="text-xs font-bold text-white">{sec.shortName}</span>
                  <span className="text-xs text-white/50">{sec.rows.length}</span>
                </span>
              </td>
            </tr>
            {!isCollapsed && sec.rows.map((r) => {
                      const isExpanded = expandedId === r.id;
                      return (
                        <Fragment key={r.id}>
                          <tr
                            className={`cursor-pointer transition-colors ${isExpanded ? 'bg-amber-50/40' : 'hover:bg-neutral-50/50'}`}
                            tabIndex={0}
                            onClick={() => setExpandedId(isExpanded ? null : r.id)}
                            onKeyDown={(e) => {
                              if (e.target !== e.currentTarget) return;
                              if (e.key === 'Enter' || e.key === ' ') {
                                e.preventDefault();
                                setExpandedId(isExpanded ? null : r.id);
                              }
                            }}
                          >
                            <td className="px-3 py-2.5">
                              <span className="flex items-center gap-1.5">
                                <svg className={`size-3 text-neutral-400 transition-transform shrink-0 ${isExpanded ? 'rotate-90' : ''}`} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}><path strokeLinecap="round" strokeLinejoin="round" d="M9 5l7 7-7 7" /></svg>
                                <span className="font-bold text-charcoal">{s(r.vehicleNumber)}</span>
                              </span>
                            </td>
                            <td className="px-3 py-2.5 text-neutral-600 font-mono">{s(r.accidentNo)}</td>
                            <td className="px-3 py-2.5 text-neutral-700 font-medium">{s(r.cce)}</td>
                            <td className="px-3 py-2.5">
                              <StatusBadge tone={claimTypeTone(s(r.claimType))} size="sm">{s(r.claimType) || '—'}</StatusBadge>
                            </td>
                            <td className="px-3 py-2.5 text-neutral-600 max-w-[200px] truncate" title={s(r.description)}>{s(r.description) || '—'}</td>
                            <td className="px-3 py-2" onClick={(e) => e.stopPropagation()}>
                              <select
                                value={s(r.section)}
                                onChange={(e) => { void handleSectionChange(r, e.target.value); }}
                                disabled={!canEdit('section')}
                                title={canEdit('section') ? undefined : 'Your role has no edit permission for this field'}
                                aria-label={`Change section for accident ${s(r.vehicleNumber) || s(r.accidentNo) || 'case'}`}
                                className="h-7 w-full rounded-md border border-neutral-200 bg-white px-1 text-xs focus:border-charcoal focus:outline-none disabled:cursor-not-allowed disabled:opacity-60"
                              >
                                {SECTIONS.map((sec) => <option key={sec} value={sec}>{SECTION_SHORT[sec] || sec}</option>)}
                              </select>
                            </td>
                          </tr>

                          {isExpanded && (
                            <tr>
                              <td colSpan={6} className="p-0" onClick={(e) => e.stopPropagation()}>
                                <AccidentDetailBody r={r} handleSave={handleSave} canEdit={canEdit} />
                              </td>
                            </tr>
                          )}
                        </Fragment>
                      );
                    })}
          </Fragment>
        );
      })}
          </tbody>
        </table>
      </div>
      <div className="border-t border-neutral-100 px-4 py-2 text-xs text-neutral-400">{items.length} records across {grouped.length} sections</div>
    </>
  );
}

// ── Add Accident Form ──────────────────────────────────────

interface VehicleLookupData {
  cce: string | null;
  salesperson: string | null;
  customer: string | null;
  customerCode: string | null;
  thirdPartyExcess: number | null;
  odExcess: number | null;
  malaysiaExcess: number | null;
  windscreenExcess: number | null;
}

interface VehicleLookupResponse {
  success: boolean;
  data?: VehicleLookupData;
  error?: string;
}

function formatCurrency(n: number | null | undefined): string {
  if (n === null || n === undefined) return '—';
  const num = typeof n === 'number' ? n : Number(n);
  if (!Number.isFinite(num)) return '—';
  return `$${num.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

const ADD_ACCIDENT_INPUT_CLS = "h-8 w-full rounded-lg border border-neutral-200 px-3 text-xs focus:border-charcoal focus:outline-none";
const ADD_ACCIDENT_READONLY_CLS = `${ADD_ACCIDENT_INPUT_CLS} bg-neutral-100 text-neutral-600 cursor-not-allowed`;

// react-doctor-disable-next-line react-doctor/prefer-useReducer -- accident form has independent slices (vehicle lookup async, fields, submit); each owns its own update lifecycle
function AddAccidentForm({ onClose, onCreated }: { onClose: () => void; onCreated: () => void }) {
  // TODO: refactor to useReducer (7 useState — form fields + lookup/submit state)
  const [vehicleNumber, setVehicleNumber] = useState('');
  const [cce, setCce] = useState('');
  const [lookup, setLookup] = useState<VehicleLookupData | null>(null);
  const [lookupLoading, setLookupLoading] = useState(false);
  const [lookupWarning, setLookupWarning] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  const inputCls = ADD_ACCIDENT_INPUT_CLS;
  const readOnlyCls = ADD_ACCIDENT_READONLY_CLS;

  // Debounced auto-lookup — runs when the user pauses typing in Vehicle Number.
  // react-doctor-disable-next-line react-doctor/no-fetch-in-effect -- debounced lookup driven by user typing with cancellation; not a one-shot mount fetch, react-doctor/no-cascading-set-state
  useEffect(() => {
    const vn = vehicleNumber.trim();
    if (!vn) {
      // Cleared — wipe any prior lookup state.
      // eslint-disable-next-line react-hooks/set-state-in-effect -- pre-existing pattern; flagged after react-hooks plugin bump
      setLookup(null);
      setLookupWarning(null);
      setLookupLoading(false);
      return;
    }

    let cancelled = false;
    const timer = setTimeout(async () => {
      setLookupLoading(true);
      setLookupWarning(null);
      try {
        const res = await fetch(`/api/fleet/vehicle-lookup?vehicleNumber=${encodeURIComponent(vn)}`);
        if (cancelled) return;
        if (!res.ok) {
          setLookup(null);
          setLookupWarning('No vehicle data found — you can still submit.');
          return;
        }
        const json: VehicleLookupResponse = await res.json();
        if (cancelled) return;
        if (json.success && json.data) {
          setLookup(json.data);
          // Only auto-fill CCE when the user hasn't already typed one.
          setCce(prev => (prev.trim() === '' && json.data?.cce ? String(json.data.cce) : prev));
        } else {
          setLookup(null);
          setLookupWarning('No vehicle data found — you can still submit.');
        }
      } catch {
        if (cancelled) return;
        setLookup(null);
        setLookupWarning('No vehicle data found — you can still submit.');
      } finally {
        // react-doctor-disable-next-line react-doctor/no-loading-flag-reset-outside-finally -- reset IS in finally; the !cancelled guard is deliberate so a superseded/unmounted lookup doesn't clear the flag owned by the newer active request
        if (!cancelled) setLookupLoading(false);
      }
    }, 400);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [vehicleNumber]);

  const triggerLookupNow = useCallback(async () => {
    const vn = vehicleNumber.trim();
    if (!vn) return;
    setLookupLoading(true);
    setLookupWarning(null);
    try {
      const res = await fetch(`/api/fleet/vehicle-lookup?vehicleNumber=${encodeURIComponent(vn)}`);
      if (!res.ok) {
        setLookup(null);
        setLookupWarning('No vehicle data found — you can still submit.');
        return;
      }
      const json: VehicleLookupResponse = await res.json();
      if (json.success && json.data) {
        setLookup(json.data);
        setCce(prev => (prev.trim() === '' && json.data?.cce ? String(json.data.cce) : prev));
      } else {
        setLookup(null);
        setLookupWarning('No vehicle data found — you can still submit.');
      }
    } catch {
      setLookup(null);
      setLookupWarning('No vehicle data found — you can still submit.');
    } finally {
      setLookupLoading(false);
    }
  }, [vehicleNumber]);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const vn = vehicleNumber.trim();
    if (!vn) { setError('Vehicle number required'); return; }
    setSubmitting(true); setError('');

    const parseNum = (v: number | null | undefined): number | null => {
      if (v === null || v === undefined) return null;
      const n = typeof v === 'number' ? v : Number(v);
      return Number.isFinite(n) ? n : null;
    };

    const payload = {
      vehicleNumber: vn,
      cce: cce.trim() || null,
      salesperson: normalizeSalesperson(lookup?.salesperson) || null,
      customer: lookup?.customer ?? null,
      customerCode: lookup?.customerCode ?? null,
      thirdPartyExcess: parseNum(lookup?.thirdPartyExcess ?? null),
      odExcess: parseNum(lookup?.odExcess ?? null),
      malaysiaExcess: parseNum(lookup?.malaysiaExcess ?? null),
      windscreenExcess: parseNum(lookup?.windscreenExcess ?? null),
    };

    try {
      const res = await fetch('/api/fleet/accidents', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      if (!res.ok) { const d = await res.json(); throw new Error(d.error || 'Failed'); }
      onCreated();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="border-b border-neutral-100 bg-neutral-50/50 p-4">
      <form onSubmit={handleSubmit} className="space-y-3">
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-semibold text-charcoal">Add Accident Case</h3>
          <Button type="button" variant="ghost" size="compact" onClick={onClose}>Cancel</Button>
        </div>

        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {/* 1. Vehicle Number — editable, required */}
          <div>
            <label htmlFor="accident-vehicle-number" className="label-th">Vehicle Number *</label>
            <div className="relative">
              <input
                id="accident-vehicle-number"
                value={vehicleNumber}
                onChange={(e) => setVehicleNumber(e.target.value.toUpperCase())}
                onBlur={triggerLookupNow}
                className={`mt-1 ${inputCls} ${lookupLoading ? 'pr-7' : ''}`}
                required
                autoComplete="off"
              />
              {lookupLoading && (
                <span className="pointer-events-none absolute right-2 top-1/2 -translate-y-1/2 mt-[2px]">
                  <Spinner size="sm" className="size-3" />
                </span>
              )}
            </div>
          </div>

          {/* 2. CCE — editable, auto-filled */}
          <div>
            <label htmlFor="accident-cce" className="label-th">CCE</label>
            <input
              id="accident-cce"
              value={cce}
              onChange={(e) => setCce(e.target.value)}
              className={`mt-1 ${inputCls}`}
              autoComplete="off"
            />
          </div>

          {/* 3. Salesperson — read-only */}
          <div>
            <label htmlFor="accident-salesperson" className="label-th">Salesperson</label>
            <input
              id="accident-salesperson"
              value={normalizeSalesperson(lookup?.salesperson)}
              readOnly
              className={`mt-1 ${readOnlyCls}`}
              tabIndex={-1}
            />
          </div>

          {/* 4. Customer — read-only */}
          <div>
            <label htmlFor="accident-customer" className="label-th">Customer</label>
            <input
              id="accident-customer"
              value={lookup?.customer ?? ''}
              readOnly
              className={`mt-1 ${readOnlyCls}`}
              tabIndex={-1}
            />
          </div>
        </div>

        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {/* 5. 3rd Party Excess — read-only currency */}
          <div>
            <label htmlFor="accident-third-party-excess" className="label-th">3rd Party Excess</label>
            <input
              id="accident-third-party-excess"
              value={formatCurrency(lookup?.thirdPartyExcess ?? null)}
              readOnly
              className={`mt-1 ${readOnlyCls}`}
              tabIndex={-1}
            />
          </div>

          {/* 6. OD Excess — read-only currency */}
          <div>
            <label htmlFor="accident-od-excess" className="label-th">OD Excess</label>
            <input
              id="accident-od-excess"
              value={formatCurrency(lookup?.odExcess ?? null)}
              readOnly
              className={`mt-1 ${readOnlyCls}`}
              tabIndex={-1}
            />
          </div>

          {/* 7. Malaysia Excess — read-only currency */}
          <div>
            <label htmlFor="accident-malaysia-excess" className="label-th">Malaysia Excess</label>
            <input
              id="accident-malaysia-excess"
              value={formatCurrency(lookup?.malaysiaExcess ?? null)}
              readOnly
              className={`mt-1 ${readOnlyCls}`}
              tabIndex={-1}
            />
          </div>

          {/* 8. Windscreen Excess — read-only currency */}
          <div>
            <label htmlFor="accident-windscreen-excess" className="label-th">Windscreen Excess</label>
            <input
              id="accident-windscreen-excess"
              value={formatCurrency(lookup?.windscreenExcess ?? null)}
              readOnly
              className={`mt-1 ${readOnlyCls}`}
              tabIndex={-1}
            />
          </div>
        </div>

        {lookupWarning && <p className="text-xs text-amber-700">{lookupWarning}</p>}
        {error && <p className="text-xs text-red-600">{error}</p>}

        <div className="flex justify-end gap-2">
          <Button type="button" variant="outline" size="compact" onClick={onClose}>Cancel</Button>
          <Button type="submit" size="compact" loading={submitting}>{submitting ? 'Creating...' : 'Add Accident'}</Button>
        </div>
      </form>
    </div>
  );
}
