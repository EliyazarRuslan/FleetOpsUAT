'use client';

import { useQuery } from '@tanstack/react-query';
import { useRef } from 'react';

interface HistoryEvent {
  at: string;
  kind: string;
  label: string;
  detail: string | null;
  actor: string | null;
}

const KIND_DOT: Record<string, string> = {
  JOB_CREATED: 'bg-[var(--color-primary)]',
  SCOPE_REMOVED: 'bg-red-400',
  CCR_REASSIGNED: 'bg-amber-400',
  MARKED_FAILED: 'bg-red-500',
  STATUS: 'bg-emerald-500',
  MOVE: 'bg-sky-400',
  UPDATE: 'bg-neutral-300',
};

/** Full per-job history: who created the job, reasoned actions (with
 *  comments), status updates and schedule moves — oldest first, so the
 *  timeline reads top→bottom with the latest entry at the bottom. */
export default function JobHistoryModal({ jobId, vehicleNumber, onClose }: { jobId: string; vehicleNumber?: string | null; onClose: () => void }) {
  const backdropRef = useRef<HTMLDivElement>(null);

  const { data, isLoading } = useQuery<{ success: boolean; data: HistoryEvent[] }>({
    queryKey: ['job-history', jobId],
    queryFn: async () => {
      const res = await fetch(`/api/detailing/history?id=${encodeURIComponent(jobId)}`);
      if (!res.ok) throw new Error('Failed to load history');
      return res.json();
    },
  });
  const events = data?.data ?? [];

  return (
    <div
      ref={backdropRef}
      className="fixed inset-0 z-[60] flex items-center justify-center bg-black/40 p-4"
      onClick={(e) => { if (e.target === backdropRef.current) onClose(); }}
      onKeyDown={(e) => { if (e.key === 'Escape') onClose(); }}
      // react-doctor-disable-next-line react-doctor/prefer-html-dialog -- mirrors the job modals' custom overlay (backdrop-click close + tuned scroll container); matches CreateJobModal's suppressed overlay rationale
      role="dialog"
      aria-modal="true"
      aria-label={`Job history${vehicleNumber ? ` for ${vehicleNumber}` : ''}`}
    >
      <div className="flex max-h-[80vh] w-full max-w-lg flex-col overflow-hidden rounded-xl bg-white shadow-2xl animate-fade-in">
        <div className="flex items-center justify-between border-b border-neutral-100 px-5 py-3">
          <h3 className="text-sm font-semibold text-charcoal">
            History{vehicleNumber ? ` — ${vehicleNumber}` : ''}
          </h3>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="interactive flex size-8 items-center justify-center rounded-lg text-neutral-400 hover:bg-neutral-100"
          >
            <svg className="size-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
            </svg>
          </button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">
          {isLoading && <p className="py-6 text-center text-xs text-neutral-400">Loading history…</p>}
          {!isLoading && events.length === 0 && (
            <p className="py-6 text-center text-xs italic text-neutral-400">No history recorded for this job yet.</p>
          )}
          <ol className="space-y-0">
            {events.map((e, i) => (
              <li key={`${e.at}-${e.kind}-${i}`} className="relative flex gap-3 pb-4 last:pb-0"> {/* react-doctor-disable-line react-doctor/no-array-index-as-key -- read-only snapshot refetched whole; same-second audit rows share at+kind, index disambiguates */}
                <span className="flex flex-col items-center">
                  <span className={`mt-1 size-2 shrink-0 rounded-full ${KIND_DOT[e.kind] ?? 'bg-neutral-300'}`} aria-hidden />
                  {i < events.length - 1 && <span className="w-px flex-1 bg-neutral-200" aria-hidden />}
                </span>
                <div className="min-w-0 flex-1">
                  <p className="text-xs font-semibold text-charcoal">{e.label}</p>
                  {e.detail && <p className="mt-0.5 text-xs text-neutral-600">{e.detail}</p>}
                  <p className="mt-0.5 text-[11px] text-neutral-400">
                    {new Date(e.at).toLocaleString('en-SG', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Singapore' })}
                    {e.actor ? ` · ${e.actor}` : ''}
                  </p>
                </div>
              </li>
            ))}
          </ol>
        </div>
      </div>
    </div>
  );
}
