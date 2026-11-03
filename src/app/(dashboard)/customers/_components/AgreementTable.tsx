'use client';

import { Fragment, useState } from 'react';
import Pagination from '@/components/ui/Pagination';
import { RowExpandButton, TD, TH, rowClickProps, usePagedRows } from '@/components/ui/table';
import { cn } from '@/lib/utils';
import AgreementRowDetail from './AgreementRowDetail';
import ContractEnd from './ContractEnd';
import RegNosCell from './RegNosCell';
import { agreementPlates, type AgreementGroup } from './agreementGroups';
import { dateOrDash, fmtMoney } from './format';

/** Agreements per page inside an expanded customer. */
const AGREEMENT_PAGE_SIZE = 10;
// Secondary columns drop off on narrow screens; the detail row still has them.
const WIDE_COL = 'hidden sm:table-cell';

const COLUMNS = [
  { label: 'Agreement', className: '' },
  { label: 'Plates', className: '' },
  { label: 'Start', className: WIDE_COL },
  { label: 'End', className: '' },
  { label: 'Bill cycle', className: WIDE_COL },
  { label: 'Rental', className: cn(WIDE_COL, 'text-right') },
] as const;

function AgreementRow({ group, expanded, onToggle }: { group: AgreementGroup; expanded: boolean; onToggle: () => void }) {
  const a = group.terms;
  return (
    <tr className={cn('cursor-pointer transition-colors', expanded ? 'bg-[var(--status-warning-bg)]/40' : 'hover:bg-[var(--status-warning-bg)]/30')} {...rowClickProps(onToggle)}>
      <td className={TD}>
        <RowExpandButton expanded={expanded} onToggle={onToggle} label={`agreement ${group.agreement}`}>
          <span className="whitespace-nowrap font-semibold tabular-nums text-ink">{group.agreement}</span>
        </RowExpandButton>
      </td>
      <td className={cn(TD, 'text-neutral-700')}><RegNosCell raw={agreementPlates(group) || null} /></td>
      <td className={cn(TD, WIDE_COL, 'whitespace-nowrap tabular-nums text-neutral-600')}>{dateOrDash(a.startDate)}</td>
      <td className={cn(TD, 'text-neutral-600')}><ContractEnd date={a.endDate} /></td>
      <td className={cn(TD, WIDE_COL, 'whitespace-nowrap text-neutral-600')}>{a.billCycle || '—'}</td>
      <td className={cn(TD, WIDE_COL, 'whitespace-nowrap text-right tabular-nums text-ink')}>{fmtMoney(a.rentalAmount)}</td>
    </tr>
  );
}

/** One row per agreement, paged; a row expands to its vehicles and full terms. */
export default function AgreementTable({ groups, resetKey }: { groups: AgreementGroup[]; resetKey: string }) {
  const [openId, setOpenId] = useState<string | null>(null);
  const paged = usePagedRows(groups, resetKey, AGREEMENT_PAGE_SIZE);
  return (
    <div className="overflow-hidden rounded-lg border border-neutral-200">
      <div className="rt-scroll">
        <table className="w-full text-xs">
          <thead>
            <tr>
              {COLUMNS.map((col) => <th key={col.label} scope="col" className={cn(TH, col.className)}>{col.label}</th>)}
            </tr>
          </thead>
          <tbody className="divide-y divide-neutral-100">
            {paged.rows.map((g) => {
              const expanded = openId === g.agreement;
              return (
                <Fragment key={g.agreement}>
                  <AgreementRow group={g} expanded={expanded} onToggle={() => setOpenId(expanded ? null : g.agreement)} />
                  {expanded && <AgreementRowDetail group={g} colSpan={COLUMNS.length} />}
                </Fragment>
              );
            })}
          </tbody>
        </table>
      </div>
      <Pagination page={paged.page} pageCount={paged.pageCount} onPage={paged.setPage} total={paged.total} pageSize={paged.pageSize} noun="agreement" />
    </div>
  );
}
