'use client';

import { useQuery } from '@tanstack/react-query';

interface JourneyEvent {
  at: string | null;
  kind: string;
  label: string;
  detail?: string;
}

const KIND_DOT: Record<string, string> = {
  CREATED: 'bg-neutral-400',
  CARRY_FORWARD: 'bg-amber-500',
  REPL_REJECTED: 'bg-amber-600',
  MANUAL: 'bg-sky-500',
  PROMOTE: 'bg-sky-500',
  ATTENDED: 'bg-emerald-500',
  READY_RETURN: 'bg-[var(--color-primary)]',
  COMPLETED: 'bg-emerald-600',
};

function fmtAt(iso: string | null): string {
  if (!iso) return '';
  try {
    return new Date(iso).toLocaleString('en-SG', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Singapore' });
  } catch {
    return '';
  }
}

/**
 * Job Journey — vertical timeline of everything that happened to a job:
 * created → scheduled → carried forward (with dates) → attended → returned.
 * Fetched lazily when the expanded card renders it.
 */
export default function JobJourneyTimeline({ jobId }: { jobId: string }) {
  const { data, isLoading } = useQuery<{ success: boolean; data?: { events: JourneyEvent[] } }>({
    queryKey: ['job-journey', jobId],
    queryFn: async () => {
      const res = await fetch(`/api/detailing/journey?id=${encodeURIComponent(jobId)}`);
      if (!res.ok) throw new Error('Failed to load job journey');
      return res.json();
    },
    staleTime: 30_000,
  });

  const events = data?.data?.events ?? [];

  if (isLoading) return <p className="text-xs text-neutral-400">Loading journey…</p>;
  if (events.length === 0) return <p className="text-xs text-neutral-400">No history yet.</p>;

  return (
    <ol className="relative ml-1.5 space-y-3 border-l border-neutral-200 pl-4">
      {events.map((e) => (
        <li key={`${e.kind}-${e.at ?? 'na'}-${e.label}`} className="relative">
          <span
            className={`absolute -left-[21px] top-1 size-2.5 rounded-full ring-2 ring-white ${KIND_DOT[e.kind] ?? 'bg-neutral-300'}`}
            aria-hidden
          />
          <p className="text-xs font-semibold leading-snug text-charcoal">{e.label}</p>
          <p className="text-[11px] text-neutral-400">
            {fmtAt(e.at)}
            {e.detail ? ` · ${e.detail}` : ''}
          </p>
        </li>
      ))}
    </ol>
  );
}
