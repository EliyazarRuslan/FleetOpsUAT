'use client';

import { useQuery } from '@tanstack/react-query';
import StatusBadge from '@/components/ui/StatusBadge';

/** One row from the workflow action history. Mirrors the API contract. */
interface WorkflowActionRecord {
  id: string;
  fromStepKey: string | null;
  toStepKey: string | null;
  action: string;
  actorUserId: number | string | null;
  actorName: string | null;
  comment: string | null;
  createdAt: string;
}

interface HistoryResponse {
  success: boolean;
  data?: WorkflowActionRecord[];
  error?: string;
}

interface ApprovalHistoryProps {
  /** Workflow instance whose history to fetch. */
  instanceId: number;
  /** Only fetch once the disclosure is actually open. */
  enabled: boolean;
}

/** Map a raw action verb onto a StatusBadge tone keyword. */
function actionLabel(action: string): string {
  return action.replace(/[_\s]+/g, ' ').trim();
}

function formatTimestamp(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString('en-SG', {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    timeZone: 'Asia/Singapore',
  });
}

/**
 * Timeline of workflow actions for a single instance. Fetches lazily — the
 * query stays disabled until the parent disclosure expands, so collapsed
 * cards never hit the network.
 */
export default function ApprovalHistory({ instanceId, enabled }: ApprovalHistoryProps) {
  const { data, isPending, isError, error, refetch } = useQuery<HistoryResponse>({
    queryKey: ['workflow-history', instanceId],
    queryFn: async () => {
      const res = await fetch(`/api/workflow/instances/${instanceId}/history`);
      if (!res.ok) {
        const j = await res.json().catch(() => ({}));
        throw new Error((j as { error?: string }).error || 'Failed to load history');
      }
      const json = (await res.json()) as HistoryResponse;
      if (!json.success) throw new Error(json.error || 'Failed to load history');
      return json;
    },
    enabled,
    staleTime: 30_000,
    refetchOnWindowFocus: false,
  });

  if (isPending) {
    return (
      <div className="space-y-2.5 pl-1" aria-hidden>
        {[0, 1, 2].map((i) => (
          // react-doctor-disable-next-line react-doctor/no-array-index-as-key -- skeleton placeholders
          <div key={i} className="flex items-start gap-3">
            <div className="mt-1 size-2 shrink-0 animate-pulse rounded-full bg-neutral-200" />
            <div className="flex-1 space-y-1.5">
              <div className="h-3 w-32 animate-pulse rounded bg-neutral-100" />
              <div className="h-2.5 w-48 animate-pulse rounded bg-neutral-100" />
            </div>
          </div>
        ))}
      </div>
    );
  }

  if (isError) {
    return (
      <div
        role="alert"
        className="flex items-center gap-2 rounded-md bg-[var(--status-danger-bg)] px-3 py-2 text-xs text-[var(--status-danger-fg)]"
      >
        <span className="flex-1">{error instanceof Error ? error.message : 'Failed to load history'}</span>
        <button
          type="button"
          onClick={() => refetch()}
          className="shrink-0 font-semibold underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-primary)] focus-visible:ring-offset-1 rounded"
        >
          Retry
        </button>
      </div>
    );
  }

  const records = data?.data ?? [];

  if (records.length === 0) {
    return (
      <p className="pl-1 text-xs italic text-neutral-400">No actions recorded yet.</p>
    );
  }

  return (
    <ol className="relative space-y-3 pl-1">
      {records.map((rec, idx) => {
        const isLast = idx === records.length - 1;
        return (
          <li key={rec.id} className="relative flex gap-3">
            {/* Timeline rail: dot + connecting line */}
            <div className="flex flex-col items-center">
              <span
                aria-hidden
                className="mt-1.5 size-2 shrink-0 rounded-full bg-[var(--color-primary)] ring-2 ring-[var(--color-primary-50,#FDF3E1)]"
              />
              {!isLast && <span aria-hidden className="mt-1 w-px flex-1 bg-neutral-200" />}
            </div>
            <div className="flex-1 pb-0.5">
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                <StatusBadge status={actionLabel(rec.action)} size="sm" />
                <span className="text-xs font-medium text-charcoal">
                  {rec.actorName ?? 'System'}
                </span>
                <span className="text-[11px] text-neutral-400">
                  {formatTimestamp(rec.createdAt)}
                </span>
              </div>
              {rec.comment && (
                <p className="mt-1 text-xs leading-relaxed text-neutral-600">
                  &ldquo;{rec.comment}&rdquo;
                </p>
              )}
            </div>
          </li>
        );
      })}
    </ol>
  );
}
