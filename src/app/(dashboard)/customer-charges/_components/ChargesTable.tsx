'use client';

import StatusBadge from '@/components/ui/StatusBadge';
import { formatCurrency, formatDate } from '@/lib/utils';
import { PlateCell, RowActions, type RowAction } from '@/components/ui/table';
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

/* ------------------------------------------------------------------ *
 * Row actions — one descriptor list per actionable status. The first is
 * the visible action; the rest sit behind the row's "⋮" menu.
 * `perm` is the RBAC action key (none for Edit); `handler` names the
 * TableProps callback.
 * ------------------------------------------------------------------ */

type ActionHandler = 'onEdit' | 'onSend' | 'onMarkPaid' | 'onWaive' | 'onDispute';

interface ActionSpec {
  label: string;
  handler: ActionHandler;
  perm?: string;
  danger?: boolean;
}

const EDIT: ActionSpec = { label: 'Edit', handler: 'onEdit' };
const SEND: ActionSpec = { label: 'Send', handler: 'onSend', perm: 'send' };
const RESEND: ActionSpec = { label: 'Resend', handler: 'onSend', perm: 'send' };
const MARK_PAID: ActionSpec = { label: 'Mark paid', handler: 'onMarkPaid', perm: 'mark-paid' };
const WAIVE: ActionSpec = { label: 'Waive', handler: 'onWaive', perm: 'waive', danger: true };
const DISPUTE: ActionSpec = { label: 'Dispute', handler: 'onDispute', perm: 'dispute' };

const ROW_ACTIONS: Partial<Record<CustomerCharge['status'], ActionSpec[]>> = {
  DRAFT: [EDIT, SEND, WAIVE],
  SENT: [MARK_PAID, WAIVE, DISPUTE],
  DISPUTED: [RESEND, WAIVE],
};

const NOT_PERMITTED = 'not permitted for your role';

function ChargeRowActions({ c, busy, canDo = () => true, ...handlers }: TableProps & { c: CustomerCharge }) {
  const specs = ROW_ACTIONS[c.status];
  if (!specs) return <span className="text-xs text-neutral-400">—</span>;
  const actions: RowAction[] = specs.map((spec) => {
    const allowed = spec.perm ? canDo(spec.perm) : true;
    return {
      label: spec.label,
      danger: spec.danger,
      disabled: busy || !allowed,
      ariaLabel: allowed ? undefined : `${spec.label} — ${NOT_PERMITTED}`,
      onClick: () => handlers[spec.handler](c),
    };
  });
  const [primary, ...items] = actions;
  return <RowActions primary={primary} items={items} ariaLabel={`Actions for ${c.charge_ref}`} />;
}

export default function ChargesTable(props: TableProps) {
  const { charges } = props;
  return (
    <>
      {/* Desktop table */}
      <div className="crm-list-table card hidden md:block overflow-visible">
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
                <tr key={c.id} className="border-b border-neutral-50 hover:bg-[var(--status-warning-bg)]/30 transition-colors">
                  <td className="px-4 py-3 font-bold text-primary-accessible">{c.charge_ref}</td>
                  <td className="px-4 py-3 text-neutral-600 text-xs tabular-nums">{sourceLabel(c)}</td>
                  <td className="px-4 py-3">
                    <div className="font-medium text-neutral-700">{c.customer_name || '—'}</div>
                    <div className="text-xs text-neutral-400 tabular-nums">{c.customer_code || ''}</div>
                  </td>
                  <td className="px-4 py-3 text-xs"><PlateCell plate={c.vehicle_id} /></td>
                  <td className="px-4 py-3"><StatusBadge tone="neutral">{humanizeCategory(c.category)}</StatusBadge></td>
                  <td className="px-4 py-3 text-neutral-700 font-semibold text-right tabular-nums">{formatCurrency(Number(c.amount))}</td>
                  <td className="px-4 py-3 text-neutral-500 text-right tabular-nums">{c.tax_amount != null ? formatCurrency(Number(c.tax_amount)) : '—'}</td>
                  <td className="px-4 py-3"><StatusBadge status={c.status} /></td>
                  <td className="px-4 py-3 text-neutral-500 text-xs whitespace-nowrap tabular-nums">{formatDate(c.created_at)}</td>
                  <td className="px-4 py-3"><ChargeRowActions {...props} c={c} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Mobile cards */}
      <div className="md:hidden space-y-3">
        {charges.map((c) => (
          <div key={c.id} className="bg-surface-raised rounded-2xl border border-neutral-200/80 p-4">
            <div className="flex items-start justify-between gap-2">
              <div>
                <p className="font-bold text-primary-accessible text-sm">{c.charge_ref}</p>
                <p className="text-xs text-neutral-500 mt-0.5">{sourceLabel(c)}</p>
              </div>
              <StatusBadge status={c.status} />
            </div>
            <div className="mt-2 text-sm font-medium text-neutral-700">{c.customer_name || '—'}</div>
            <div className="mt-1 flex items-center justify-between">
              <StatusBadge tone="neutral" size="sm">{humanizeCategory(c.category)}</StatusBadge>
              <span className="text-sm font-bold text-ink tabular-nums">{formatCurrency(Number(c.amount))}</span>
            </div>
            <div className="mt-3 border-t border-neutral-100 pt-3">
              <ChargeRowActions {...props} c={c} />
            </div>
          </div>
        ))}
      </div>
    </>
  );
}
