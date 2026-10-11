'use client';

import { useQuery } from '@tanstack/react-query';
import { useState, Fragment } from 'react';
import EmptyState from '@/components/ui/EmptyState';
import Page from '@/components/ui/Page';
import PageHeader from '@/components/ui/PageHeader';
import Input from '@/components/ui/Input';
import Button from '@/components/ui/Button';
import ExportButton from '@/components/ui/ExportButton';
import Spinner from '@/components/ui/spinner';
import StatusBadge from '@/components/ui/StatusBadge';
import { PlateCell, rowToggleProps } from '@/components/ui/table';
import { fmtDate } from '@/lib/format/date';

interface AccidentRow {
  id: string;
  vehicleNumber: string;
  section: string | null;
  accidentNo: string | null;
  mxAccidentNo: string | null;
  dateOfAccident: string | null;
  reportingDate: string | null;
  workshop: string | null;
  cce: string | null;
  description: string | null;
  claimType: string | null;
  customer: string | null;
  currentCustomer: string | null;
  saleCode: string | null;
  excessAmount: string | null;
  customerOdExcess: string | null;
  customerTpExcess: string | null;
  tmExcess: string | null;
  malaysiaExcess: string | null;
  windscreenExcess: string | null;
  tpInsurance: string | null;
  surveyorGivenDay: string | null;
  towingClaimTp: string | null;
  undertakingLetter: string | null;
  estReady: string | null;
  estNoDays: string | null;
  dateInWs: string | null;
  daysInWs: string | null;
  dateReturn: string | null;
  repairRemarks: string | null;
  actionFollowUp: string | null;
  remarks: string | null;
  reasonLongRepair: string | null;
}

interface RepairCompletedResponse {
  success: boolean;
  data: AccidentRow[];
  meta: { total: number; page: number; limit: number; totalPages: number };
}

/** Shared date format, plus Excel serial dates from the imported sheet (e.g. 44670.77 = 20 Apr 2022). */
function fmtCaseDate(v: unknown): string {
  if (v == null || v === '') return '—';
  // Excel epoch 1899-12-30.
  const asNum = typeof v === 'number' ? v : Number(v);
  if (Number.isFinite(asNum) && asNum > 20000 && asNum < 80000) {
    return fmtDate(new Date(Math.round((asNum - 25569) * 86400 * 1000)), '—');
  }
  return fmtDate(String(v), '—');
}

function Field({ label, value, mono = false }: { label: string; value: unknown; mono?: boolean }) {
  const str = value == null ? '' : String(value).trim();
  return (
    <div>
      <span className="text-xs text-neutral-500">{label}</span>
      <p className={`text-charcoal mt-0.5 text-xs ${mono ? 'tabular-nums' : ''} whitespace-pre-wrap break-words`}>
        {str !== '' ? str : '—'}
      </p>
    </div>
  );
}

function GroupCard({ title, children, span }: { title: string; children: React.ReactNode; span?: string }) {
  return (
    <div className={`rounded-lg border border-neutral-200 overflow-hidden ${span ?? ''}`}>
      <div className="bg-neutral-50 px-4 py-2 border-b border-neutral-200">
        <h4 className="text-xs font-semibold text-charcoal">{title}</h4>
      </div>
      <div className="px-4 py-3 grid grid-cols-2 gap-3">{children}</div>
    </div>
  );
}

export default function RepairCompletedPage() {
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const limit = 100;

  const { data, isLoading, isError } = useQuery<RepairCompletedResponse>({
    queryKey: ['repair-completed', search, page],
    queryFn: async () => {
      const params = new URLSearchParams({ page: String(page), limit: String(limit) });
      if (search) params.set('q', search);
      const res = await fetch(`/api/repair-completed?${params}`);
      if (!res.ok) throw new Error('Failed');
      return res.json();
    },
  });

  const rows = data?.data ?? [];
  const meta = data?.meta ?? { total: 0, page: 1, limit: 100, totalPages: 0 };

  return (
    <Page>
      <PageHeader
        title="Repair Completed"
        description={`${meta.total.toLocaleString()} cases`}
        actions={<ExportButton items={[{ type: 'repair-completed', label: 'Repair Completed' }]} />}
      />

      <div className="card overflow-hidden">
        <div className="flex items-center gap-2 border-b border-neutral-100 px-4 py-3">
          <div className="flex-1">
            <Input
              type="text"
              value={search}
              onChange={(e) => { setSearch(e.target.value); setPage(1); }}
              placeholder="Search vehicle, accident no, CCE, customer, workshop…"
            />
          </div>
          <span className="text-xs text-neutral-400 whitespace-nowrap">{meta.total.toLocaleString()} cases</span>
        </div>

        {isLoading ? (
          <div className="flex items-center justify-center py-16"><Spinner /></div>
        ) : isError ? (
          <EmptyState bare tone="error" title="Failed to load repair completed cases" />
        ) : rows.length === 0 ? (
          <EmptyState bare title="No repair completed cases" description="Try a different search." />
        ) : (
          <>
            {/* ── Mobile card view ── */}
            <div className="md:hidden divide-y divide-neutral-100">
              {rows.map((r) => {
                const isExpanded = expandedId === r.id;
                return (
                  <div key={r.id}>
                    <button
                      type="button"
                      onClick={() => setExpandedId(isExpanded ? null : r.id)}
                      aria-expanded={isExpanded}
                      className={`w-full text-left px-4 py-3 transition-colors focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-charcoal ${isExpanded ? 'bg-amber-50/40' : 'hover:bg-neutral-50/50'}`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0 flex-1">
                          <p><PlateCell plate={r.vehicleNumber} className="text-sm font-bold" /></p>
                          <p className="text-xs tabular-nums text-neutral-500 mt-0.5">{r.mxAccidentNo || '—'}</p>
                        </div>
                        <span className="shrink-0 text-xs text-neutral-500">{fmtCaseDate(r.dateOfAccident)}</span>
                      </div>
                      <div className="flex items-center gap-3 mt-2 text-xs text-neutral-500">
                        {r.cce && <span>CCE: {r.cce}</span>}
                        {r.workshop && <span className="truncate">{r.workshop}</span>}
                      </div>
                      {(r.currentCustomer || r.customer) && (
                        <p className="text-xs text-neutral-600 mt-1 truncate">{r.currentCustomer || r.customer}</p>
                      )}
                    </button>
                    {isExpanded && (
                      <div className="border-t border-neutral-200 bg-white p-4">
                        <ExpandedDetail row={r} />
                      </div>
                    )}
                  </div>
                );
              })}
            </div>

            {/* ── Desktop table view — gold list-page header band ── */}
            <div className="crm-list-table hidden md:block overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr>
                    <th className="px-4 py-3 text-left label-th">Vehicle number</th>
                    <th className="px-4 py-3 text-left label-th">Accident no</th>
                    <th className="px-4 py-3 text-left label-th">CCE</th>
                    <th className="px-4 py-3 text-left label-th">Customer</th>
                    <th className="px-4 py-3 text-left label-th">Date of accident</th>
                    <th className="px-4 py-3 text-left label-th">Workshop</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-neutral-100">
                  {rows.map((r) => {
                    const isExpanded = expandedId === r.id;

                    return (
                      <Fragment key={r.id}>
                        <tr
                          className={`cursor-pointer transition-colors focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-charcoal ${isExpanded ? 'bg-amber-50/40' : 'hover:bg-amber-50/30'}`}
                          {...rowToggleProps(isExpanded, () => setExpandedId(isExpanded ? null : r.id))}
                        >
                          <td className="px-4 py-2.5">
                            <span className="flex items-center gap-1.5">
                              <svg aria-hidden className={`h-3 w-3 text-neutral-400 transition-transform shrink-0 ${isExpanded ? 'rotate-90' : ''}`} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}><path strokeLinecap="round" strokeLinejoin="round" d="M9 5l7 7-7 7" /></svg>
                              <PlateCell plate={r.vehicleNumber} className="font-bold" />
                            </span>
                          </td>
                          <td className="px-4 py-2.5 text-xs tabular-nums whitespace-nowrap text-neutral-600">{r.mxAccidentNo || '—'}</td>
                          <td className="px-4 py-2.5 text-neutral-700 font-medium">{r.cce || '—'}</td>
                          <td className="px-4 py-2.5 text-neutral-600 max-w-[260px] truncate" title={r.currentCustomer || r.customer || ''}>{r.currentCustomer || r.customer || '—'}</td>
                          <td className="px-4 py-2.5 text-neutral-500 text-xs whitespace-nowrap tabular-nums">{fmtCaseDate(r.dateOfAccident)}</td>
                          <td className="px-4 py-2.5 text-neutral-600 max-w-[200px] truncate" title={r.workshop || ''}>{r.workshop || '—'}</td>
                        </tr>

                        {isExpanded && (
                          <tr>
                            <td colSpan={6} className="p-0">
                              <div className="border-t border-b-2 border-neutral-200 bg-white px-6 py-5">
                                <ExpandedDetail row={r} />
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

            {meta.totalPages > 1 && (
              <div className="flex items-center justify-between border-t border-neutral-100 px-4 py-2">
                <p className="text-xs text-neutral-500">{((page - 1) * limit) + 1}–{Math.min(page * limit, meta.total)} of {meta.total.toLocaleString()}</p>
                <div className="flex items-center gap-2">
                  <Button variant="outline" size="compact" onClick={() => setPage((p) => Math.max(1, p - 1))} disabled={page === 1}>Prev</Button>
                  <span className="text-xs text-neutral-500">{page}/{meta.totalPages}</span>
                  <Button variant="outline" size="compact" onClick={() => setPage((p) => Math.min(meta.totalPages, p + 1))} disabled={page >= meta.totalPages}>Next</Button>
                </div>
              </div>
            )}
          </>
        )}
      </div>
    </Page>
  );
}

function ExpandedDetail({ row }: { row: AccidentRow }) {
  return (
    <>
      {/* Identity strip */}
      <div className="flex items-center gap-3 mb-5 pb-4 border-b border-neutral-100 flex-wrap">
        <PlateCell plate={row.vehicleNumber} className="text-sm font-bold" />
        {row.mxAccidentNo && <span className="text-xs text-neutral-500 tabular-nums">MX #{row.mxAccidentNo}</span>}
        <span className="text-xs text-neutral-400">|</span>
        <span className="text-xs text-neutral-500">{row.currentCustomer || row.customer || '—'}</span>
        {row.section && <StatusBadge tone="success" size="sm" className="ml-auto">{row.section}</StatusBadge>}
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <div className="space-y-4">
          <GroupCard title="Accident Info">
            <Field label="Section" value={row.section} />
            <Field label="Accident No" value={row.accidentNo} />
            <Field label="Date of Accident" value={fmtCaseDate(row.dateOfAccident)} />
            <Field label="Reporting Date" value={fmtCaseDate(row.reportingDate)} />
            <Field label="Workshop" value={row.workshop} />
            <Field label="CCE" value={row.cce} />
            <Field label="Claim Type" value={row.claimType} />
            <div className="col-span-2">
              <Field label="Description" value={row.description} />
            </div>
          </GroupCard>

          <GroupCard title="Customer">
            <Field label="Customer" value={row.customer} />
            <Field label="Current Customer" value={row.currentCustomer} />
            <Field label="Sale Code" value={row.saleCode} mono />
          </GroupCard>

          <GroupCard title="Workshop & Dates">
            <Field label="Est Ready" value={fmtCaseDate(row.estReady)} />
            <Field label="Est No. Days" value={row.estNoDays} />
            <Field label="Date in WS" value={fmtCaseDate(row.dateInWs)} />
            <Field label="Days in WS" value={row.daysInWs} />
            <Field label="Date Return" value={fmtCaseDate(row.dateReturn)} />
          </GroupCard>
        </div>

        <div className="space-y-4">
          <GroupCard title="Financial & Excess">
            <Field label="Excess Billed" value={row.excessAmount} />
            <Field label="Customer OD Excess" value={row.customerOdExcess} />
            <Field label="Customer TP Excess" value={row.customerTpExcess} />
            <Field label="TM Excess" value={row.tmExcess} />
            <Field label="Malaysia Excess" value={row.malaysiaExcess} />
            <Field label="Windscreen Excess" value={row.windscreenExcess} />
          </GroupCard>

          <GroupCard title="TP Claim">
            <Field label="TP Insurance" value={row.tpInsurance} />
            <Field label="Surveyor Given Day" value={row.surveyorGivenDay} />
            <div className="col-span-2">
              <Field label="Towing Claim TP" value={row.towingClaimTp} />
            </div>
            <div className="col-span-2">
              <Field label="Undertaking Letter" value={row.undertakingLetter} />
            </div>
          </GroupCard>

          <GroupCard title="Repair Notes">
            <div className="col-span-2">
              <Field label="Repair Remarks" value={row.repairRemarks} />
            </div>
            <div className="col-span-2">
              <Field label="Action / Follow Up" value={row.actionFollowUp} />
            </div>
            <div className="col-span-2">
              <Field label="Remarks" value={row.remarks} />
            </div>
            <div className="col-span-2">
              <Field label="Reason Long Repair" value={row.reasonLongRepair} />
            </div>
          </GroupCard>
        </div>
      </div>
    </>
  );
}
