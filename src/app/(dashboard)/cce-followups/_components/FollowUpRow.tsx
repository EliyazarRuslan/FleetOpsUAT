'use client';

import Button from '@/components/ui/Button';
import StatusBadge from '@/components/ui/StatusBadge';
import { cn } from '@/lib/utils';
import type { FollowUp, FollowUpStatus } from './types';

interface RowProps {
  followUp: FollowUp;
  busy: boolean;
  onEdit: () => void;
  onDone: () => void;
  onCancel: () => void;
}

function formatDue(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString('en-SG', {
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
    timeZone: 'Asia/Singapore',
  });
}

function isOverdue(iso: string, status: FollowUpStatus): boolean {
  if (status !== 'OPEN') return false;
  const d = new Date(iso).getTime();
  return Number.isFinite(d) && d < Date.now();
}

function truncate(text: string | null, max = 60): string {
  if (!text) return '—';
  if (text.length <= max) return text;
  return `${text.slice(0, max).trimEnd()}…`;
}

function DueBadge({ iso, overdue }: { iso: string; overdue: boolean }) {
  return (
    <span
      className={cn(
        'inline-flex items-center rounded-md px-2 py-0.5 text-xs font-semibold',
        overdue ? 'bg-[var(--status-danger-bg)] text-[var(--status-danger-fg)]' : 'bg-neutral-50 text-neutral-700',
      )}
      suppressHydrationWarning
    >
      {formatDue(iso)}
      {overdue && <span className="ml-1.5 uppercase tracking-wide text-3xs">Overdue</span>}
    </span>
  );
}

export function FollowUpRow({ followUp, busy, onEdit, onDone, onCancel }: RowProps) {
  const overdue = isOverdue(followUp.due_at, followUp.status);
  const linked = followUp.job_id || followUp.breakdown_id || '—';
  const isOpen = followUp.status === 'OPEN';

  return (
    <tr
      className="border-b border-neutral-50 hover:bg-[var(--status-warning-bg)]/30 transition-colors cursor-pointer"
      tabIndex={0}
      onClick={(e) => {
        if ((e.target as HTMLElement).closest('button')) return;
        onEdit();
      }}
      onKeyDown={(e) => {
        if ((e.target as HTMLElement).closest('button')) return;
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          onEdit();
        }
      }}
    >
      <td className="px-4 py-3"><DueBadge iso={followUp.due_at} overdue={overdue} /></td>
      <td className="px-4 py-3"><StatusBadge status={followUp.reason} size="sm" /></td>
      <td className="px-4 py-3 text-neutral-700 font-mono text-xs">{followUp.customer_code || '—'}</td>
      <td className="px-4 py-3 text-neutral-600 font-mono text-xs">{linked}</td>
      <td className="px-4 py-3 text-neutral-700">{followUp.cce_full_name || '—'}</td>
      <td className="px-4 py-3 text-xs text-neutral-500 max-w-[260px]" title={followUp.notes ?? undefined}>
        {truncate(followUp.notes, 60)}
      </td>
      <td className="px-4 py-3">
        <div className="flex flex-wrap gap-1.5">
          {isOpen ? (
            <>
              <Button variant="ghost" size="compact" onClick={onEdit} aria-label="Edit">
                <svg className="size-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                  <path strokeLinecap="round" strokeLinejoin="round" d="M11 5H6a2 2 0 00-2 2v11a2 2 0 002 2h11a2 2 0 002-2v-5m-1.414-9.414a2 2 0 112.828 2.828L11.828 15H9v-2.828l8.586-8.586z" />
                </svg>
              </Button>
              <Button
                variant="ghost"
                size="compact"
                onClick={onDone}
                disabled={busy}
                className="bg-[var(--status-success-bg)] text-[var(--status-success-fg)] hover:bg-[var(--status-success-border)]"
              >
                Done
              </Button>
              <Button
                variant="ghost"
                size="compact"
                onClick={onCancel}
                disabled={busy}
                className="bg-[var(--status-danger-bg)] text-[var(--status-danger-fg)] hover:bg-[var(--status-danger-border)]"
              >
                Cancel
              </Button>
            </>
          ) : (
            <StatusBadge status={followUp.status} size="sm" />
          )}
        </div>
      </td>
    </tr>
  );
}

export function FollowUpCard({ followUp, busy, onEdit, onDone, onCancel }: RowProps) {
  const overdue = isOverdue(followUp.due_at, followUp.status);
  const linked = followUp.job_id || followUp.breakdown_id;
  const isOpen = followUp.status === 'OPEN';

  return (
    <div className="bg-surface-raised rounded-2xl border border-neutral-200/80 p-4">
      <div className="flex items-start justify-between gap-2">
        <div>
          <DueBadge iso={followUp.due_at} overdue={overdue} />
          <p className="mt-2 text-xs font-medium text-neutral-600">
            {followUp.customer_code || 'No customer'}
            {linked && <span className="ml-2 font-mono text-neutral-400">{linked}</span>}
          </p>
        </div>
        <StatusBadge status={followUp.reason} size="sm" />
      </div>
      {followUp.notes && (
        <p className="mt-2 text-xs text-neutral-500">{truncate(followUp.notes, 120)}</p>
      )}
      <div className="mt-3 flex flex-wrap gap-2 border-t border-neutral-100 pt-3">
        {isOpen ? (
          <>
            <Button variant="outline" size="sm" onClick={onEdit} className="flex-1">
              Edit
            </Button>
            <Button
              variant="ghost"
              size="sm"
              onClick={onDone}
              disabled={busy}
              className="flex-1 bg-[var(--status-success-bg)] text-[var(--status-success-fg)] hover:bg-[var(--status-success-border)]"
            >
              Done
            </Button>
            <Button
              variant="ghost"
              size="sm"
              onClick={onCancel}
              disabled={busy}
              className="flex-1 bg-[var(--status-danger-bg)] text-[var(--status-danger-fg)] hover:bg-[var(--status-danger-border)]"
            >
              Cancel
            </Button>
          </>
        ) : (
          <StatusBadge status={followUp.status} size="sm" />
        )}
      </div>
    </div>
  );
}
