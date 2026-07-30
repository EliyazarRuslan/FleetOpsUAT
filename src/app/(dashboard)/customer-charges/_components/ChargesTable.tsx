'use client';

import Button from '@/components/ui/Button';
import StatusBadge from '@/components/ui/StatusBadge';
import { formatCurrency, formatDate } from '@/lib/utils';
import { humanizeCategory, type CustomerCharge } from './types';

interface TableProps {
  charges: CustomerCharge[];
  busy: boolean;
  /** Action permission check — defaults to allow-all when not provided. */
  canDo?: (action: string) => boolean;
  onEdit: (c: CustomerCharge) => void;
  onSend: (c: CustomerCharge) => void;
  onMarkPaid: (c: CustomerCharge) => void;
  onWaive: (c: CustomerCharge) => void;
  onDispute: (c: CustomerCharge) => void;
}

function sourceLabel(c: CustomerCharge): string {
  if (c.source_type === 'BREAKDOWN') return c.breakdown_id ? `Breakdown · ${c.breakdown_id.slice(0, 10)}` : 'Breakdown';
  if (c.source_type === 'JOB') return c.job_id ? `Job · ${c.job_id.slice(0, 10)}` : 'Job';
  if (c.source_type === 'QUOTATION') return c.quotation_id != null ? `Quotation #${c.quotation_id}` : 'Quotation';
  return c.source_type;
}

function RowActions({ c, busy, canDo = () => true, onEdit, onSend, onMarkPaid, onWaive, onDispute }: TableProps & { c: CustomerCharge }) {
  const notPermittedTitle = 'Not permitted for your role';
  if (c.status === 'DRAFT') {
    return (
      <div className="flex flex-wrap gap-1.5">
        <Button variant="ghost" size="compact" disabled={busy} onClick={() => onEdit(c)}>Edit</Button>
        <Button variant="ghost" size="compact" disabled={busy || !canDo('send')} title={canDo('send') ? undefined : notPermittedTitle} onClick={() => onSend(c)} className="bg-blue-50 text-blue-700 hover:bg-blue-100">Send</Button>
        <Button variant="ghost" size="compact" disabled={busy || !canDo('waive')} title={canDo('waive') ? undefined : notPermittedTitle} onClick={() => onWaive(c)} className="bg-red-50 text-red-700 hover:bg-red-100">Waive</Button>
      </div>
    );
  }
  if (c.status === 'SENT') {
    return (
      <div className="flex flex-wrap gap-1.5">
        <Button variant="ghost" size="compact" disabled={busy || !canDo('mark-paid')} title={canDo('mark-paid') ? undefined : notPermittedTitle} onClick={() => onMarkPaid(c)} className="bg-emerald-50 text-emerald-700 hover:bg-emerald-100">Mark Paid</Button>
        <Button variant="ghost" size="compact" disabled={busy || !canDo('waive')} title={canDo('waive') ? undefined : notPermittedTitle} onClick={() => onWaive(c)} className="bg-red-50 text-red-700 hover:bg-red-100">Waive</Button>
        <Button variant="ghost" size="compact" disabled={busy || !canDo('dispute')} title={canDo('dispute') ? undefined : notPermittedTitle} onClick={() => onDispute(c)} className="bg-amber-50 text-amber-800 hover:bg-amber-100">Dispute</Button>
      </div>
    );
  }
  if (c.status === 'DISPUTED') {
    return (
      <div className="flex flex-wrap gap-1.5">
        <Button variant="ghost" size="compact" disabled={busy || !canDo('send')} title={canDo('send') ? undefined : notPermittedTitle} onClick={() => onSend(c)} className="bg-blue-50 text-blue-700 hover:bg-blue-100">Resend</Button>
        <Button variant="ghost" size="compact" disabled={busy || !canDo('waive')} title={canDo('waive') ? undefined : notPermittedTitle} onClick={() => onWaive(c)} className="bg-red-50 text-red-700 hover:bg-red-100">Waive</Button>
      </div>
    );
  }
  return <span className="text-xs text-neutral-400">—</span>;
}

export default function ChargesTable(props: TableProps) {
  const { charges } = props;
  return (
    <>
      {/* Desktop table */}
      <div className="crm-list-table hidden md:block bg-white rounded-2xl border border-neutral-200/80 overflow-visible shadow-sm shadow-neutral-900/[0.03]">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-neutral-100">
                <th className="label-th px-4 py-3 text-left">Ref</th>
                <th className="label-th px-4 py-3 text-left">Source</th>
                <th className="label-th px-4 py-3 text-left">Customer</th>
                <th className="label-th px-4 py-3 text-left">Vehicle</th>
                <th className="label-th px-4 py-3 text-left">Category</th>
                <th className="label-th px-4 py-3 text-right">Amount</th>
                <th className="label-th px-4 py-3 text-right">Tax</th>
                <th className="label-th px-4 py-3 text-left">Status</th>
                <th className="label-th px-4 py-3 text-left">Created</th>
                <th className="label-th px-4 py-3 text-left">Actions</th>
              </tr>
            </thead>
            <tbody>
              {charges.map((c) => (
                <tr key={c.id} className="border-b border-neutral-50 hover:bg-amber-50/30 transition-colors">
                  <td className="px-4 py-3 font-bold text-primary">{c.charge_ref}</td>
                  <td className="px-4 py-3 text-neutral-600 text-xs font-mono">{sourceLabel(c)}</td>
                  <td className="px-4 py-3">
                    <div className="font-medium text-neutral-700">{c.customer_name || '—'}</div>
                    <div className="text-xs text-neutral-400 font-mono">{c.customer_code || ''}</div>
                  </td>
                  <td className="px-4 py-3 text-neutral-600 text-xs font-mono">{c.vehicle_id || '—'}</td>
                  <td className="px-4 py-3"><StatusBadge tone="neutral">{humanizeCategory(c.category)}</StatusBadge></td>
                  <td className="px-4 py-3 text-neutral-700 font-semibold text-right tabular-nums">{formatCurrency(Number(c.amount))}</td>
                  <td className="px-4 py-3 text-neutral-500 text-right tabular-nums">{c.tax_amount != null ? formatCurrency(Number(c.tax_amount)) : '—'}</td>
                  <td className="px-4 py-3"><StatusBadge status={c.status} /></td>
                  <td className="px-4 py-3 text-neutral-500 font-mono text-xs">{formatDate(c.created_at)}</td>
                  <td className="px-4 py-3"><RowActions {...props} c={c} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Mobile cards */}
      <div className="md:hidden space-y-3">
        {charges.map((c) => (
          <div key={c.id} className="bg-white rounded-2xl border border-neutral-200/80 p-4">
            <div className="flex items-start justify-between gap-2">
              <div>
                <p className="font-bold text-primary text-sm">{c.charge_ref}</p>
                <p className="text-xs text-neutral-500 mt-0.5">{sourceLabel(c)}</p>
              </div>
              <StatusBadge status={c.status} />
            </div>
            <div className="mt-2 text-sm font-medium text-neutral-700">{c.customer_name || '—'}</div>
            <div className="mt-1 flex items-center justify-between">
              <StatusBadge tone="neutral" size="sm">{humanizeCategory(c.category)}</StatusBadge>
              <span className="text-sm font-bold text-neutral-900 tabular-nums">{formatCurrency(Number(c.amount))}</span>
            </div>
            <div className="mt-3 border-t border-neutral-100 pt-3">
              <RowActions {...props} c={c} />
            </div>
          </div>
        ))}
      </div>
    </>
  );
}
