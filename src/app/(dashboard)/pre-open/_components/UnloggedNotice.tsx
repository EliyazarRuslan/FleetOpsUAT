'use client';

import { fmtDateTime } from '@/lib/format/date';
import Button from '@/components/ui/Button';
import { toast } from '@/components/ui/Toast';
import { plainErrorMessage } from '@/components/ui/errorMessage';
import { PlateCell } from '@/components/ui/table';
import { useLogVoucher, type UnloggedVoucher } from '../_lib/api';

interface UnloggedNoticeProps {
  vouchers: readonly UnloggedVoucher[];
  /** preopen:manage-actions (the POST /api/pre-open gate). */
  canLog: boolean;
  /** The check now exists (created or already there): open it. */
  onLogged: (checkId: string) => void;
}

const TITLE = 'Signed pre-open checks not logged';

function VoucherItem({ voucher, canLog, logging, onLog }: { voucher: UnloggedVoucher; canLog: boolean; logging: boolean; onLog: () => void }) {
  return (
    <li className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--status-warning-border)] pt-2 first:border-t-0 first:pt-0">
      <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <span className="text-xs font-semibold tabular-nums">{voucher.voucherNo}</span>
        <PlateCell plate={voucher.plate} className="text-[var(--status-warning-fg)]" />
        <span className="text-xs tabular-nums">
          Signed {fmtDateTime(voucher.signedAt) || '—'}{voucher.createdByName ? ` · ${voucher.createdByName}` : ''}
        </span>
      </span>
      {canLog && (
        <Button size="sm" variant="command" loading={logging} onClick={onLog} aria-label={`Log it: ${voucher.voucherNo}`}>
          Log it
        </Button>
      )}
    </li>
  );
}

/**
 * The recovery path for a generate whose ensurePreopenCheck failed: SIGNED
 * pre-open vouchers with no check row. "Log it" creates the check from the
 * voucher (POST /api/pre-open, idempotent) and opens it.
 */
export default function UnloggedNotice({ vouchers, canLog, onLogged }: UnloggedNoticeProps) {
  const log = useLogVoucher();
  if (vouchers.length === 0) return null;

  const logOne = (voucherId: number) =>
    log.mutate(voucherId, {
      onSuccess: (out) => {
        toast.success(out.created ? `Logged ${out.ref ?? 'the check'}` : 'Already logged — opening the check');
        onLogged(out.checkId);
      },
      onError: (error) => toast.error(plainErrorMessage(error)),
    });

  return (
    <section
      aria-label={TITLE}
      className="flex flex-col gap-3 rounded-lg border border-[var(--status-warning-border)] bg-[var(--status-warning-bg)] px-4 py-3 text-sm text-[var(--status-warning-fg)]"
    >
      <p>
        <span className="font-semibold">{TITLE} ({vouchers.length}). </span>
        The phone signed these but the check was not created, so their prep actions are missing.
        {canLog ? ' Log each one to start prep.' : ' Ask a CCE or admin to log them.'}
      </p>
      <ul className="flex flex-col gap-2">
        {vouchers.map((v) => (
          <VoucherItem
            key={v.voucherId}
            voucher={v}
            canLog={canLog}
            logging={log.isPending && log.variables === v.voucherId}
            onLog={() => logOne(v.voucherId)}
          />
        ))}
      </ul>
    </section>
  );
}
