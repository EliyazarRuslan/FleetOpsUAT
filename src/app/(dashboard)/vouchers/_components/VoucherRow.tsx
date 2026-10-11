'use client';

import Button from '@/components/ui/Button';
import StatusBadge from '@/components/ui/StatusBadge';
import { formatCurrency, formatDate } from '@/lib/utils';
import { ROW_ACTION_CLASS } from '@/components/billing/rowActionTone';
import { PlateCell, RowActions, type RowAction } from '@/components/ui/table';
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
  const canSend = status === 'ISSUED';
  const canRedeem = status === 'ISSUED' || status === 'SENT';
  const canVoidNow = status !== 'REDEEMED' && status !== 'VOID';
  return { canSend, canRedeem, canVoidNow, hasAny: canSend || canRedeem || canVoidNow };
}

function vehicleLabel(voucher: Voucher): string | null {
  return voucher.vehicle_number || voucher.vehicle_id;
}

function amountLabel(amount: number | null): string {
  return amount != null ? formatCurrency(amount) : '—';
}

type ActionLayout = 'row' | 'card';

const ACTION_SIZE: Record<ActionLayout, 'compact' | 'sm'> = { row: 'compact', card: 'sm' };

/** Row buttons carry only the tone class; card buttons stretch with `flex-1`. */
const ACTION_CLASS: Record<ActionLayout, { send: string | undefined; redeem: string; void: string }> = {
  row: { send: undefined, redeem: ROW_ACTION_CLASS.redeem, void: ROW_ACTION_CLASS.void },
  card: {
    send: 'flex-1',
    redeem: `flex-1 ${ROW_ACTION_CLASS.redeem}`,
    void: `flex-1 ${ROW_ACTION_CLASS.void}`,
  },
};

interface ActionButtonProps {
  layout: ActionLayout;
  action: 'send' | 'redeem' | 'void';
  label: string;
  busy: boolean;
  canDo: (action: string) => boolean;
  onClick: () => void;
}

function ActionButton({ layout, action, label, busy, canDo, onClick }: ActionButtonProps) {
  const permitted = canDo(action);
  return (
    <Button
      variant="ghost"
      size={ACTION_SIZE[layout]}
      onClick={onClick}
      disabled={busy || !permitted}
      title={permitted ? undefined : NOT_PERMITTED_TITLE}
      className={ACTION_CLASS[layout][action]}
    >
      {label}
    </Button>
  );
}

interface ActionsProps {
  layout: ActionLayout;
  flags: ReturnType<typeof actionFlags>;
  busy: boolean;
  canDo: (action: string) => boolean;
  onSend: () => void;
  onRedeem: () => void;
  onVoid: () => void;
}

function VoucherActions({ layout, flags, busy, canDo, onSend, onRedeem, onVoid }: ActionsProps) {
  const shared = { layout, busy, canDo };
  return (
    <>
      {flags.canSend && <ActionButton {...shared} action="send" label="Send" onClick={onSend} />}
      {flags.canRedeem && <ActionButton {...shared} action="redeem" label="Redeem" onClick={onRedeem} />}
      {flags.canVoidNow && <ActionButton {...shared} action="void" label="Void" onClick={onVoid} />}
    </>
  );
}

type RowActionsProps = Pick<RowProps, 'voucher' | 'busy' | 'onSend' | 'onRedeem' | 'onVoid'> & {
  flags: ReturnType<typeof actionFlags>;
  canDo: (action: string) => boolean;
};

/** Table row: the first available action stays visible, the rest sit behind "⋮". */
function VoucherRowActions({ voucher, flags, busy, canDo, onSend, onRedeem, onVoid }: RowActionsProps) {
  const make = (action: 'send' | 'redeem' | 'void', label: string, onClick: () => void): RowAction => {
    const permitted = canDo(action);
    return {
      label,
      onClick,
      danger: action === 'void',
      disabled: busy || !permitted,
      ariaLabel: permitted ? undefined : `${label} — ${NOT_PERMITTED_TITLE.toLowerCase()}`,
    };
  };
  const actions = [
    flags.canSend && make('send', 'Send', onSend),
    flags.canRedeem && make('redeem', 'Redeem', onRedeem),
    flags.canVoidNow && make('void', 'Void', onVoid),
  ].filter((a): a is RowAction => Boolean(a));
  if (actions.length === 0) return null;
  const [primary, ...items] = actions;
  return <RowActions primary={primary} items={items} ariaLabel={`Actions for ${voucher.voucher_ref}`} />;
}

export function VoucherRow({ voucher, busy, canDo = () => true, onSend, onRedeem, onVoid }: RowProps) {
  const flags = actionFlags(voucher.status);

  return (
    <tr className="border-b border-neutral-50 transition-colors hover:bg-[var(--color-muted-bg)]">
      <td className="px-4 py-3 font-bold text-primary-accessible">{voucher.voucher_ref}</td>
      <td className="px-4 py-3"><StatusBadge status={voucher.type} size="sm" /></td>
      <td className="px-4 py-3"><StatusBadge status={voucher.status} size="sm" /></td>
      <td className="px-4 py-3 text-neutral-700">
        <div className="font-medium">{voucher.customer_name || '—'}</div>
        {voucher.customer_code && (
          <div className="text-xs text-neutral-400 tabular-nums">{voucher.customer_code}</div>
        )}
      </td>
      <td className="px-4 py-3 text-xs">
        <PlateCell plate={vehicleLabel(voucher)} />
      </td>
      <td className="px-4 py-3 text-neutral-700 font-semibold">
        {amountLabel(voucher.amount)}
      </td>
      <td className="px-4 py-3 text-neutral-500 text-xs" suppressHydrationWarning>
        {relativeTime(voucher.issued_at)}
      </td>
      <td className="px-4 py-3">
        <VoucherRowActions voucher={voucher} flags={flags} busy={busy} canDo={canDo} onSend={onSend} onRedeem={onRedeem} onVoid={onVoid} />
      </td>
    </tr>
  );
}

export function VoucherCard({ voucher, busy, canDo = () => true, onSend, onRedeem, onVoid }: RowProps) {
  const flags = actionFlags(voucher.status);
  const vehicle = vehicleLabel(voucher);

  return (
    <div className="card p-4">
      <div className="flex items-start justify-between gap-2">
        <div>
          <p className="font-bold text-primary-accessible text-sm">{voucher.voucher_ref}</p>
          <p className="text-xs font-medium text-neutral-600 mt-0.5">
            {voucher.customer_name || 'No customer'}
          </p>
        </div>
        <StatusBadge status={voucher.status} size="sm" />
      </div>
      <div className="mt-2 flex items-center gap-2 text-xs font-medium text-neutral-500">
        <StatusBadge status={voucher.type} size="sm" />
        {vehicle && <span className="whitespace-nowrap">{vehicle}</span>}
      </div>
      <div className="mt-2 flex items-center justify-between">
        <span className="text-sm font-bold text-neutral-900">
          {amountLabel(voucher.amount)}
        </span>
        <span className="text-xs text-neutral-400" suppressHydrationWarning>
          {relativeTime(voucher.issued_at)}
        </span>
      </div>
      {flags.hasAny && (
        <div className="mt-3 flex flex-wrap gap-2 border-t border-neutral-100 pt-3">
          <VoucherActions
            layout="card"
            flags={flags}
            busy={busy}
            canDo={canDo}
            onSend={onSend}
            onRedeem={onRedeem}
            onVoid={onVoid}
          />
        </div>
      )}
    </div>
  );
}
