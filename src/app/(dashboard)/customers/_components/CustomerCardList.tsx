'use client';

import { displaySalesperson } from '@/lib/salesperson';
import AgreementDetail from './AgreementDetail';
import { fmtDate } from './format';
import type { Customer, CustomerExpansion } from './types';

interface CustomerCardListProps extends CustomerExpansion {
  customers: Customer[];
}

/** Mobile (below `md`) card view of the customer directory. */
export default function CustomerCardList({ customers, expandedId, expandedCode, onToggle }: CustomerCardListProps) {
  return (
    <div className="md:hidden divide-y divide-neutral-100">
      {customers.map((c) => {
        const isExpanded = expandedId === c.id;
        return (
          <div key={c.id}>
            <button
              type="button"
              onClick={() => onToggle(c)}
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
  );
}
