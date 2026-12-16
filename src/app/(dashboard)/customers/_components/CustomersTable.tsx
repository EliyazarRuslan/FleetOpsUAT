'use client';

import { Fragment } from 'react';
import { RowExpandButton, TD, TruncCell, rowClickProps } from '@/components/ui/table';
import { displayPerson } from '@/lib/format/person';
import { cn } from '@/lib/utils';
import CustomerExpandedRow from './CustomerExpandedRow';
import CustomersTableHead, { CODE_COL } from './CustomersTableHead';
import RegNosCell from './RegNosCell';
import ContractEnd from './ContractEnd';
import type { Customer, CustomerExpansion } from './types';

interface CustomersTableProps extends CustomerExpansion {
  customers: Customer[];
}

function CustomerRow({ customer: c, expanded, onToggle }: { customer: Customer; expanded: boolean; onToggle: () => void }) {
  return (
    <tr
      className={cn('cursor-pointer transition-colors', expanded ? 'bg-[var(--status-warning-bg)]/40' : 'hover:bg-[var(--status-warning-bg)]/30')}
      {...rowClickProps(onToggle)}
    >
      <td className={TD}>
        <RowExpandButton expanded={expanded} onToggle={onToggle} label={c.name}>
          <TruncCell interactive={false} text={c.name} className="max-w-[12rem] font-semibold text-ink xl:max-w-[14rem]" />
        </RowExpandButton>
        <span className="block whitespace-nowrap pl-[18px] text-xs tabular-nums text-neutral-500 xl:hidden">{c.code}</span>
      </td>
      <td className={cn(TD, 'text-neutral-700')}><RegNosCell raw={c.assetRegistrationNos} /></td>
      <td className={cn(TD, CODE_COL, 'whitespace-nowrap tabular-nums text-neutral-500')}>{c.code}</td>
      <td className={cn(TD, 'text-right font-semibold tabular-nums text-ink')}>{c.agreementCount}</td>
      <td className={cn(TD, 'text-neutral-600')}><TruncCell text={displayPerson(c.salesman)} className="max-w-[8rem] xl:max-w-[12rem]" /></td>
      <td className={cn(TD, 'text-neutral-600')}><ContractEnd date={c.latestEnd} /></td>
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
