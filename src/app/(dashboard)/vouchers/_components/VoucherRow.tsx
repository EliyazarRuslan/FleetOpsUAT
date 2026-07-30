'use client';

import Button from '@/components/ui/Button';
import StatusBadge from '@/components/ui/StatusBadge';
import { formatCurrency, formatDate } from '@/lib/utils';
import type { Voucher } from './types';

interface RowProps {
  voucher: Voucher;
  busy: boolean;
  /** Action permission check — defaults to allow-all when not provided. */
  canDo?: (action: string) => boolean;
  onSend: () => void;
  onRedeem: () => void;
  onVoid: () => void;
}

const NOT_PERMITTED_TITLE = 'Not permitted for your role';

function relativeTime(iso: string): string {
  const then = new Date(iso).getTime();
  if (!Number.isFinite(then)) return '—';
  const diffMs = Date.now() - then;
  const min = Math.floor(diffMs / 60_000);
  if (min < 1) return 'just now';
  if (min < 60) return `${min}m ago`;
  const h = Math.floor(min / 60);
  if (h < 24) return `${h}h ago`;
  const d = Math.floor(h / 24);
  if (d < 7) return `${d}d ago`;
  return formatDate(iso);
}

function actionFlags(status: Voucher['status']) {
  return {
    canSend: status === 'ISSUED',
    canRedeem: status === 'ISSUED' || status === 'SENT',
    canVoidNow: status !== 'REDEEMED' && status !== 'VOID',
  };
}

export function VoucherRow({ voucher, busy, canDo = () => true, onSend, onRedeem, onVoid }: RowProps) {
  const { canSend, canRedeem, canVoidNow } = actionFlags(voucher.status);

  return (
    <tr className="border-b border-neutral-50 hover:bg-amber-50/30 transition-colors">
      <td className="px-4 py-3 font-bold text-primary">{voucher.voucher_ref}</td>
      <td className="px-4 py-3"><StatusBadge status={voucher.type} size="sm" /></td>
      <td className="px-4 py-3"><StatusBadge status={voucher.status} size="sm" /></td>
      <td className="px-4 py-3 text-neutral-700">
        <div className="font-medium">{voucher.customer_name || '—'}</div>
        {voucher.customer_code && (
          <div className="text-xs text-neutral-400 font-mono">{voucher.customer_code}</div>
        )}
      </td>
      <td className="px-4 py-3 text-neutral-600 font-mono text-xs">
        {voucher.vehicle_number || voucher.vehicle_id || '—'}
      </td>
      <td className="px-4 py-3 text-neutral-700 font-semibold">
        {voucher.amount != null ? formatCurrency(voucher.amount) : '—'}
      </td>
      <td className="px-4 py-3 text-neutral-500 text-xs" suppressHydrationWarning>
        {relativeTime(voucher.issued_at)}
      </td>
      <td className="px-4 py-3">
        <div className="flex flex-wrap gap-1.5">
          {canSend && (
            <Button variant="ghost" size="compact" onClick={onSend} disabled={busy || !canDo('send')} title={canDo('send') ? undefined : NOT_PERMITTED_TITLE}>
              Send
            </Button>
          )}
          {canRedeem && (
            <Button
              variant="ghost"
              size="compact"
              onClick={onRedeem}
              disabled={busy || !canDo('redeem')}
              title={canDo('redeem') ? undefined : NOT_PERMITTED_TITLE}
              className="bg-emerald-50 text-emerald-700 hover:bg-emerald-100"
            >
              Redeem
            </Button>
          )}
          {canVoidNow && (
            <Button
              variant="ghost"
              size="compact"
              onClick={onVoid}
              disabled={busy || !canDo('void')}
              title={canDo('void') ? undefined : NOT_PERMITTED_TITLE}
              className="bg-red-50 text-red-700 hover:bg-red-100"
            >
              Void
            </Button>
          )}
        </div>
      </td>
    </tr>
  );
}

export function VoucherCard({ voucher, busy, canDo = () => true, onSend, onRedeem, onVoid }: RowProps) {
  const { canSend, canRedeem, canVoidNow } = actionFlags(voucher.status);

  return (
    <div className="bg-white rounded-2xl border border-neutral-200/80 p-4">
      <div className="flex items-start justify-between gap-2">
        <div>
          <p className="font-bold text-primary text-sm">{voucher.voucher_ref}</p>
          <p className="text-xs font-medium text-neutral-600 mt-0.5">
            {voucher.customer_name || 'No customer'}
          </p>
        </div>
        <StatusBadge status={voucher.status} size="sm" />
      </div>
      <div className="mt-2 flex items-center gap-2 text-xs font-medium text-neutral-500">
        <StatusBadge status={voucher.type} size="sm" />
        {(voucher.vehicle_number || voucher.vehicle_id) && (
          <span>{voucher.vehicle_number || voucher.vehicle_id}</span>
        )}
      </div>
      <div className="mt-2 flex items-center justify-between">
        <span className="text-sm font-bold text-neutral-900">
          {voucher.amount != null ? formatCurrency(voucher.amount) : '—'}
        </span>
        <span className="text-xs text-neutral-400" suppressHydrationWarning>
          {relativeTime(voucher.issued_at)}
        </span>
      </div>
      {(canSend || canRedeem || canVoidNow) && (
        <div className="mt-3 flex flex-wrap gap-2 border-t border-neutral-100 pt-3">
          {canSend && (
            <Button variant="ghost" size="sm" onClick={onSend} disabled={busy || !canDo('send')} title={canDo('send') ? undefined : NOT_PERMITTED_TITLE} className="flex-1">
              Send
            </Button>
          )}
          {canRedeem && (
            <Button
              variant="ghost"
              size="sm"
              onClick={onRedeem}
              disabled={busy || !canDo('redeem')}
              title={canDo('redeem') ? undefined : NOT_PERMITTED_TITLE}
              className="flex-1 bg-emerald-50 text-emerald-700 hover:bg-emerald-100"
            >
              Redeem
            </Button>
          )}
          {canVoidNow && (
            <Button
              variant="ghost"
              size="sm"
              onClick={onVoid}
              disabled={busy || !canDo('void')}
              title={canDo('void') ? undefined : NOT_PERMITTED_TITLE}
              className="flex-1 bg-red-50 text-red-700 hover:bg-red-100"
            >
              Void
            </Button>
          )}
        </div>
      )}
    </div>
  );
}
