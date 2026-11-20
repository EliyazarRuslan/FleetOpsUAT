'use client';

import Button from '@/components/ui/Button';
import StatusBadge from '@/components/ui/StatusBadge';
import type { MaximoSyncSummary } from '@/server/maximo/summary';
import { formatRelative } from '../../_lib/formatRelative';
import { MISSING, NO_PLATE, STATE_LABEL, STATE_TONE } from './labels';

interface ProblemTableProps {
  problems: MaximoSyncSummary['problems'];
  retryingJobId: string | null | undefined;
  onRetry: (workshopJobId: string) => void;
}

const HEADERS = ['Vehicle', 'Workshop', 'State', 'Reason', 'Tries', 'Since'] as const;

export default function ProblemTable({ problems, retryingJobId, onRetry }: ProblemTableProps) {
  if (problems.length === 0) {
    return <p className="card p-4 text-sm text-neutral-600">Nothing needs attention.</p>;
  }
  return (
    <div className="card overflow-x-auto">
      <table className="w-full min-w-[40rem] text-left text-sm">
        <caption className="sr-only">Work orders that need attention</caption>
        <thead>
          <tr className="border-b border-[var(--color-warm-border)]">
            {HEADERS.map((h) => <th key={h} scope="col" className="label-th px-3 py-2.5">{h}</th>)}
            <th scope="col" className="px-3 py-2.5"><span className="sr-only">Actions</span></th>
          </tr>
        </thead>
        <tbody>
          {problems.map((p) => {
            const busy = retryingJobId === p.workshopJobId;
            const anyBusy = retryingJobId != null;
            return (
              <tr key={p.workshopJobId} className="border-b border-neutral-100 last:border-0 align-top">
                <td className="px-3 py-2.5 font-medium text-[var(--color-charcoal)]">{p.plate ?? NO_PLATE}</td>
                <td className="px-3 py-2.5">{p.workshopName ?? MISSING}</td>
                <td className="px-3 py-2.5"><StatusBadge tone={STATE_TONE[p.syncStatus]}>{STATE_LABEL[p.syncStatus]}</StatusBadge></td>
                <td className="px-3 py-2.5 break-words">{p.reason}</td>
                <td className="px-3 py-2.5 tabular-nums">{p.attempts}</td>
                <td className="px-3 py-2.5 whitespace-nowrap">
                  <time dateTime={p.since} title={p.since}>{formatRelative(p.since)}</time>
                </td>
                <td className="px-3 py-2.5 text-right">
                  <Button
                    type="button"
                    variant="command"
                    size="compact"
                    disabled={anyBusy}
                    loading={busy}
                    aria-label={`Retry ${p.plate ?? 'job without a plate'}`}
                    onClick={() => onRetry(p.workshopJobId)}
                  >
                    Retry
                  </Button>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
