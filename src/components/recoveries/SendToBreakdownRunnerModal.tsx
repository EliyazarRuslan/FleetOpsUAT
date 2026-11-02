'use client';

import { useLockBodyScroll } from '@/hooks/useLockBodyScroll';
import { useFocusTrap } from '@/hooks/useFocusTrap';
import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useQuery } from '@tanstack/react-query';
import { toast } from '@/components/ui/Toast';
import { normalizePhone } from '@/lib/runnerHelpers';

interface Props {
  breakdownCaseId: number | string;
  vehicleNumber: string | null;
  customerName: string | null;
  severity: string | null;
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
  phone?: string | null;
}

interface PickupRunnersResponse {
  success: boolean;
  data?: PickupRunner[];
  error?: string;
}

/**
 * Modal that creates a one-time CCR/SRT link for a BREAKDOWN case and opens a
 * pre-filled WhatsApp handoff message (no recipient — WhatsApp's chat picker
 * lets the dispatcher choose a person or group). Mirrors
 * `src/components/command-center/SendToRunnerModal.tsx` (detailing flow).
 *
 * The critical difference: we send `jobType: 'BREAKDOWN'` so the backend issues
 * a CRBDxxxxx jobRef and the runner page renders the BreakdownForm. PIN has
 * been phased out — the token alone verifies the link.
 */
export default function SendToBreakdownRunnerModal({
  breakdownCaseId,
  vehicleNumber,
  customerName,
  severity,
  onClose,
}: Props) {
  useLockBodyScroll();
  // react-doctor-disable-next-line react-doctor/prefer-useReducer -- modal form with independent slices (runner fields, link, UI flags); reducer would not improve cohesion
  const [runnerName, setRunnerName] = useState<string>('');
  const [runnerPhone, setRunnerPhone] = useState<string>('');
  // Web users.id of the picked CCR/SRT — scopes the breakdown to them in the
  // mobile webapp (fc_mobile_dispatches). null when free-typed. Held in a ref,
  // not state: it is only written in the select handler and read at submit,
  // never during render, so it needs no re-render.
  const runnerUserIdRef = useRef<number | null>(null);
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
    setMounted(true); // react-doctor-disable-line react-doctor/no-initialize-state -- SSR-safe portal gate; mounted IS read in render (`if (!mounted) return null`); a lazy useState initializer would evaluate true on the client but false on the server and mismatch hydration
  }, []);

  const { data: runnersData, isLoading: runnersLoading } = useQuery<PickupRunnersResponse>({
    queryKey: ['pickup-runners'],
    queryFn: async () => {
      const res = await fetch('/api/settings/pickup-runners');
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return res.json();
    },
    staleTime: 60_000,
  });
  const runners = runnersData?.data ?? [];

  function handleRunnerSelect(name: string) {
    setRunnerName(name);
    const runner = runners.find((r) => r.name === name);
    runnerUserIdRef.current = runner?.id ?? null;
    if (runner?.phone) setRunnerPhone(runner.phone);
  }

  const phoneDigits = useMemo(() => normalizePhone(runnerPhone), [runnerPhone]);
  const nameValid = runnerName.trim().length > 0;
  const phoneValid = phoneDigits.length >= 8;
  const canSubmit = nameValid && phoneValid && !submitting;

  async function handleSubmit() {
    if (!canSubmit) return;
    setSubmitting(true);
    setError('');
    try {
      const res = await fetch('/api/runner/link', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          jobType: 'BREAKDOWN',
          jobId: String(breakdownCaseId),
          runnerName: runnerName.trim(),
          runnerPhone: runnerPhone.trim(),
          ...(runnerUserIdRef.current ? { runnerUserId: runnerUserIdRef.current } : {}),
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
        `GOLDBELL CAR RENTAL — URGENT · BREAKDOWN & RECOVERY ${jobRef ?? ''}`.trim(),
        '',
        `Vehicle: ${vehicleNumber ?? '—'}`,
        `Customer: ${customerName ?? '—'}`,
        `Severity: ${severity ?? '—'}`,
        '',
        `Open task: ${url}`,
        '(Expires in 48h)',
      ];
      const message = lines.join('\n');
      // No recipient phone — opens WhatsApp's chat picker so the dispatcher
      // can send to a person OR a group.
      const waUrl = `https://wa.me/?text=${encodeURIComponent(message)}`;
      window.open(waUrl, '_blank', 'noopener,noreferrer');

      toast.success(`Breakdown link sent to ${runnerName.trim()}`);
      onClose();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to send CCR/SRT link';
      setError(msg);
      toast.error(msg);
    } finally {
      setSubmitting(false);
    }
  }

  if (!mounted) return null;

  const modal = (
    // react-doctor-disable-next-line react-doctor/click-events-have-key-events -- backdrop click-to-close is a pointer convenience; the keyboard equivalent is Escape, handled by the focus trap's onEscape above, and focus stays trapped inside the dialog panel
    <div
      ref={overlayRef}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4 animate-fade-in backdrop-blur-sm"
      onClick={() => (submitting ? undefined : onClose())}
      // react-doctor-disable-next-line react-doctor/prefer-html-dialog -- fires toast.success/error (z-[70] portal) on link send that a top-layer native <dialog> shown via showModal() would occlude; preserves backdrop-click close, animate-fade-in/scale-in, and z-50 overlay stacking per the documented Dialog primitive rationale
      role="dialog"
      aria-modal="true"
      aria-labelledby="send-breakdown-runner-title"
    >
      <div
        className="max-h-[90vh] overflow-y-auto overscroll-contain w-full max-w-md rounded-xl border border-neutral-200 bg-surface-raised shadow-2xl animate-scale-in"
        onClick={(e) => e.stopPropagation()}
        onKeyDown={(e) => e.stopPropagation()}
        role="document"
      >
        <BreakdownRunnerHeader vehicleNumber={vehicleNumber} customerName={customerName} severity={severity} />

        <div className="space-y-4 p-5">
          <div>
            <label
              className="label-section mb-1 block text-[var(--color-gb-ink-soft)]"
              htmlFor="breakdown-runner-name"
            >
              CCR/SRT Name
            </label>
            <select
              id="breakdown-runner-name"
              value={runnerName}
              onChange={(e) => handleRunnerSelect(e.target.value)}
              className="interactive h-10 w-full rounded-md border border-neutral-200 bg-surface-raised px-3 text-sm text-ink outline-none focus:border-[var(--color-primary)]"
              disabled={submitting || runnersLoading}
            >
              <option value="">
                {runnersLoading ? 'Loading CCR/SRT…' : 'Select CCR/SRT…'}
              </option>
              {runners.map((r) => (
                <option key={r.id} value={r.name}>
                  {r.name}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label
              className="label-section mb-1 block text-[var(--color-gb-ink-soft)]"
              htmlFor="breakdown-runner-phone"
            >
              CCR/SRT Phone
            </label>
            <input
              id="breakdown-runner-phone"
              type="tel"
              inputMode="tel"
              value={runnerPhone}
              onChange={(e) => setRunnerPhone(e.target.value)}
              placeholder="+65 8123 4567"
              className="interactive h-10 w-full rounded-md border border-neutral-200 bg-surface-raised px-3 font-mono text-sm text-ink outline-none focus:border-[var(--color-primary)]"
              autoComplete="off"
              disabled={submitting}
            />
            <PhoneValidityHint phone={runnerPhone} valid={phoneValid} />
          </div>

          {error && (
            <div className="rounded-md border border-[var(--color-gb-alert)]/30 bg-[var(--color-gb-alert-soft)] px-3 py-2 text-xs text-[var(--status-danger-fg)]">
              {error}
            </div>
          )}

          <div className="flex justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={onClose}
              disabled={submitting}
              aria-label={`Cancel sending breakdown CCR/SRT link for ${vehicleNumber || 'case'}`}
              className="interactive rounded-md border border-neutral-200 bg-surface-raised px-3 py-1.5 text-xs font-semibold text-neutral-600 hover:bg-neutral-50 disabled:opacity-40"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={handleSubmit}
              disabled={!canSubmit}
              aria-label={`Send breakdown CCR/SRT link for ${vehicleNumber || 'case'} via WhatsApp`}
              className="interactive inline-flex items-center gap-2 rounded-md bg-[var(--color-primary)] px-4 py-1.5 text-xs font-bold text-black hover:bg-[var(--color-primary-dark)] disabled:opacity-40"
            >
              <svg
                className="size-3.5"
                viewBox="0 0 24 24"
                fill="currentColor"
                aria-hidden="true"
              >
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

/** Red header — breakdown urgency (vs. the gold detailing header). */
function BreakdownRunnerHeader({
  vehicleNumber,
  customerName,
  severity,
}: Pick<Props, 'vehicleNumber' | 'customerName' | 'severity'>) {
  return (
    <div className="border-b-[3px] border-[var(--color-gb-alert,#c1272d)] bg-[var(--color-band-bg)] px-5 py-4 text-[var(--color-band-fg)]">
      <p className="font-display text-xs font-bold uppercase tracking-eyebrow text-[var(--color-primary-accessible)]">
        Send to CCR/SRT · Breakdown
      </p>
      <h2
        id="send-breakdown-runner-title"
        className="font-display mt-1 text-xl font-semibold tracking-tight"
      >
        {vehicleNumber || 'Breakdown case'}
      </h2>
      {customerName && (
        <p className="mt-0.5 text-xs text-neutral-300">
          Customer: {customerName}
          {severity ? ` · Severity: ${severity}` : ''}
        </p>
      )}
    </div>
  );
}

/** Inline validation line under the phone field — only once something is typed. */
function PhoneValidityHint({ phone, valid }: { phone: string; valid: boolean }) {
  if (!phone || valid) return null;
  return (
    <p className="mt-1 text-2xs text-[var(--status-danger-fg)]">
      Enter at least 8 digits (country code + number).
    </p>
  );
}
