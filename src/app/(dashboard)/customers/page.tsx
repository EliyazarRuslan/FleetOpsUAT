'use client';

import { useQuery } from '@tanstack/react-query';
import { useState, Fragment } from 'react';
import EmptyState from '@/components/ui/EmptyState';
import PageHeader from '@/components/ui/PageHeader';
import Input from '@/components/ui/Input';
import Button from '@/components/ui/Button';
import Spinner from '@/components/ui/spinner';
import ExportButton from '@/components/ui/ExportButton';
import { Skeleton } from '@/components/ui/Skeleton';
import { displaySalesperson, normalizeSalesperson } from '@/lib/salesperson';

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
  assetRegistrationNos: string | null;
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
  malaysiaExcess: number | null;
  windscreenExcess: number | null;
  airsideInsurance: string | null;
  collisionDamage: string | null;
  personalAccidentInsurance: string | null;
  gstRate: number | null;
  vehicleModel: string | null;
  vehicleType: string | null;
  vehicleClass: string | null;
  vehicleLocation: string | null;
  assetRegistrationNo: string | null;
}

function fmtDate(v: string | null) {
  if (!v) return '—';
  return new Date(v).toLocaleDateString('en-SG', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Singapore' });
}

function fmtMoney(v: number | null) {
  if (v === null || v === undefined) return '—';
  return `$${Number(v).toLocaleString('en-SG', { minimumFractionDigits: 2 })}`;
}

/**
 * Table-shaped skeleton for the customers directory.
 * Wrapped with `aria-hidden`/`role="presentation"` on every fake row/cell so
 * assistive tech does not announce "row 1 of 8, column 1, blank" while data
 * is still in flight.
 */
function CustomersSkeleton() {
  return (
    <output className="block" aria-busy="true" aria-label="Loading customers">
      {/* Mobile cards */}
      <div className="md:hidden divide-y divide-neutral-100" aria-hidden role="presentation">
        {Array.from({ length: 6 }).map((_, i) => (
          <div key={i} className="px-4 py-3 space-y-2">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0 flex-1 space-y-1.5">
                <Skeleton className="h-4 w-40 rounded" />
                <Skeleton className="h-3 w-24 rounded" />
              </div>
              <Skeleton className="h-5 w-8 rounded-md" />
            </div>
            <Skeleton className="h-3 w-32 rounded" />
          </div>
        ))}
      </div>
      {/* Desktop table */}
      <div className="crm-list-table hidden md:block">
        <table className="w-full text-sm" aria-hidden role="presentation">
          <thead>
            <tr>
              <th className="px-4 py-3 text-left label-th">Customer Name</th>
              <th className="px-4 py-3 text-left label-th">Reg No</th>
              <th className="px-4 py-3 text-left label-th">Code</th>
              <th className="px-4 py-3 text-left label-th">Agreements</th>
              <th className="px-4 py-3 text-left label-th">Salesperson</th>
              <th className="px-4 py-3 text-left label-th">Contract End</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-neutral-100">
            {Array.from({ length: 8 }).map((_, i) => (
              <tr key={i}>
                <td className="px-4 py-2.5"><Skeleton className="h-4 w-44 rounded" /></td>
                <td className="px-4 py-2.5"><Skeleton className="h-4 w-28 rounded" /></td>
                <td className="px-4 py-2.5"><Skeleton className="h-4 w-20 rounded" /></td>
                <td className="px-4 py-2.5"><Skeleton className="h-5 w-8 rounded-md" /></td>
                <td className="px-4 py-2.5"><Skeleton className="h-4 w-24 rounded" /></td>
                <td className="px-4 py-2.5"><Skeleton className="h-4 w-20 rounded" /></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </output>
  );
}

function AgreementDetail({ code }: { code: string }) {
  const { data, isLoading, isError, refetch } = useQuery<{ success: boolean; data: Agreement[] }>({
    queryKey: ['customer-agreements', code],
    queryFn: async () => {
      const res = await fetch(`/api/customers/${code}/agreements`);
      if (!res.ok) throw new Error('Failed');
      return res.json();
    },
  });

  const agreements = data?.data ?? [];

  if (isError) {
    return (
      <EmptyState
        tone="error"
        title="Couldn't load agreements"
        description="The agreements service returned an error. Try again in a moment."
        action={<Button variant="secondary" onClick={() => refetch()}>Retry</Button>}
      />
    );
  }

  if (isLoading && !data) return <div className="flex justify-center py-4"><Spinner size="sm" /></div>;

  if (agreements.length === 0) return <p className="text-xs text-neutral-400 italic py-2">No agreement details available</p>;

  return (
    <div className="space-y-3 max-h-96 overflow-y-auto">
      {agreements.map((a, i) => (
        <div key={`${a.agreement}-${a.assetNum ?? i}`} className="rounded-lg border border-neutral-200 overflow-hidden">
          <div className="bg-neutral-50 px-4 py-2 border-b border-neutral-200 flex items-center justify-between">
            <h5 className="text-xs font-semibold font-mono text-charcoal">{a.agreement}</h5>
            <div className="flex items-center gap-3 text-xs text-neutral-500">
              <span>{fmtDate(a.startDate)} to {fmtDate(a.endDate)}</span>
              {a.billCycle && <span className="rounded bg-[var(--status-info-bg)] px-1.5 py-0.5 text-xs font-semibold text-[var(--status-info-fg)]">{a.billCycle}</span>}
            </div>
          </div>
          <div className="px-4 py-3 space-y-3">
            {/* Vehicle Information */}
            {(a.assetNum || a.assetRegistrationNo || a.vehicleModel || a.vehicleType || a.vehicleClass || a.vehicleLocation) && (
              <div className="rounded-md border border-neutral-200 bg-neutral-50/50 px-3 py-2">
                <p className="label-section text-neutral-500 mb-1.5">Vehicle Information</p>
                <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-x-6 gap-y-2 text-xs">
                  <div><span className="text-xs text-neutral-500">Vehicle No</span><p className="text-charcoal mt-0.5 font-mono font-semibold">{a.assetNum || '—'}</p></div>
                  <div><span className="text-xs text-neutral-500">Reg No</span><p className="text-charcoal mt-0.5 font-mono font-semibold">{a.assetRegistrationNo || '—'}</p></div>
                  <div><span className="text-xs text-neutral-500">Model</span><p className="text-charcoal mt-0.5">{a.vehicleModel || '—'}</p></div>
                  <div><span className="text-xs text-neutral-500">Type</span><p className="text-charcoal mt-0.5">{a.vehicleType || '—'}</p></div>
                  <div><span className="text-xs text-neutral-500">Class</span><p className="text-charcoal mt-0.5">{a.vehicleClass || '—'}</p></div>
                  <div><span className="text-xs text-neutral-500">Location</span><p className="text-charcoal mt-0.5">{a.vehicleLocation || '—'}</p></div>
                </div>
              </div>
            )}
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-x-6 gap-y-2 text-xs">
              {/* Billing */}
              <div><span className="text-xs text-neutral-500">Period of Hire</span><p className="text-charcoal mt-0.5">{a.periodOfHire ? `${a.periodOfHire} months` : '—'}</p></div>
              <div><span className="text-xs text-neutral-500">Unit Rate</span><p className="text-charcoal mt-0.5 font-semibold">{fmtMoney(a.unitRate)}</p></div>
              <div><span className="text-xs text-neutral-500">Rental Amount</span><p className="text-charcoal mt-0.5 font-semibold">{fmtMoney(a.rentalAmount)}</p></div>
              <div><span className="text-xs text-neutral-500">Deposit</span><p className="text-charcoal mt-0.5">{fmtMoney(a.depositAmount)}</p></div>
              <div><span className="text-xs text-neutral-500">Advance Bill Count</span><p className="text-charcoal mt-0.5">{a.advanceBillCount ?? '—'}</p></div>
              <div><span className="text-xs text-neutral-500">Last Bill Date</span><p className="text-charcoal mt-0.5">{fmtDate(a.lastBillDate)}</p></div>
              <div><span className="text-xs text-neutral-500">Transport Charges</span><p className="text-charcoal mt-0.5">{a.transportCharges || '—'}</p></div>
              <div><span className="text-xs text-neutral-500">Liquidated Damage</span><p className="text-charcoal mt-0.5">{fmtMoney(a.liquidatedDamage)}</p></div>
              {/* Details */}
              <div><span className="text-xs text-neutral-500">D/O No</span><p className="text-charcoal mt-0.5">{a.deliveryOrderNo || '—'}</p></div>
              <div><span className="text-xs text-neutral-500">Customer P/O No</span><p className="text-charcoal mt-0.5">{a.customerPoNo || '—'}</p></div>
              <div><span className="text-xs text-neutral-500">Credit Note</span><p className="text-charcoal mt-0.5">{a.creditNote || '—'}</p></div>
              <div><span className="text-xs text-neutral-500">GST Rate</span><p className="text-charcoal mt-0.5">{a.gstRate != null ? `${a.gstRate}%` : '—'}</p></div>
              {/* Insurance */}
              <div><span className="text-xs text-neutral-500">3rd Party Damage</span><p className="text-charcoal mt-0.5">{fmtMoney(a.thirdPartyDamage)}</p></div>
              <div><span className="text-xs text-neutral-500">3rd Party Excess</span><p className="text-charcoal mt-0.5">{fmtMoney(a.thirdPartyExcess)}</p></div>
              <div><span className="text-xs text-neutral-500">Own Damage Excess</span><p className="text-charcoal mt-0.5 font-semibold">{fmtMoney(a.ownDamageExcess)}</p></div>
              <div><span className="text-xs text-neutral-500">Malaysia Excess</span><p className="text-charcoal mt-0.5">{fmtMoney(a.malaysiaExcess)}</p></div>
              <div><span className="text-xs text-neutral-500">Windscreen Excess</span><p className="text-charcoal mt-0.5">{fmtMoney(a.windscreenExcess)}</p></div>
              <div><span className="text-xs text-neutral-500">Airside Insurance</span><p className="text-charcoal mt-0.5">{a.airsideInsurance || '—'}</p></div>
              <div><span className="text-xs text-neutral-500">Collision Damage</span><p className="text-charcoal mt-0.5">{a.collisionDamage || '—'}</p></div>
              <div><span className="text-xs text-neutral-500">Personal Accident</span><p className="text-charcoal mt-0.5">{a.personalAccidentInsurance || '—'}</p></div>
              {/* Meta */}
              {normalizeSalesperson(a.salesman) && <div><span className="text-xs text-neutral-500">Salesperson</span><p className="text-charcoal mt-0.5">{displaySalesperson(a.salesman)}</p></div>}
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

  const { data, isLoading, isError, refetch } = useQuery<{ success: boolean; data: Customer[]; meta: { total: number; page: number; limit: number; totalPages: number } }>({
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
  // While loading with no prior data, the count is indeterminate — show em-dash
  // rather than a hardcoded 0. Once data settles, render the real total
  // (which may legitimately be 0).
  const totalLabel = isLoading && !data ? '—' : meta.total.toLocaleString();

  return (
    <div className="space-y-3 animate-fade-in">
      <PageHeader
        eyebrow="Customers"
        title="Customer directory"
        description={`${totalLabel} customers`}
        actions={<ExportButton items={[{ type: 'customers', label: 'Customers' }]} />}
      />

      <div className="card overflow-hidden">
        <div className="flex flex-col gap-2 border-b border-neutral-100 px-4 py-3 sm:flex-row sm:items-center">
          <div className="flex-1 min-w-0">
            <Input
              type="text"
              value={search}
              onChange={(e) => { setSearch(e.target.value); setPage(1); }}
              placeholder="Search customer name or code..."
            />
          </div>
          <span className="text-xs text-neutral-400 whitespace-nowrap sm:ml-auto">{totalLabel} customers</span>
        </div>

        {isError ? (
          <div className="p-4">
            <EmptyState
              tone="error"
              title="Couldn't load customers"
              description="The customers service returned an error. Check your connection and try again."
              action={<Button variant="secondary" onClick={() => refetch()}>Retry</Button>}
            />
          </div>
        ) : isLoading && !data ? (
          <CustomersSkeleton />
        ) : customers.length === 0 ? (
          <div className="p-4">
            <EmptyState
              title="No customers match your filters"
              description={search ? 'Try clearing the search or using a shorter query.' : 'No customers are registered yet.'}
            />
          </div>
        ) : (
          <>
          {/* ── Mobile card view ── */}
          <div className="md:hidden divide-y divide-neutral-100">
            {customers.map((c) => {
              const isExpanded = expandedId === c.id;
              return (
                <div key={c.id}>
                  <button
                    type="button"
                    onClick={() => { setExpandedId(isExpanded ? null : c.id); setExpandedCode(isExpanded ? null : c.code); }}
                    className={`w-full text-left px-4 py-3 transition-colors ${isExpanded ? 'bg-amber-50/40' : 'hover:bg-neutral-50/50'}`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0 flex-1">
                        <p className="font-bold text-charcoal text-sm">{c.name || '—'}</p>
                        <p className="text-xs font-mono text-neutral-500 mt-0.5">{c.code}</p>
                      </div>
                      <span className="shrink-0 inline-block rounded-md bg-[var(--status-info-bg)] px-2 py-0.5 text-xs font-semibold text-[var(--status-info-fg)]">{c.agreementCount}</span>
                    </div>
                    <div className="flex items-center gap-3 mt-2 text-xs text-neutral-500">
                      {c.phone && <span>{c.phone}</span>}
                      {c.email && <span className="truncate">{c.email}</span>}
                    </div>
                    {c.assetRegistrationNos && (
                      <p className="mt-1.5 text-xs font-mono text-neutral-500 truncate" title={c.assetRegistrationNos}>
                        <span className="text-neutral-400 font-sans">Reg:</span> {c.assetRegistrationNos}
                      </p>
                    )}
                  </button>
                  {isExpanded && (
                    <div className="border-t border-neutral-200 bg-white p-4 space-y-3">
                      <div className="grid grid-cols-2 gap-3 text-xs">
                        <div><span className="text-neutral-500">Salesperson</span><p className="text-charcoal mt-0.5">{displaySalesperson(c.salesman)}</p></div>
                        <div><span className="text-neutral-500">Agreements</span><p className="text-charcoal mt-0.5 font-semibold">{c.agreementCount}</p></div>
                        <div><span className="text-neutral-500">First Contract</span><p className="text-charcoal mt-0.5">{fmtDate(c.earliestStart)}</p></div>
                        <div><span className="text-neutral-500">Latest End</span><p className="text-charcoal mt-0.5">{fmtDate(c.latestEnd)}</p></div>
                      </div>
                      {c.address && (
                        <div className="text-xs"><span className="text-neutral-500">Address</span><p className="text-neutral-700 mt-0.5">{c.address}</p></div>
                      )}
                      {expandedCode && (
                        <div className="pt-2 border-t border-neutral-100">
                          <p className="text-xs font-bold text-charcoal mb-2">Agreements</p>
                          <AgreementDetail code={expandedCode} />
                        </div>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          {/* ── Desktop table view — gold list-page header band.
               rt-scroll: paints edge shadow when content overflows.
               rt-sticky-first: pins the Customer Name column at the left. ── */}
          <div className="crm-list-table hidden md:block rt-scroll rt-sticky-first">
            <table className="w-full text-sm">
              <thead>
                <tr>
                  <th className="px-4 py-3 text-left label-th">Customer Name</th>
                  <th className="px-4 py-3 text-left label-th">Reg No</th>
                  <th className="px-4 py-3 text-left label-th">Code</th>
                  <th className="px-4 py-3 text-left label-th">Agreements</th>
                  <th className="px-4 py-3 text-left label-th">Salesperson</th>
                  <th className="px-4 py-3 text-left label-th">Contract End</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-neutral-100">
                {customers.map((c) => {
                  const isExpanded = expandedId === c.id;

                  return (
                    <Fragment key={c.id}>
                      <tr
                        className={`cursor-pointer transition-colors ${isExpanded ? 'bg-amber-50/40' : 'hover:bg-amber-50/30'}`}
                        tabIndex={0}
                        onClick={() => { setExpandedId(isExpanded ? null : c.id); setExpandedCode(isExpanded ? null : c.code); }}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            setExpandedId(isExpanded ? null : c.id);
                            setExpandedCode(isExpanded ? null : c.code);
                          }
                        }}
                      >
                        <td className="px-4 py-2.5">
                          <span className="flex items-center gap-1.5">
                            <svg className={`h-3 w-3 text-neutral-400 transition-transform shrink-0 ${isExpanded ? 'rotate-90' : ''}`} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}><path strokeLinecap="round" strokeLinejoin="round" d="M9 5l7 7-7 7" /></svg>
                            <span className="font-semibold text-charcoal">{c.name || '—'}</span>
                          </span>
                        </td>
                        <td className="px-4 py-2.5 font-mono text-xs text-neutral-600 max-w-[140px] truncate" title={c.assetRegistrationNos || ''}>{c.assetRegistrationNos || '—'}</td>
                        <td className="px-4 py-2.5 font-mono text-xs text-neutral-500">{c.code}</td>
                        <td className="px-4 py-2.5">
                          <span className="inline-block rounded-md bg-[var(--status-info-bg)] px-2 py-0.5 text-xs font-semibold text-[var(--status-info-fg)]">{c.agreementCount}</span>
                        </td>
                        <td className="px-4 py-2.5 text-neutral-600">{displaySalesperson(c.salesman)}</td>
                        <td className="px-4 py-2.5 text-neutral-500 text-xs">{fmtDate(c.latestEnd)}</td>
                      </tr>

                      {isExpanded && (
                        <tr>
                          <td colSpan={6} className="p-0">
                            <div className="border-t border-b-2 border-neutral-200 bg-white px-6 py-5">
                              <div className="grid gap-4 lg:grid-cols-3">
                                {/* Customer Info — 1 col */}
                                <div className="rounded-lg border border-neutral-200 overflow-hidden">
                                  <div className="bg-neutral-50 px-4 py-2 border-b border-neutral-200">
                                    <h4 className="text-xs font-semibold text-charcoal">Customer Information</h4>
                                  </div>
                                  <div className="px-4 py-3 space-y-2 text-xs">
                                    <div><span className="text-xs text-neutral-500">Code</span><p className="font-mono text-charcoal mt-0.5">{c.code}</p></div>
                                    <div><span className="text-xs text-neutral-500">Name</span><p className="text-charcoal mt-0.5 font-semibold">{c.name || '—'}</p></div>
                                    <div><span className="text-xs text-neutral-500">Address</span><p className="text-neutral-700 mt-0.5">{c.address || '—'}</p></div>
                                    <div><span className="text-xs text-neutral-500">Phone</span><p className="text-neutral-700 mt-0.5">{c.phone || '—'}</p></div>
                                    <div><span className="text-xs text-neutral-500">Email</span><p className="text-neutral-700 mt-0.5">{c.email || '—'}</p></div>
                                    <div><span className="text-xs text-neutral-500">Salesperson</span><p className="text-neutral-700 mt-0.5">{displaySalesperson(c.salesman)}</p></div>
                                    <div><span className="text-xs text-neutral-500">First Contract</span><p className="text-neutral-700 mt-0.5">{fmtDate(c.earliestStart)}</p></div>
                                    <div><span className="text-xs text-neutral-500">Latest End</span><p className="text-neutral-700 mt-0.5">{fmtDate(c.latestEnd)}</p></div>
                                  </div>
                                </div>

                                {/* Agreements — 2 cols */}
                                <div className="lg:col-span-2 rounded-lg border border-neutral-200 overflow-hidden">
                                  <div className="bg-neutral-50 px-4 py-2 border-b border-neutral-200">
                                    <h4 className="text-xs font-semibold text-charcoal">Active Agreements ({c.agreementCount})</h4>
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
                <Button variant="outline" size="compact" onClick={() => setPage((p) => Math.max(1, p - 1))} disabled={page === 1}>Prev</Button>
                <span className="text-xs text-neutral-500">{page}/{meta.totalPages}</span>
                <Button variant="outline" size="compact" onClick={() => setPage((p) => Math.min(meta.totalPages, p + 1))} disabled={page >= meta.totalPages}>Next</Button>
              </div>
            </div>
          )}
          </>
        )}
      </div>
    </div>
  );
}
