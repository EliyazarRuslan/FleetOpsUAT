'use client';

import { Fragment } from 'react';
import { displaySalesperson } from '@/lib/salesperson';
import AgreementDetail from './AgreementDetail';
import CustomersTableHead from './CustomersTableHead';
import { fmtDate } from './format';
import type { Customer, CustomerExpansion } from './types';

interface CustomersTableProps extends CustomerExpansion {
  customers: Customer[];
}

/**
 * Desktop table view — gold list-page header band.
 * rt-scroll: paints edge shadow when content overflows.
 * rt-sticky-first: pins the Customer Name column at the left.
 */
export default function CustomersTable({ customers, expandedId, expandedCode, onToggle }: CustomersTableProps) {
  return (
    <div className="crm-list-table hidden md:block rt-scroll rt-sticky-first">
      <table className="w-full text-sm">
        <CustomersTableHead />
        <tbody className="divide-y divide-neutral-100">
          {customers.map((c) => {
            const isExpanded = expandedId === c.id;

            return (
              <Fragment key={c.id}>
                <tr
                  className={`cursor-pointer transition-colors ${isExpanded ? 'bg-[var(--status-warning-bg)]/40' : 'hover:bg-[var(--status-warning-bg)]/30'}`}
                  tabIndex={0}
                  onClick={() => onToggle(c)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      onToggle(c);
                    }
                  }}
                >
                  <td className="px-4 py-2.5">
                    <span className="flex items-center gap-1.5">
                      <svg className={`h-3 w-3 text-neutral-400 transition-transform shrink-0 ${isExpanded ? 'rotate-90' : ''}`} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}><path strokeLinecap="round" strokeLinejoin="round" d="M9 5l7 7-7 7" /></svg>
                      <span className="font-semibold text-ink">{c.name || '—'}</span>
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
                      <div className="border-t border-b-2 border-neutral-200 bg-surface-raised px-6 py-5">
                        <div className="grid gap-4 lg:grid-cols-3">
                          {/* Customer Info — 1 col */}
                          <div className="rounded-lg border border-neutral-200 overflow-hidden">
                            <div className="bg-neutral-50 px-4 py-2 border-b border-neutral-200">
                              <h4 className="text-xs font-semibold text-ink">Customer Information</h4>
                            </div>
                            <div className="px-4 py-3 space-y-2 text-xs">
                              <div><span className="text-xs text-neutral-500">Code</span><p className="font-mono text-ink mt-0.5">{c.code}</p></div>
                              <div><span className="text-xs text-neutral-500">Name</span><p className="text-ink mt-0.5 font-semibold">{c.name || '—'}</p></div>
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
                              <h4 className="text-xs font-semibold text-ink">Active Agreements ({c.agreementCount})</h4>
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
  );
}
