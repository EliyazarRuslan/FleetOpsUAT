'use client';

import { useState, useId } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import Button from '@/components/ui/Button';
import Dialog from '@/components/ui/Dialog';
import StatusBadge from '@/components/ui/StatusBadge';
import Textarea from '@/components/ui/textarea';
import { toast } from '@/components/ui/Toast';
import ApprovalHistory from './ApprovalHistory';
import { MY_APPROVALS_KEY } from '../_lib/query-keys';

/** A pending approval item. Mirrors src/server/workflow/types.ts's PendingItem. */
export interface PendingItem {
  instanceId: number;
  processId: number;
  objectType: string;
  objectId: string;
  currentStepKey: string | null;
  status: string;
  assignedUserId: number | null;
  initiatedBy: number;
  initiatorName: string | null;
  createdAt: string | null;
  /** SLA fields (SLA-03) — used to render the overdue/due-soon indicator. */
  dueAt: string | null;
  slaMinutes: number | null;
  /** Resolved from the target object by the API (vehicle · job number), so the
   *  card reads as work rather than as a cuid. Absent for object types with no
   *  resolver, or when the row has since been deleted. */
  title?: string;
  subtitle?: string;
  /** Who asked for the change, when the object records it separately from the
   *  workflow initiator (e.g. a mobile CCR reopen request). */
  requestedBy?: string;
}

/** Fraction of the SLA window (counting back from dueAt) considered "due soon". */
const DUE_SOON_WINDOW_FRACTION = 0.2;

/** Derived (never persisted) overdue/due-soon state, computed at render time. */
function slaIndicator(
  dueAt: string | null,
  slaMinutes: number | null,
): 'overdue' | 'due-soon' | null {
  if (!dueAt) return null;
  const dueMs = Date.parse(dueAt);
  if (Number.isNaN(dueMs)) return null;
  const now = Date.now();
  if (now > dueMs) return 'overdue';
  if (slaMinutes != null && now >= dueMs - slaMinutes * 60_000 * DUE_SOON_WINDOW_FRACTION) {
    return 'due-soon';
  }
  return null;
}

interface ApprovalQueueCardProps {
  item: PendingItem;
}

/** Compact relative age: "5m ago", "3h ago", "2d ago", else a short date. */
function formatAge(iso: string | null): string {
  if (!iso) return '—';
  const then = new Date(iso).getTime();
  if (Number.isNaN(then)) return iso;
  const diffMs = Date.now() - then;
  const mins = Math.floor(diffMs / 60_000);
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins}m ago`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  if (days < 7) return `${days}d ago`;
  return new Date(iso).toLocaleDateString('en-SG', {
    month: 'short',
    day: 'numeric',
    timeZone: 'Asia/Singapore',
  });
}

function fullTimestamp(iso: string | null): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString('en-SG', { timeZone: 'Asia/Singapore' });
}

/**
 * A single pending approval. Exposes Approve (with optional inline comment) and
 * Reject (modal with a required reason). On success it toasts and invalidates
 * the my-approvals query so the item drops out of the queue. A disclosure
 * reveals the workflow history, which only fetches once opened.
 */
export default function ApprovalQueueCard({ item }: ApprovalQueueCardProps) {
  const queryClient = useQueryClient();
  const [showComment, setShowComment] = useState(false);
  const [comment, setComment] = useState('');
  const [rejectOpen, setRejectOpen] = useState(false);
  const [reason, setReason] = useState('');
  const [reasonError, setReasonError] = useState<string | null>(null);
  const [historyOpen, setHistoryOpen] = useState(false);

  const reasonId = useId();
  const reasonFieldId = `${reasonId}-reason`;

  // Move focus to the reason field. Looked up by id so we don't depend on the
  // Textarea primitive forwarding a ref (it doesn't declare one). Dialog focuses
  // its first focusable child on open; this re-focuses on a validation miss.
  const focusReason = () => {
    const el = document.getElementById(reasonFieldId) as HTMLTextAreaElement | null;
    el?.focus();
  };

  const approveMutation = useMutation({
    mutationFn: async () => {
      const trimmed = comment.trim();
      const res = await fetch(`/api/workflow/instances/${item.instanceId}/approve`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(trimmed ? { comment: trimmed } : {}),
      });
      if (!res.ok) {
        const j = await res.json().catch(() => null);
        throw new Error((j as { error?: string } | null)?.error || 'Failed to approve');
      }
      const json = await res.json();
      if (!json?.success) throw new Error(json?.error || 'Failed to approve');
      return json;
    },
    onSuccess: () => {
      toast.success('Approved');
      queryClient.invalidateQueries({ queryKey: MY_APPROVALS_KEY });
    },
    onError: (err: unknown) => {
      toast.error(err instanceof Error ? err.message : 'Failed to approve');
    },
  });

  const rejectMutation = useMutation({
    mutationFn: async (rejectReason: string) => {
      const res = await fetch(`/api/workflow/instances/${item.instanceId}/reject`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ reason: rejectReason }),
      });
      if (!res.ok) {
        const j = await res.json().catch(() => null);
        throw new Error((j as { error?: string } | null)?.error || 'Failed to reject');
      }
      const json = await res.json();
      if (!json?.success) throw new Error(json?.error || 'Failed to reject');
      return json;
    },
    onSuccess: () => {
      toast.success('Rejected');
      setRejectOpen(false);
      setReason('');
      setReasonError(null);
      queryClient.invalidateQueries({ queryKey: MY_APPROVALS_KEY });
    },
    onError: (err: unknown) => {
      toast.error(err instanceof Error ? err.message : 'Failed to reject');
    },
  });

  const busy = approveMutation.isPending || rejectMutation.isPending;

  const handleRejectSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = reason.trim();
    if (!trimmed) {
      setReasonError('A reason is required to reject.');
      focusReason();
      return;
    }
    setReasonError(null);
    rejectMutation.mutate(trimmed);
  };

  const closeReject = () => {
    if (rejectMutation.isPending) return;
    setRejectOpen(false);
    setReasonError(null);
  };

  // Derived at render time — never persisted (SLA-03).
  const sla = slaIndicator(item.dueAt, item.slaMinutes);

  return (
    <article className="card group p-4 transition-shadow hover:shadow-md">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <StatusBadge status={item.currentStepKey ?? item.status} size="sm" />
            {sla === 'overdue' && (
              <StatusBadge tone="danger" size="sm">
                Overdue
              </StatusBadge>
            )}
            {sla === 'due-soon' && (
              <StatusBadge tone="warning" size="sm">
                Due soon
              </StatusBadge>
            )}
            <span className="text-[11px] font-medium text-neutral-400" title={fullTimestamp(item.createdAt)}>
              {formatAge(item.createdAt)}
            </span>
          </div>
          {/* Vehicle + job number when the object could be resolved; the raw
              id is the fallback, and stays available as the tooltip. */}
          <p className="mt-1.5 truncate text-sm font-semibold text-charcoal" title={item.objectId}>
            {item.title ?? `#${item.objectId}`}
          </p>
          {item.subtitle && (
            <p className="mt-0.5 truncate text-xs text-neutral-500">{item.subtitle}</p>
          )}
          <p className="mt-0.5 text-xs text-neutral-500">
            {/* A mobile CCR request is raised by the system on their behalf, so
                the object's own requester wins when it records one. */}
            Requested by{' '}
            <span className="font-medium text-neutral-700">
              {item.requestedBy ?? item.initiatorName ?? `User ${item.initiatedBy}`}
            </span>
          </p>
        </div>

        <div className="flex shrink-0 items-center gap-2">
          <Button
            variant="command"
            size="sm"
            onClick={() => setRejectOpen(true)}
            disabled={busy}
          >
            Reject
          </Button>
          <Button
            variant="primary"
            size="sm"
            onClick={() => approveMutation.mutate()}
            loading={approveMutation.isPending}
            disabled={busy}
          >
            Approve
          </Button>
        </div>
      </div>

      {/* Optional approval comment — opt-in to keep the resting card uncluttered. */}
      <div className="mt-3">
        {showComment ? (
          <Textarea
            label="Approval note (optional)"
            value={comment}
            onChange={(e) => setComment(e.target.value)}
            rows={2}
            placeholder="Add an optional note for the record…"
            disabled={busy}
          />
        ) : (
          <button
            type="button"
            onClick={() => setShowComment(true)}
            className="text-xs font-medium text-neutral-500 underline-offset-2 hover:text-[var(--color-primary-dark)] hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-primary)] focus-visible:ring-offset-1 rounded"
          >
            + Add approval note
          </button>
        )}
      </div>

      {/* History disclosure */}
      <div className="mt-3 border-t border-neutral-100 pt-3">
        <button
          type="button"
          onClick={() => setHistoryOpen((v) => !v)}
          aria-expanded={historyOpen}
          className="inline-flex items-center gap-1.5 text-xs font-medium text-neutral-500 transition-colors hover:text-charcoal focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-primary)] focus-visible:ring-offset-1 rounded"
        >
          <svg
            className={`size-3.5 transition-transform ${historyOpen ? 'rotate-90' : ''}`}
            fill="none"
            viewBox="0 0 24 24"
            stroke="currentColor"
            strokeWidth={2}
            aria-hidden
          >
            <path strokeLinecap="round" strokeLinejoin="round" d="M9 5l7 7-7 7" />
          </svg>
          {historyOpen ? 'Hide history' : 'View history'}
        </button>
        {historyOpen && (
          <div className="mt-3">
            <ApprovalHistory instanceId={item.instanceId} enabled={historyOpen} />
          </div>
        )}
      </div>

      {/* Reject reason modal */}
      <Dialog
        isOpen={rejectOpen}
        onClose={closeReject}
        size="sm"
        ariaLabelledBy={`${reasonId}-title`}
        blockBackdropClose
        header={
          <h2 id={`${reasonId}-title`} className="text-base font-semibold text-charcoal">
            Reject request
          </h2>
        }
        footer={
          <div className="flex justify-end gap-2">
            <Button variant="command" size="sm" onClick={closeReject} disabled={rejectMutation.isPending}>
              Cancel
            </Button>
            <Button
              variant="danger"
              size="sm"
              type="submit"
              form={`${reasonId}-form`}
              loading={rejectMutation.isPending}
            >
              Confirm reject
            </Button>
          </div>
        }
      >
        <form id={`${reasonId}-form`} onSubmit={handleRejectSubmit} className="px-6 py-4">
          <p className="mb-3 text-sm text-neutral-600">
            Rejecting <span className="font-medium text-charcoal">{item.title ?? `#${item.objectId}`}</span>. This
            will be returned to{' '}
            <span className="font-medium text-charcoal">
              {item.initiatorName ?? `User ${item.initiatedBy}`}
            </span>
            .
          </p>
          <Textarea
            id={reasonFieldId}
            label="Reason"
            required
            value={reason}
            onChange={(e) => {
              setReason(e.target.value);
              if (reasonError) setReasonError(null);
            }}
            rows={3}
            placeholder="Explain why this is being rejected…"
            error={reasonError ?? undefined}
            aria-invalid={reasonError ? true : undefined}
          />
        </form>
      </Dialog>
    </article>
  );
}
