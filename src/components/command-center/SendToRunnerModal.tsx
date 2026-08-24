'use client';

import { useLockBodyScroll } from '@/hooks/useLockBodyScroll';
import { useFocusTrap } from '@/hooks/useFocusTrap';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { createPortal } from 'react-dom';
import { toast } from '@/components/ui/Toast';

interface Props {
  jobId: string;
  vehicleNumber: string | null;
  /** BREAKDOWN switches the handoff to the Recovery mobile app: the roster
   *  narrows to SRT-role users, labels read "SRT", and the runner link is
   *  minted against the job's breakdown case. Default DETAILING. */
  jobType?: 'DETAILING' | 'BREAKDOWN';
  defaultName?: string | null;
  defaultPhone?: string | null;
  defaultTimeSlot?: string | null;
  defaultAddress?: string | null;
  company?: string | null;
  jobScope?: string | null;
  onAssigned?: (runnerName: string, runnerEmail: string | null) => void;
  onClose: () => void;
}

interface LinkResponse {
  success: boolean;
  data?: { token: string; url: string; jobRef?: string };
  error?: string;
}

interface PickupRunner {
  id: number;
  name: string;
  phone: string | null;
  email: string | null;
}

interface RunnersResponse {
  success: boolean;
  data?: PickupRunner[];
}

/**
 * Modal that creates a one-time runner link and opens a pre-filled
 * WhatsApp handoff message. Mirrors the portal/backdrop pattern used in
 * PromoteModal (see src/components/command-center/PromoteModal.tsx).
 */
export default function SendToRunnerModal({
  jobId,
  vehicleNumber,
  jobType = 'DETAILING',
  defaultName,
  defaultPhone,
  defaultTimeSlot,
  defaultAddress,
  company,
  jobScope,
  onAssigned,
  onClose,
}: Props) {
  useLockBodyScroll();
  // react-doctor-disable-next-line react-doctor/prefer-useReducer -- modal form with independent slices (runner fields, link gen, UI); reducer would not improve cohesion
  const [runnerName, setRunnerName] = useState<string>(defaultName ?? '');
  const [runnerPhone, setRunnerPhone] = useState<string>(defaultPhone ?? '');
  // Web users.id of the picked CCR/SRT — sent so the server can scope the job
  // to that person in the mobile webapp. null when the name is free-typed.
  const [runnerUserId, setRunnerUserId] = useState<number | null>(null);
  // Email of the picked CCR/SRT — the stable pair↔mobile-user identity key
  // written back onto the workshop pair. null when the name is free-typed.
  const [runnerEmail, setRunnerEmail] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string>('');
  // react-doctor-disable-next-line react-doctor/rerender-state-only-in-handlers -- mounted IS read in render: `if (!mounted) return null` SSR-safe portal gate
  const [mounted, setMounted] = useState(false);
  const overlayRef = useRef<HTMLDivElement>(null);
  // Trap activates on `mounted` — the portal renders null until then. Escape
  // is ignored while a send is in flight.
  useFocusTrap(mounted, overlayRef, {
    onEscape: () => {
      if (!submitting) onClose();
    },
  });

  // react-doctor-disable-next-line react-doctor/rendering-hydration-no-flicker -- SSR portal gate: first client render must match the server's null before the portal mounts
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- pre-existing pattern; flagged after react-hooks plugin bump
    setMounted(true); // react-doctor-disable-line react-doctor/no-initialize-state -- SSR-safe portal gate; lazy init would mismatch hydration
  }, []);

  // Breakdown handoffs go to the SRT crew only; detailing keeps the full
  // CCR/SRT roster. Drives the roster filter and every label below.
  const isBreakdown = jobType === 'BREAKDOWN';
  const crewLabel = isBreakdown ? 'SRT' : 'CCR/SRT';

  // Non-blocking roster fetch (mirrors SendToBreakdownRunnerModal): the
  // dropdown simply stays empty if the list cannot load.
  const { data: runnersData } = useQuery<RunnersResponse>({
    queryKey: ['pickup-runners', isBreakdown ? 'srt' : 'all'],
    queryFn: async () => {
      const res = await fetch(`/api/settings/pickup-runners${isBreakdown ? '?role=srt' : ''}`);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return res.json() as Promise<RunnersResponse>;
    },
    staleTime: 60_000,
  });
  const runners = useMemo<PickupRunner[]>(
    () =>
      runnersData?.success && Array.isArray(runnersData.data) ? runnersData.data : [],
    [runnersData],
  );

  // One-shot autofill once the roster resolves (adjust-state-during-render,
  // React's documented prefill pattern — see breakdown/[id]/page.tsx): if the
  // prefilled runnerName matches a fetched runner (case-insensitive) and the
  // phone field is still empty, auto-fill the phone from that runner.
  const [autoFilled, setAutoFilled] = useState(false);
  if (!autoFilled && runners.length > 0) {
    setAutoFilled(true);
    const trimmedName = runnerName.trim().toLowerCase();
    if (trimmedName) {
      const match = runners.find((r) => r.name.trim().toLowerCase() === trimmedName);
      if (match) {
        setRunnerUserId(match.id);
        setRunnerEmail(match.email ?? null);
        if (match.phone && !runnerPhone.trim()) setRunnerPhone(match.phone);
      }
    }
  }

  const nameValid = runnerName.trim().length > 0;
  const canSubmit = nameValid && !submitting;

  async function handleSubmit() {
    if (!canSubmit) return;
    setSubmitting(true);
    setError('');
    try {
      const res = await fetch('/api/runner/link', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          jobId,
          jobType,
          runnerName: runnerName.trim(),
          runnerPhone: runnerPhone.trim(),
          ...(runnerUserId ? { runnerUserId } : {}),
        }),
      });
      if (!res.ok) {
        const errBody: LinkResponse = await res.json().catch(() => ({ success: false }));
        throw new Error(errBody.error || 'Could not create runner link');
      }
      const json: LinkResponse = await res.json().catch(() => ({ success: false }));
      if (!json.success || !json.data) {
        throw new Error(json.error || 'Could not create runner link');
      }

      const { url, jobRef } = json.data;
      const lines = [
        `GOLDBELL CAR RENTAL - JOB ${jobRef ?? ''}`.trim(),
        '',
        `Vehicle: ${vehicleNumber ?? '—'}`,
        `Time: ${defaultTimeSlot ?? '—'}`,
        `Address: ${defaultAddress ?? '—'}`,
        `Customer: ${company ?? '—'}`,
        `Job: ${jobScope ?? '—'}`,
        '',
        `Open task: ${url}`,
        '(Expires in 48h)',
      ];
      const message = lines.join('\n');
      // No phone in the wa.me URL: WhatsApp opens its chat picker so the
      // user can choose the group (or person) to share with.
      const waUrl = `https://wa.me/?text=${encodeURIComponent(message)}`;
      // Use a new tab so the CC stays open.
      window.open(waUrl, '_blank', 'noopener,noreferrer');

      toast.success(`Link sent to ${runnerName.trim()}`);
      onAssigned?.(runnerName.trim(), runnerEmail);
      onClose();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to send runner link';
      setError(msg);
      toast.error(msg);
    } finally {
      setSubmitting(false);
    }
  }

  if (!mounted) return null;

  const modal = (
    <div
      ref={overlayRef}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4 animate-fade-in backdrop-blur-sm"
      onClick={() => (submitting ? undefined : onClose())}
      // react-doctor-disable-next-line react-doctor/prefer-html-dialog -- fires success/error toasts on send that a top-layer native <dialog> would occlude; keeps the z-50 custom-overlay stacking and animate-fade-in/scale-in entry used elsewhere; matches the suppressed Dialog primitive's top-layer vs z-index layering rationale
      role="dialog"
      aria-modal="true"
      aria-labelledby="send-runner-title"
    >
      <div
        className="max-h-[90vh] overflow-y-auto overscroll-contain w-full max-w-md rounded-xl border border-neutral-200 bg-white shadow-2xl animate-scale-in"
        onClick={(e) => e.stopPropagation()}
        onKeyDown={(e) => e.stopPropagation()}
        role="document"
      >
        <div className="border-b-[3px] border-[var(--color-primary)] bg-[var(--color-band-bg)] px-5 py-4 text-[var(--color-band-fg)]">
          <p className="font-display text-xs font-bold uppercase tracking-eyebrow text-[var(--color-primary)]">
            Send to {crewLabel}
          </p>
          <h2 id="send-runner-title" className="font-display mt-1 text-xl font-semibold tracking-tight">
            {vehicleNumber || 'Job'}
          </h2>
        </div>

        <div className="space-y-4 p-5">
          <div>
            <label className="label-section mb-1 block text-[var(--color-gb-ink-soft)]" htmlFor="runner-name">
              {crewLabel} Name
            </label>
            <select
              id="runner-name"
              value={runnerName}
              onChange={(e) => {
                const name = e.target.value;
                setRunnerName(name);
                const match = runners.find((r) => r.name === name);
                setRunnerUserId(match?.id ?? null);
                setRunnerEmail(match?.email ?? null);
                if (match?.phone) setRunnerPhone(match.phone);
              }}
              className="interactive h-10 w-full rounded-md border border-neutral-200 bg-white px-3 text-sm text-charcoal outline-none focus:border-[var(--color-primary)]"
              disabled={submitting}
            >
              <option value="">(select)</option>
              {runnerName && !runners.some((r) => r.name === runnerName) && (
                <option value={runnerName}>{runnerName}</option>
              )}
              {runners.map((r) => (
                <option key={r.id} value={r.name}>
                  {r.name}
                </option>
              ))}
            </select>
          </div>

          {error && (
            <div className="rounded-md border border-[var(--color-gb-alert)]/30 bg-[var(--color-gb-alert-soft)] px-3 py-2 text-xs text-[var(--color-gb-alert)]">
              {error}
            </div>
          )}

          <div className="flex justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={onClose}
              disabled={submitting}
              aria-label={`Cancel sending ${crewLabel} link for ${vehicleNumber || 'job'}`}
              className="interactive rounded-md border border-neutral-200 bg-white px-3 py-1.5 text-xs font-semibold text-neutral-600 hover:bg-neutral-50 disabled:opacity-40"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={handleSubmit}
              disabled={!canSubmit}
              aria-label={`Send ${crewLabel} link for ${vehicleNumber || 'job'} via WhatsApp`}
              className="interactive inline-flex items-center gap-2 rounded-md bg-[var(--color-primary)] px-4 py-1.5 text-xs font-bold text-black hover:bg-[var(--color-primary-dark)] disabled:opacity-40"
            >
              <svg className="size-3.5" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                <path d="M12 2C6.48 2 2 6.48 2 12c0 1.76.46 3.42 1.27 4.86L2 22l5.26-1.38A9.96 9.96 0 0012 22c5.52 0 10-4.48 10-10S17.52 2 12 2zm5.42 14.18c-.23.66-1.36 1.27-1.9 1.33-.5.07-1.12.1-1.81-.12-.42-.13-.96-.32-1.65-.62-2.91-1.26-4.81-4.19-4.95-4.38-.15-.19-1.18-1.58-1.18-3.01 0-1.43.75-2.13 1.02-2.42.26-.29.58-.36.78-.36h.56c.18 0 .43-.07.67.52.24.58.82 2.01.9 2.16.07.15.12.32.02.52-.1.19-.15.31-.29.48-.14.17-.31.38-.44.51-.14.14-.29.29-.12.57.17.29.73 1.21 1.58 1.95 1.08.95 2 1.25 2.29 1.39.29.14.46.12.64-.07.19-.19.74-.85.94-1.15.19-.29.39-.24.64-.15.26.1 1.68.79 1.97.94.29.14.48.22.55.34.07.12.07.69-.16 1.35z" />
              </svg>
              {submitting ? 'Sending…' : 'Send via WhatsApp'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );

  return createPortal(modal, document.body);
}
