'use client';

import { useLockBodyScroll } from '@/hooks/useLockBodyScroll';
import { useEffect, useEffectEvent, useState } from 'react';
import { createPortal } from 'react-dom';

type Mode = 'REASSIGN' | 'CANCEL';

interface RevokeState {
  job: { id: string; vehicleNumber: string | null };
  timeSlot: string;
  mode: Mode;
}

interface Props {
  state: RevokeState | null;
  revoking: boolean;
  onClose: () => void;
  onConfirm: () => void;
}

export default function RunnerRevokeModal({ state, revoking, onClose, onConfirm }: Props) {
  useLockBodyScroll(Boolean(state));
  // react-doctor-disable-next-line react-doctor/rerender-state-only-in-handlers -- mounted IS read in render: `if (!mounted || !state) return null` SSR-safe portal gate
  const [mounted, setMounted] = useState(false);

  // react-doctor-disable-next-line react-doctor/rendering-hydration-no-flicker -- intentional SSR-safe portal mount gate; server renders null, client mounts via createPortal
  useEffect(() => {
    // SSR-safe portal mount flag.
        // eslint-disable-next-line react-hooks/set-state-in-effect
    setMounted(true); // react-doctor-disable-line react-doctor/no-initialize-state -- SSR-safe portal gate; lazy init would mismatch hydration
  }, []);

  const onEscape = useEffectEvent(() => {
    if (!revoking) onClose();
  });

  useEffect(() => {
    if (!state) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape') onEscape();
    }
    document.addEventListener('keydown', onKey);
    return () => {
      document.body.style.overflow = prev;
      document.removeEventListener('keydown', onKey);
    };
  }, [state]);

  if (!mounted || !state) return null;

  const { job, mode } = state;
  const eyebrow = mode === 'REASSIGN' ? 'DISPATCH · REASSIGN' : 'DISPATCH · CANCEL';
  const body =
    mode === 'REASSIGN'
      ? 'Active CCR/SRT link will be revoked. You will be prompted to send a new link to a different CCR/SRT.'
      : 'Active CCR/SRT link will be revoked and the Pick Up By field cleared. CCR/SRT will no longer be able to update status.';
  const primaryLabel = revoking
    ? 'Working…'
    : mode === 'REASSIGN'
      ? 'Revoke + reassign'
      : 'Revoke + cancel';
  const primaryCls =
    mode === 'CANCEL'
      ? 'bg-red-600 text-white hover:bg-red-700'
      : 'bg-[var(--color-primary)] text-black hover:bg-[var(--color-primary-dark)]';

  return createPortal(
    <>
      <button
        type="button"
        aria-label="Close dialog"
        className="fixed inset-0 z-[60] cursor-default bg-black/50"
        onClick={() => (revoking ? undefined : onClose())}
        disabled={revoking}
      />
      <div className="pointer-events-none fixed inset-0 z-[60] flex items-center justify-center p-4">
        <div
          // react-doctor-disable-next-line react-doctor/prefer-html-dialog -- hand-managed createPortal with a separate backdrop button + z-[60] stacking, close guarded during async revoke; a native <dialog> in the top layer would change stacking against concurrent z-index layers; matches the suppressed Dialog primitive's top-layer vs z-index layering rationale
          role="dialog"
          aria-modal="true"
          aria-label="Revoke runner link"
          className="pointer-events-auto max-h-[90vh] overflow-y-auto overscroll-contain w-full max-w-md rounded-xl border border-neutral-200 bg-white shadow-2xl"
          onClick={(e) => e.stopPropagation()}
          onKeyDown={(e) => e.stopPropagation()}
        >
          <div className="border-b-[3px] border-[var(--color-primary)] bg-[var(--color-band-bg)] px-5 py-4 text-[var(--color-band-fg)]">
            <p className="font-display text-xs font-bold uppercase tracking-eyebrow text-[var(--color-primary)]">
              {eyebrow}
            </p>
            <h2 className="font-display mt-1 text-xl font-semibold tracking-tight">
              {job.vehicleNumber || 'Job'}
            </h2>
          </div>

          <div className="p-5 text-sm text-neutral-600">{body}</div>

          <div className="flex justify-end gap-2 border-t border-neutral-100 px-5 py-3">
            <button
              type="button"
              onClick={onClose}
              disabled={revoking}
              aria-label={`Keep current CCR/SRT assignment for ${job.vehicleNumber || 'job'}`}
              className="interactive rounded-md border border-neutral-200 bg-white px-3 py-1.5 text-xs font-semibold text-neutral-600 hover:bg-neutral-50 disabled:opacity-40"
            >
              Keep assignment
            </button>
            <button
              type="button"
              onClick={onConfirm}
              disabled={revoking}
              aria-label={`${primaryLabel} for ${job.vehicleNumber || 'job'}`}
              className={`interactive rounded-md px-3 py-1.5 text-xs font-bold disabled:opacity-40 ${primaryCls}`}
            >
              {primaryLabel}
            </button>
          </div>
        </div>
      </div>
    </>,
    document.body,
  );
}
