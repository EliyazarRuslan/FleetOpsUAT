'use client';

// react-doctor-disable-next-line react-doctor/nextjs-missing-metadata -- client component; metadata is defined in ./layout.tsx for this route
import { use, useCallback, useEffect, useState } from 'react';
import RunnerPinGate from '@/components/runner/RunnerPinGate';
import RunnerForm, {
  type RunnerEvent,
  type RunnerJob,
  type RunnerStatus,
} from '@/components/runner/RunnerForm';
import type { ClaimJobPrefill } from '@/components/runner/ClaimForm';
import BreakdownForm, {
  type BreakdownPrefill,
  type ExistingBreakdownSubmissionSummary,
} from '@/components/runner/BreakdownForm';

import { brandLine } from '@/lib/tenant';
type JobType = 'DETAILING' | 'BREAKDOWN';

// Detailing branch payload (unchanged existing shape).
interface DetailingReadyData {
  jobType: 'DETAILING';
  job: RunnerJob & ClaimJobPrefill;
  status: RunnerStatus | null;
  events: RunnerEvent[];
  expiresAt: string;
  existingSubmission: ExistingSubmission | null;
}

// Breakdown branch payload.
interface BreakdownReadyData {
  jobType: 'BREAKDOWN';
  breakdownCase: BreakdownPrefill;
  existingBreakdownSubmission: ExistingBreakdownSubmissionSummary | null;
  expiresAt: string;
  events: RunnerEvent[];
}

type ReadyData = DetailingReadyData | BreakdownReadyData;

type LoadState =
  | { kind: 'loading' }
  | { kind: 'locked' } // 401 — show PIN gate
  | { kind: 'expired'; message: string } // 403 — show expired card
  | { kind: 'error'; message: string } // network/other
  | { kind: 'ready'; data: ReadyData };

interface ExistingSubmission {
  id: number;
  approvalStatus: string;
  rejectionReason: string | null;
  tripAllowanceTotal: number | null;
  submittedAt: string | null;
}

// Raw API response — jobType field may be missing on legacy responses; we
// default to DETAILING to preserve the existing flow. Shape is loose on
// purpose (server is the source of truth) and narrowed below via jobType.
interface RunnerApiRaw {
  jobType?: JobType;
  // Detailing shape
  job?: RunnerJob & ClaimJobPrefill;
  status?: RunnerStatus | null;
  existingSubmission?: ExistingSubmission | null;
  // Breakdown shape
  breakdownCase?: BreakdownPrefill;
  existingBreakdownSubmission?: ExistingBreakdownSubmissionSummary | null;
  // Shared
  events?: RunnerEvent[];
  expiresAt?: string;
}

interface RunnerApiResponse {
  data?: RunnerApiRaw;
  error?: string;
}

export default function RunnerTokenPage({
  params,
}: {
  params: Promise<{ token: string }>;
}) {
  const { token } = use(params);
  const [state, setState] = useState<LoadState>({ kind: 'loading' });

  const load = useCallback(async (): Promise<void> => {
    setState({ kind: 'loading' });
    try {
      const res = await fetch(`/api/runner/${encodeURIComponent(token)}`, {
        method: 'GET',
        cache: 'no-store',
      });

      if (res.status === 401) {
        setState({ kind: 'locked' });
        return;
      }
      if (res.status === 403) {
        const payload = (await res.json().catch(() => ({}))) as RunnerApiResponse;
        setState({
          kind: 'expired',
          message: payload?.error || 'This link has expired or was revoked by dispatch.',
        });
        return;
      }
      if (!res.ok) {
        const payload = (await res.json().catch(() => ({}))) as RunnerApiResponse;
        setState({
          kind: 'error',
          message: payload?.error || `Could not load task (HTTP ${res.status}).`,
        });
        return;
      }

      const payload = (await res.json()) as RunnerApiResponse;
      const raw = payload.data;
      if (!raw) {
        setState({ kind: 'error', message: 'Unexpected response from server.' });
        return;
      }

      // Default to DETAILING so legacy responses continue to work.
      const jobType: JobType = raw.jobType ?? 'DETAILING';

      if (jobType === 'BREAKDOWN') {
        if (!raw.breakdownCase || !raw.expiresAt) {
          setState({ kind: 'error', message: 'Unexpected breakdown payload.' });
          return;
        }
        setState({
          kind: 'ready',
          data: {
            jobType: 'BREAKDOWN',
            breakdownCase: raw.breakdownCase,
            existingBreakdownSubmission:
              raw.existingBreakdownSubmission ?? null,
            expiresAt: raw.expiresAt,
            events: raw.events ?? [],
          },
        });
        return;
      }

      // DETAILING branch
      if (!raw.job || !raw.expiresAt) {
        setState({ kind: 'error', message: 'Unexpected response from server.' });
        return;
      }
      setState({
        kind: 'ready',
        data: {
          jobType: 'DETAILING',
          job: raw.job,
          status: raw.status ?? null,
          events: raw.events ?? [],
          expiresAt: raw.expiresAt,
          existingSubmission: raw.existingSubmission ?? null,
        },
      });
    } catch {
      setState({ kind: 'error', message: 'Network error. Check your connection and try again.' });
    }
  }, [token]);

  useEffect(() => {
    // Initial load + token change: load() is a stable useCallback that
    // resolves async; setState inside is intentional for loading lifecycle.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  }, [load]);

  if (state.kind === 'loading') {
    return <CenteredStatus title="Loading task…" tone="neutral" />;
  }

  if (state.kind === 'locked') {
    return <RunnerPinGate token={token} onVerified={() => void load()} />;
  }

  if (state.kind === 'expired') {
    return (
      <CenteredStatus
        title="Link expired or revoked"
        body={state.message}
        tone="warning"
        cta={{
          label: 'Contact dispatch',
          href: 'tel:+6562220000',
        }}
      />
    );
  }

  if (state.kind === 'error') {
    return (
      <CenteredStatus
        title="Could not open task"
        body={state.message}
        tone="error"
        action={{ label: 'Try again', onClick: () => void load() }}
      />
    );
  }

  if (state.data.jobType === 'BREAKDOWN') {
    return (
      <BreakdownForm
        token={token}
        breakdownCase={state.data.breakdownCase}
        existingSubmission={state.data.existingBreakdownSubmission}
        onSubmitted={() => void load()}
      />
    );
  }

  return (
    <RunnerForm
      token={token}
      job={state.data.job}
      currentStatus={state.data.status}
      events={state.data.events}
      expiresAt={state.data.expiresAt}
      claimPrefill={state.data.job}
      existingSubmission={state.data.existingSubmission}
      onSubmitted={() => void load()}
    />
  );
}

interface CenteredStatusProps {
  title: string;
  body?: string;
  tone: 'neutral' | 'warning' | 'error';
  cta?: { label: string; href: string };
  action?: { label: string; onClick: () => void };
}

function CenteredStatus({ title, body, tone, cta, action }: CenteredStatusProps) {
  const accentClass =
    tone === 'warning'
      ? 'text-[var(--color-primary-dark)]'
      : tone === 'error'
        ? 'text-red-600'
        : 'text-[var(--color-neutral-400)]';

  return (
    <div className="flex min-h-[100dvh] items-center justify-center px-5 py-10 sm:px-8">
      <div className="w-full max-w-sm rounded-2xl border border-black/5 bg-white p-6 text-center shadow-sm sm:p-8">
        <p className={`font-display text-2xs font-bold uppercase tracking-eyebrow ${accentClass}`}>
          {brandLine('Fleet Ops')}
        </p>
        <h1 className="font-display mt-3 text-2xl font-semibold tracking-tight text-[var(--color-neutral-800)] sm:text-3xl">
          {title}
        </h1>
        {body && <p className="mt-3 text-sm leading-relaxed text-neutral-500">{body}</p>}
        {(cta || action) && (
          <div className="mt-6 flex flex-col gap-2">
            {cta && (
              <a
                href={cta.href}
                className="interactive inline-flex h-10 w-full items-center justify-center rounded-lg bg-[var(--color-primary)] px-4 text-sm font-semibold text-black transition-colors hover:bg-[var(--color-primary-dark)]"
              >
                {cta.label}
              </a>
            )}
            {action && (
              <button
                type="button"
                onClick={action.onClick}
                className="interactive inline-flex h-10 w-full items-center justify-center rounded-lg border border-neutral-200 bg-white px-4 text-sm font-medium text-neutral-700 hover:bg-neutral-50"
              >
                {action.label}
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
