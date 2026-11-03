'use client';

import { plural } from '@/lib/format/number';
import { cn } from '@/lib/utils';
import AgreementDetail from './AgreementDetail';
import CustomerInfo from './CustomerInfo';
import ContractEnd from './ContractEnd';
import RegNosCell from './RegNosCell';
import type { Customer, CustomerExpansion } from './types';

interface CustomerCardListProps extends CustomerExpansion {
  customers: Customer[];
}

function CustomerCardSummary({ customer: c }: { customer: Customer }) {
  return (
    <>
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-semibold text-ink" title={c.name || undefined}>{c.name || '—'}</p>
          <p className="mt-0.5 text-xs tabular-nums text-neutral-500">{c.code}</p>
        </div>
        <span className="shrink-0 text-xs text-neutral-500">
          <span className="font-semibold tabular-nums text-ink">{c.agreementCount}</span> {plural(c.agreementCount, 'agreement')}
        </span>
      </div>
      <div className="mt-2 flex flex-wrap items-center gap-3 text-xs text-neutral-500">
        {c.latestEnd && <span>Ends <ContractEnd date={c.latestEnd} /></span>}
        {c.phone && <span className="tabular-nums">{c.phone}</span>}
        {c.email && <span className="truncate">{c.email}</span>}
      </div>
      {c.assetRegistrationNos && (
        <p className="mt-1.5 flex items-center gap-1.5 text-xs text-neutral-600">
          <span className="text-neutral-400">Reg no</span> <RegNosCell raw={c.assetRegistrationNos} />
        </p>
      )}
    </>
  );
}

/** Mobile (below `md`) card view of the customer directory. */
export default function CustomerCardList({ customers, expandedId, expandedCode, onToggle }: CustomerCardListProps) {
  return (
    <div className="divide-y divide-neutral-100 md:hidden">
      {customers.map((c) => {
        const isExpanded = expandedId === c.id;
        return (
          <div key={c.id}>
            <button
              type="button"
              onClick={() => onToggle(c)}
              aria-expanded={isExpanded}
              className={cn(
                'w-full px-4 py-3 text-left transition-colors focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[var(--color-primary)]',
                isExpanded ? 'bg-[var(--status-warning-bg)]/40' : 'hover:bg-neutral-50/50',
              )}
            >
              <CustomerCardSummary customer={c} />
            </button>
            {isExpanded && (
              <div className="space-y-3 border-t border-neutral-200 bg-surface-raised p-4">
                <CustomerInfo customer={c} className="grid grid-cols-2 gap-3 text-xs" />
                {expandedCode && (
                  <div className="border-t border-neutral-100 pt-2">
                    <p className="mb-2 text-xs font-semibold text-ink">Agreements</p>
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
