'use client';

import { Fragment } from 'react';
import { TD, TruncCell, rowToggleProps } from '@/components/ui/table';
import { displayPerson } from '@/lib/format/person';
import { cn } from '@/lib/utils';
import CustomerExpandedRow from './CustomerExpandedRow';
import CustomersTableHead, { CODE_COL } from './CustomersTableHead';
import RegNosCell from './RegNosCell';
import { dateOrDash } from './format';
import type { Customer, CustomerExpansion } from './types';

interface CustomersTableProps extends CustomerExpansion {
  customers: Customer[];
}

const ROW_FOCUS = 'focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[var(--color-primary)]';

function Chevron({ open }: { open: boolean }) {
  return (
    <svg className={cn('size-3 shrink-0 text-neutral-400 transition-transform', open && 'rotate-90')} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} aria-hidden>
      <path strokeLinecap="round" strokeLinejoin="round" d="M9 5l7 7-7 7" />
    </svg>
  );
}

function CustomerRow({ customer: c, expanded, onToggle }: { customer: Customer; expanded: boolean; onToggle: () => void }) {
  return (
    <tr
      className={cn('cursor-pointer transition-colors', ROW_FOCUS, expanded ? 'bg-amber-50/40' : 'hover:bg-amber-50/30')}
      {...rowToggleProps(expanded, onToggle)}
    >
      <td className={TD}>
        <span className="flex items-center gap-1.5">
          <Chevron open={expanded} />
          <TruncCell text={c.name} className="max-w-[12rem] font-semibold text-charcoal xl:max-w-[14rem]" />
        </span>
        <span className="block whitespace-nowrap pl-[18px] text-xs tabular-nums text-neutral-500 xl:hidden">{c.code}</span>
      </td>
      <td className={cn(TD, 'text-neutral-700')}><RegNosCell raw={c.assetRegistrationNos} /></td>
      <td className={cn(TD, CODE_COL, 'whitespace-nowrap tabular-nums text-neutral-500')}>{c.code}</td>
      <td className={cn(TD, 'text-right font-semibold tabular-nums text-charcoal')}>{c.agreementCount}</td>
      <td className={cn(TD, 'text-neutral-600')}><TruncCell text={displayPerson(c.salesman)} className="max-w-[10rem] xl:max-w-[12rem]" /></td>
      <td className={cn(TD, 'whitespace-nowrap tabular-nums text-neutral-600')}>{dateOrDash(c.latestEnd)}</td>
    </tr>
  );
}

/**
 * Desktop table view. Rows expand in place to show customer info and
 * agreements. rt-sticky-first pins the customer column when the table
 * scrolls horizontally on narrow screens (opaque cell background).
 */
export default function CustomersTable({ customers, expandedId, expandedCode, onToggle }: CustomersTableProps) {
  return (
    <div className="crm-list-table rt-scroll rt-sticky-first hidden md:block">
      <table className="w-full text-sm">
        <CustomersTableHead />
        <tbody className="divide-y divide-neutral-100">
          {customers.map((c) => {
            const expanded = expandedId === c.id;
            return (
              <Fragment key={c.id}>
                <CustomerRow customer={c} expanded={expanded} onToggle={() => onToggle(c)} />
                {expanded && <CustomerExpandedRow customer={c} code={expandedCode} />}
              </Fragment>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
