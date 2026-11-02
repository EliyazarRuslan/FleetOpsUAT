'use client';

import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { RUNNER_STATUS_LABEL, type RunnerStatus } from '@/lib/runnerHelpers';

interface TimelineEvent {
  // API contract from /api/runner/tokens returns snake→camel mapped rows.
  eventType: string;
  createdAt: string;
  status?: RunnerStatus | null;
  remarks?: string | null;
  photoUrl?: string | null;
}

interface RunnerToken {
  token: string;
  runnerName: string | null;
  runnerPhone: string | null;
  createdAt: string;
  expiresAt: string | null;
  revokedAt: string | null;
  submissions: number;
  currentStatus: RunnerStatus | null;
  events: TimelineEvent[];
}

interface TokensResponse {
  success: boolean;
  data?: RunnerToken[];
  error?: string;
}

interface Props {
  jobId: string;
}

/**
 * Manager-side progress feed. Subscribes to the `runner-tokens` query
 * that Track Echo invalidates when a `runner:update` socket event fires.
 * Also polls every 15s + on focus as a safety net.
 */
export default function RunnerTimeline({ jobId }: Props) {
  const { data: queryData, isLoading, isError, refetch } = useQuery<TokensResponse>({
    queryKey: ['runner-tokens', jobId],
    queryFn: async () => {
      const res = await fetch(`/api/runner/tokens?jobId=${encodeURIComponent(jobId)}`);
      if (!res.ok) throw new Error('Failed to load CCR/SRT tokens');
      return res.json();
    },
    refetchOnWindowFocus: true,
    refetchInterval: 15_000,
    staleTime: 5_000,
  });

  if (isLoading) {
    return <SkeletonRow />;
  }

  if (isError) {
    return (
      <div className="rounded-lg border border-[var(--color-gb-alert)]/30 bg-[var(--color-gb-alert-soft)] px-3 py-2 text-xs text-[var(--status-danger-fg)]">
        Could not load runner timeline.
        <button
          type="button"
          onClick={() => refetch()}
          className="interactive ml-2 rounded-sm border border-[var(--color-gb-alert)]/40 bg-surface-raised px-1.5 py-0.5 font-semibold text-[var(--status-danger-fg)] hover:bg-surface-raised/80"
        >
          Retry
        </button>
      </div>
    );
  }

  const tokens = queryData?.data ?? [];
  if (tokens.length === 0) {
    return <EmptyState />;
  }

  // Newest first for operator scanning. Live links stay visible; dead ones
  // (revoked/expired) collapse behind one toggle so the feed stays short.
  const sorted = tokens.toSorted(
    (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(),
  );
  const active = sorted.filter((t) => !t.revokedAt && !isExpired(t.expiresAt));
  const inactive = sorted.filter((t) => t.revokedAt || isExpired(t.expiresAt));

  return (
    <div className="divide-y divide-neutral-100 rounded-lg border border-neutral-200 bg-surface-raised">
      {active.map((t) => (
        <TokenRow key={t.token} token={t} active />
      ))}
      {active.length === 0 && inactive.length > 0 && (
        <p className="px-3 py-2 text-2xs italic text-neutral-400">No live CCR/SRT link — all previous links expired or were revoked.</p>
      )}
      {inactive.length > 0 && <InactiveGroup tokens={inactive} />}
    </div>
  );
}

/** Dead links (revoked/expired) — one dimmed disclosure row, closed by default. */
function InactiveGroup({ tokens }: { tokens: RunnerToken[] }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        className="interactive flex w-full items-center gap-2 px-3 py-1.5 text-left text-2xs font-semibold text-neutral-400 hover:bg-neutral-50 hover:text-neutral-600"
      >
        <svg aria-hidden className={`size-3 transition-transform ${open ? 'rotate-90' : ''}`} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
          <path strokeLinecap="round" strokeLinejoin="round" d="M9 5l7 7-7 7" />
        </svg>
        {tokens.length} inactive link{tokens.length > 1 ? 's' : ''} (expired / revoked)
      </button>
      {open && tokens.map((t) => <TokenRow key={t.token} token={t} active={false} />)}
    </>
  );
}

function EmptyState() {
  return (
    <div className="rounded-lg border border-dashed border-neutral-200 bg-neutral-50 px-4 py-6 text-center">
      <p className="font-display text-sm font-semibold text-neutral-500">No CCR/SRT links sent yet</p>
      <p className="mt-1 text-2xs text-neutral-400">
        Press Assign to CCR beside a workshop entry to hand this job to a runner.
      </p>
    </div>
  );
}

function SkeletonRow() {
  return (
    <div className="rounded-lg border border-neutral-200 bg-neutral-50/60 px-4 py-3">
      <div className="h-3 w-40 animate-pulse rounded bg-neutral-200" />
      <div className="mt-2 h-2.5 w-24 animate-pulse rounded bg-neutral-200/80" />
    </div>
  );
}

/**
 * One CCR/SRT link — a single scannable line:
 *   [status dot] Name · phone   summary (latest event · when)   [pill] [chevron]
 * Expanding reveals the full event timeline + link metadata.
 */
function TokenRow({ token, active }: { token: RunnerToken; active: boolean }) {
  const [open, setOpen] = useState(false);
  const status = token.currentStatus;
  const events = (token.events ?? []).toSorted(
    (a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime(),
  );
  const latestEvent = events[events.length - 1];
  const summary = latestEvent
    ? `${eventLabel(latestEvent)} · ${formatRelative(latestEvent.createdAt)}`
    : `sent ${formatRelative(token.createdAt)} · awaiting check-in`;

  const bodyId = `runner-row-body-${token.token}`;

  return (
    <div className={active ? '' : 'opacity-60'}>
      <button
        type="button"
        aria-controls={bodyId}
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
        className="interactive flex w-full items-center gap-2 px-3 py-2 text-left hover:bg-neutral-50"
      >
        <span aria-hidden className={`size-2 shrink-0 rounded-full ${dotTone(status, active)}`} />
        <span className="min-w-0 flex-1 truncate">
          <span className="text-sm font-semibold tracking-tight text-ink">
            {token.runnerName || 'Unnamed runner'}
          </span>
          {token.runnerPhone && (
            <span className="ml-1.5 font-mono text-2xs text-neutral-400">{token.runnerPhone}</span>
          )}
          <span className="ml-2 hidden text-2xs text-neutral-500 sm:inline">{summary}</span>
        </span>
        {token.revokedAt && (
          <span className="shrink-0 rounded-sm bg-[var(--color-gb-alert-soft)] px-1.5 py-0.5 text-3xs font-semibold uppercase tracking-label text-[var(--status-danger-fg)]">
            Revoked
          </span>
        )}
        <StatusPill status={status} active={active} />
        <svg
          aria-hidden
          className={`size-3.5 shrink-0 text-neutral-400 transition-transform ${open ? 'rotate-180' : ''}`}
          fill="none"
          viewBox="0 0 24 24"
          stroke="currentColor"
          strokeWidth={2}
        >
          <path strokeLinecap="round" strokeLinejoin="round" d="M19.5 8.25l-7.5 7.5-7.5-7.5" />
        </svg>
      </button>

      {open && (
        <section id={bodyId} className="border-t border-neutral-100 bg-neutral-50/40">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2 text-2xs text-neutral-500">
            <MetaPill label="Created">{formatRelative(token.createdAt)}</MetaPill>
            {token.expiresAt && (
              <MetaPill label={isExpired(token.expiresAt) ? 'Expired' : 'Expires'}>
                {formatRelative(token.expiresAt)}
              </MetaPill>
            )}
            <MetaPill label="Updates">{token.submissions}</MetaPill>
          </div>
          {events.length > 0 ? (
            <ol className="relative space-y-2 border-t border-neutral-100 p-3 pl-8">
              <span aria-hidden="true" className="absolute left-4 top-3 bottom-3 w-px bg-neutral-200" />
              {events.map((ev) => (
                <TimelineRow key={`${ev.eventType}-${ev.createdAt}`} event={ev} />
              ))}
            </ol>
          ) : (
            <div className="border-t border-neutral-100 p-3 text-2xs italic text-neutral-400">
              Awaiting runner check-in…
            </div>
          )}
        </section>
      )}
    </div>
  );
}

/** Status dot for the one-line row — same palette as the pills. */
function dotTone(status: RunnerStatus | null, active: boolean): string {
  if (!active) return 'bg-neutral-300';
  if (!status) return 'bg-amber-400';
  const map: Record<RunnerStatus, string> = {
    TO_START: 'bg-neutral-400',
    EN_ROUTE: 'bg-sky-500',
    IN_PROGRESS: 'bg-sky-500',
    PICKED_UP: 'bg-amber-500',
    DELIVERED: 'bg-emerald-500',
    ISSUE: 'bg-[var(--color-gb-alert)]',
  };
  return map[status];
}

function MetaPill({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <span className="inline-flex items-baseline gap-1">
      <span className="font-semibold uppercase tracking-label text-neutral-400">{label}</span>
      <span className="font-mono text-neutral-600">{children}</span>
    </span>
  );
}

function StatusPill({ status, active }: { status: RunnerStatus | null; active: boolean }) {
  if (!active) {
    return (
      <span className="rounded-full bg-neutral-200 px-2 py-0.5 text-3xs font-bold uppercase tracking-label text-neutral-600">
        Inactive
      </span>
    );
  }
  if (!status) {
    return (
      <span className="rounded-full bg-neutral-100 px-2 py-0.5 text-3xs font-bold uppercase tracking-label text-neutral-500">
        Pending
      </span>
    );
  }
  const tone = RUNNER_STATUS_TONE[status];
  return (
    <span
      className={`rounded-full px-2 py-0.5 text-3xs font-bold uppercase tracking-label ${tone}`}
    >
      {RUNNER_STATUS_LABEL[status]}
    </span>
  );
}

// Named RUNNER_STATUS_TONE (not STATUS_TONE) so it cannot shadow the central
// command-center STATUS_TONE map with conflicting values.
const RUNNER_STATUS_TONE: Record<RunnerStatus, string> = {
  TO_START: 'bg-neutral-100 text-neutral-700',
  EN_ROUTE: 'bg-[var(--status-info-bg)] text-[var(--status-info-fg)]',
  IN_PROGRESS: 'bg-[var(--status-info-bg)] text-[var(--status-info-fg)]',
  PICKED_UP: 'bg-[var(--status-warning-bg)] text-[var(--status-warning-fg)]',
  DELIVERED: 'bg-[var(--status-success-bg)] text-[var(--status-success-fg)]',
  ISSUE: 'bg-[var(--status-danger-bg)] text-[var(--status-danger-fg)]',
};

function TimelineRow({ event }: { event: TimelineEvent }) {
  const label = eventLabel(event);
  return (
    <li className="relative text-xs">
      <span
        aria-hidden="true"
        className="absolute -left-[1.05rem] top-1.5 size-2 rounded-full bg-[var(--color-primary)] ring-2 ring-surface-raised"
      />
      <div className="flex flex-wrap items-baseline gap-x-2">
        <span className="font-semibold text-ink">{label}</span>
        {event.remarks && <span className="text-neutral-500">· {event.remarks}</span>}
      </div>
      <p className="font-mono text-3xs uppercase tracking-label text-neutral-400">
        {formatRelative(event.createdAt)} · {formatAbsolute(event.createdAt)}
      </p>
    </li>
  );
}

function eventLabel(event: TimelineEvent): string {
  switch (event.eventType) {
    case 'VIEWED':
      return 'Link opened';
    case 'VERIFIED':
      return 'PIN verified';
    case 'STATUS_CHANGE':
      return event.status
        ? `Status → ${RUNNER_STATUS_LABEL[event.status] ?? event.status}`
        : 'Status updated';
    case 'NOTE':
      return 'Note added';
    case 'REVOKED':
      return 'Link revoked';
    case 'MOBILE_DISPATCHED':
      return 'Dispatched to mobile';
    case 'MOBILE_ACK':
      return 'CCR opened the job';
    case 'MOBILE_STARTED':
      return 'Job started';
    case 'MOBILE_COLLECTED':
      return 'Vehicle collected';
    case 'MOBILE_RETURNED':
      return 'Vehicle returned';
    case 'REPORT_SUBMITTED':
      return 'Detailing report submitted';
    case 'MOBILE_COMPLETED':
      return 'Mobile job completed';
    case 'MOBILE_CANCELLED':
      return 'Mobile dispatch cancelled';
    default:
      return event.eventType.replace(/_/g, ' ').toLowerCase();
  }
}

function isExpired(iso: string | null | undefined): boolean {
  if (!iso) return false;
  return new Date(iso).getTime() < Date.now();
}

function formatAbsolute(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleString('en-SG', {
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
    timeZone: 'Asia/Singapore',
  });
}

// Hoisted at module scope so the formatter is constructed once.
const RELATIVE_TIME_FORMATTER = new Intl.RelativeTimeFormat('en', { numeric: 'auto' });

const RELATIVE_UNITS: ReadonlyArray<{ limit: number; divisor: number; unit: Intl.RelativeTimeFormatUnit }> = [
  { limit: 60_000, divisor: 1_000, unit: 'second' },
  { limit: 3_600_000, divisor: 60_000, unit: 'minute' },
  { limit: 86_400_000, divisor: 3_600_000, unit: 'hour' },
  { limit: 604_800_000, divisor: 86_400_000, unit: 'day' },
  { limit: 2_629_800_000, divisor: 604_800_000, unit: 'week' },
  { limit: Infinity, divisor: 2_629_800_000, unit: 'month' },
];

function formatRelative(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const diffMs = d.getTime() - Date.now();
  const abs = Math.abs(diffMs);
  const entry = RELATIVE_UNITS.find((u) => abs < u.limit);
  if (!entry) return '';
  return RELATIVE_TIME_FORMATTER.format(Math.round(diffMs / entry.divisor), entry.unit);
}
