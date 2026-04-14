'use client';

import { useQuery } from '@tanstack/react-query';
import { useState, Fragment } from 'react';
import EmptyState from '@/components/ui/EmptyState';

interface Customer {
  id: string;
  code: string;
  name: string;
  address: string | null;
  phone: string | null;
  email: string | null;
  agreementCount: number;
  agreementList: string | null;
  earliestStart: string | null;
  latestEnd: string | null;
  salesman: string | null;
}

interface Agreement {
  agreement: string;
  startDate: string | null;
  endDate: string | null;
  salesman: string | null;
  assetNum: string | null;
  billCycle: string | null;
  periodOfHire: number | null;
  unitRate: number | null;
  rentalAmount: number | null;
  depositAmount: number | null;
  advanceBillCount: number | null;
  lastBillDate: string | null;
  transportCharges: string | null;
  liquidatedDamage: number | null;
  deliveryOrderNo: string | null;
  customerPoNo: string | null;
  creditNote: string | null;
  thirdPartyDamage: number | null;
  thirdPartyExcess: number | null;
  ownDamageExcess: number | null;
  airsideInsurance: string | null;
  collisionDamage: string | null;
  personalAccidentInsurance: string | null;
  gstRate: number | null;
}

function fmtDate(v: string | null) {
  if (!v) return '—';
  return new Date(v).toLocaleDateString('en-SG', { day: 'numeric', month: 'short', year: 'numeric' });
}

function fmtMoney(v: number | null) {
  if (v === null || v === undefined) return '—';
  return `$${Number(v).toLocaleString('en-SG', { minimumFractionDigits: 2 })}`;
}

function AgreementDetail({ code }: { code: string }) {
  const { data, isLoading } = useQuery<{ success: boolean; data: Agreement[] }>({
    queryKey: ['customer-agreements', code],
    queryFn: async () => {
      const res = await fetch(`/api/customers/${code}/agreements`);
      if (!res.ok) throw new Error('Failed');
      return res.json();
    },
  });

  if (isLoading) return <div className="flex justify-center py-4"><div className="h-4 w-4 animate-spin rounded-full border-2 border-charcoal border-t-transparent" /></div>;

  const agreements = data?.data ?? [];
  if (agreements.length === 0) return <p className="text-xs text-neutral-400 italic py-2">No agreement details available</p>;

  return (
    <div className="space-y-3 max-h-96 overflow-y-auto">
      {agreements.map((a) => (
        <div key={a.agreement} className="rounded-lg border border-neutral-200 overflow-hidden">
          <div className="bg-neutral-50 px-4 py-2 border-b border-neutral-200 flex items-center justify-between">
            <h5 className="text-xs font-bold font-mono text-charcoal">{a.agreement}</h5>
            <div className="flex items-center gap-3 text-[11px] text-neutral-500">
              <span>{fmtDate(a.startDate)} — {fmtDate(a.endDate)}</span>
              {a.billCycle && <span className="rounded bg-indigo-100 px-1.5 py-0.5 text-[10px] font-semibold text-indigo-700">{a.billCycle}</span>}
            </div>
          </div>
          <div className="px-4 py-3">
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-x-6 gap-y-2 text-xs">
              {/* Billing */}
              <div><span className="text-[11px] text-neutral-500">Period of Hire</span><p className="text-charcoal mt-0.5">{a.periodOfHire ? `${a.periodOfHire} months` : '—'}</p></div>
              <div><span className="text-[11px] text-neutral-500">Unit Rate</span><p className="text-charcoal mt-0.5 font-semibold">{fmtMoney(a.unitRate)}</p></div>
              <div><span className="text-[11px] text-neutral-500">Rental Amount</span><p className="text-charcoal mt-0.5 font-semibold">{fmtMoney(a.rentalAmount)}</p></div>
              <div><span className="text-[11px] text-neutral-500">Deposit</span><p className="text-charcoal mt-0.5">{fmtMoney(a.depositAmount)}</p></div>
              <div><span className="text-[11px] text-neutral-500">Advance Bill Count</span><p className="text-charcoal mt-0.5">{a.advanceBillCount ?? '—'}</p></div>
              <div><span className="text-[11px] text-neutral-500">Last Bill Date</span><p className="text-charcoal mt-0.5">{fmtDate(a.lastBillDate)}</p></div>
              <div><span className="text-[11px] text-neutral-500">Transport Charges</span><p className="text-charcoal mt-0.5">{a.transportCharges || '—'}</p></div>
              <div><span className="text-[11px] text-neutral-500">Liquidated Damage</span><p className="text-charcoal mt-0.5">{fmtMoney(a.liquidatedDamage)}</p></div>
              {/* Details */}
              <div><span className="text-[11px] text-neutral-500">D/O No</span><p className="text-charcoal mt-0.5">{a.deliveryOrderNo || '—'}</p></div>
              <div><span className="text-[11px] text-neutral-500">Customer P/O No</span><p className="text-charcoal mt-0.5">{a.customerPoNo || '—'}</p></div>
              <div><span className="text-[11px] text-neutral-500">Credit Note</span><p className="text-charcoal mt-0.5">{a.creditNote || '—'}</p></div>
              <div><span className="text-[11px] text-neutral-500">GST Rate</span><p className="text-charcoal mt-0.5">{a.gstRate != null ? `${a.gstRate}%` : '—'}</p></div>
              {/* Insurance */}
              <div><span className="text-[11px] text-neutral-500">3rd Party Damage</span><p className="text-charcoal mt-0.5">{fmtMoney(a.thirdPartyDamage)}</p></div>
              <div><span className="text-[11px] text-neutral-500">3rd Party Excess</span><p className="text-charcoal mt-0.5">{fmtMoney(a.thirdPartyExcess)}</p></div>
              <div><span className="text-[11px] text-neutral-500">Own Damage Excess</span><p className="text-charcoal mt-0.5 font-semibold">{fmtMoney(a.ownDamageExcess)}</p></div>
              <div><span className="text-[11px] text-neutral-500">Airside Insurance</span><p className="text-charcoal mt-0.5">{a.airsideInsurance || '—'}</p></div>
              <div><span className="text-[11px] text-neutral-500">Collision Damage</span><p className="text-charcoal mt-0.5">{a.collisionDamage || '—'}</p></div>
              <div><span className="text-[11px] text-neutral-500">Personal Accident</span><p className="text-charcoal mt-0.5">{a.personalAccidentInsurance || '—'}</p></div>
              {/* Meta */}
              {a.assetNum && <div><span className="text-[11px] text-neutral-500">Asset</span><p className="text-charcoal mt-0.5 font-mono">{a.assetNum}</p></div>}
              {a.salesman && <div><span className="text-[11px] text-neutral-500">Salesman</span><p className="text-charcoal mt-0.5">{a.salesman}</p></div>}
            </div>
          </div>
        </div>
      ))}
    </div>
  );
}

export default function CustomersPage() {
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [expandedCode, setExpandedCode] = useState<string | null>(null);
  const limit = 100;

  const { data, isLoading, isError } = useQuery<{ success: boolean; data: Customer[]; meta: { total: number; page: number; limit: number; totalPages: number } }>({
    queryKey: ['customers', search, page],
    queryFn: async () => {
      const params = new URLSearchParams({ page: String(page), limit: String(limit) });
      if (search) params.set('q', search);
      const res = await fetch(`/api/customers?${params}`);
      if (!res.ok) throw new Error('Failed');
      return res.json();
    },
  });

  const customers = data?.data ?? [];
  const meta = data?.meta ?? { total: 0, page: 1, limit: 100, totalPages: 0 };

  return (
    <div className="space-y-3 animate-fade-in">
      <div className="card overflow-hidden">
        <div className="flex items-center gap-2 border-b border-neutral-100 px-4 py-3">
          <input
            type="text"
            value={search}
            onChange={(e) => { setSearch(e.target.value); setPage(1); }}
            placeholder="Search customer name or code..."
            className="flex-1 h-9 rounded-lg border border-neutral-200 bg-white px-3 text-sm focus:border-charcoal focus:outline-none"
          />
          <span className="text-xs text-neutral-400 whitespace-nowrap">{meta.total.toLocaleString()} customers</span>
        </div>

        {isLoading ? (
          <div className="flex items-center justify-center py-16"><div className="h-5 w-5 animate-spin rounded-full border-2 border-charcoal border-t-transparent" /></div>
        ) : isError ? (
          <div className="p-4"><EmptyState tone="error" title="Failed to load customers" /></div>
        ) : customers.length === 0 ? (
          <div className="p-4"><EmptyState title="No customers found" description="Try a different search." /></div>
        ) : (
          <>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="bg-neutral-50/80">
                  <th className="px-4 py-3 text-left label-th">Customer Name</th>
                  <th className="px-4 py-3 text-left label-th">Code</th>
                  <th className="px-4 py-3 text-left label-th">Agreements</th>
                  <th className="px-4 py-3 text-left label-th">Salesman</th>
                  <th className="px-4 py-3 text-left label-th">Contract End</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-neutral-100">
                {customers.map((c) => {
                  const isExpanded = expandedId === c.id;

                  return (
                    <Fragment key={c.id}>
                      <tr
                        className={`cursor-pointer transition-colors ${isExpanded ? 'bg-amber-50/40' : 'hover:bg-neutral-50/50'}`}
                        onClick={() => { setExpandedId(isExpanded ? null : c.id); setExpandedCode(isExpanded ? null : c.code); }}
                      >
                        <td className="px-4 py-2.5">
                          <span className="flex items-center gap-1.5">
                            <svg className={`h-3 w-3 text-neutral-400 transition-transform shrink-0 ${isExpanded ? 'rotate-90' : ''}`} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}><path strokeLinecap="round" strokeLinejoin="round" d="M9 5l7 7-7 7" /></svg>
                            <span className="font-semibold text-charcoal">{c.name || '—'}</span>
                          </span>
                        </td>
                        <td className="px-4 py-2.5 font-mono text-xs text-neutral-500">{c.code}</td>
                        <td className="px-4 py-2.5">
                          <span className="inline-block rounded-md bg-indigo-100 px-2 py-0.5 text-xs font-semibold text-indigo-700">{c.agreementCount}</span>
                        </td>
                        <td className="px-4 py-2.5 text-neutral-600">{c.salesman || '—'}</td>
                        <td className="px-4 py-2.5 text-neutral-500 text-xs">{fmtDate(c.latestEnd)}</td>
                      </tr>

                      {isExpanded && (
                        <tr>
                          <td colSpan={5} className="p-0">
                            <div className="border-t border-b-2 border-neutral-200 bg-white px-6 py-5">
                              <div className="grid gap-4 lg:grid-cols-3">
                                {/* Customer Info — 1 col */}
                                <div className="rounded-lg border border-neutral-200 overflow-hidden">
                                  <div className="bg-neutral-50 px-4 py-2 border-b border-neutral-200">
                                    <h4 className="text-[11px] font-bold text-charcoal">Customer Information</h4>
                                  </div>
                                  <div className="px-4 py-3 space-y-2 text-xs">
                                    <div><span className="text-[11px] text-neutral-500">Code</span><p className="font-mono text-charcoal mt-0.5">{c.code}</p></div>
                                    <div><span className="text-[11px] text-neutral-500">Name</span><p className="text-charcoal mt-0.5 font-semibold">{c.name || '—'}</p></div>
                                    <div><span className="text-[11px] text-neutral-500">Address</span><p className="text-neutral-700 mt-0.5">{c.address || '—'}</p></div>
                                    <div><span className="text-[11px] text-neutral-500">Phone</span><p className="text-neutral-700 mt-0.5">{c.phone || '—'}</p></div>
                                    <div><span className="text-[11px] text-neutral-500">Email</span><p className="text-neutral-700 mt-0.5">{c.email || '—'}</p></div>
                                    <div><span className="text-[11px] text-neutral-500">Salesman</span><p className="text-neutral-700 mt-0.5">{c.salesman || '—'}</p></div>
                                    <div><span className="text-[11px] text-neutral-500">First Contract</span><p className="text-neutral-700 mt-0.5">{fmtDate(c.earliestStart)}</p></div>
                                    <div><span className="text-[11px] text-neutral-500">Latest End</span><p className="text-neutral-700 mt-0.5">{fmtDate(c.latestEnd)}</p></div>
                                  </div>
                                </div>

                                {/* Agreements — 2 cols */}
                                <div className="lg:col-span-2 rounded-lg border border-neutral-200 overflow-hidden">
                                  <div className="bg-neutral-50 px-4 py-2 border-b border-neutral-200">
                                    <h4 className="text-[11px] font-bold text-charcoal">Active Agreements ({c.agreementCount})</h4>
                                  </div>
                                  <div className="px-4 py-3">
                                    {expandedCode && <AgreementDetail code={expandedCode} />}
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
      </div>
    </div>
  );
}
