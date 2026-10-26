'use client';

import { useId, useRef, useState } from 'react';
import InAppCamera from '@/components/mobile/InAppCamera';
import { canUseInAppCamera } from '@/lib/mobile/camera';
import { normalizeConditionPhoto } from '@/lib/mobile/image';
import { WALKAROUND_ANGLES, type WalkaroundAngle } from '@/lib/damageBilling/walkaround';
import { cn } from '@/lib/utils';
import WalkaroundTile from './WalkaroundTile';
import type { WalkaroundShots } from './useWalkaroundPhotos';

interface WalkaroundCardProps {
  shots: WalkaroundShots;
  missing: readonly WalkaroundAngle[];
  /** CHECK_IN: the leg cannot be signed until all eight are in. */
  required: boolean;
  readOnly: boolean;
  onCapture: (angle: WalkaroundAngle, file: File) => Promise<void>;
}

const TOTAL = WALKAROUND_ANGLES.length;

/**
 * Live-camera capture for one angle: the in-app viewfinder (one shot) when
 * the browser has it, else the phone's camera intent (`capture`) — never the
 * gallery, so the set is always fresh evidence.
 */
function useAngleCamera(onCapture: WalkaroundCardProps['onCapture']) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [active, setActive] = useState<WalkaroundAngle | null>(null);
  const [viewfinder, setViewfinder] = useState(false);
  // The viewfinder needs camera permission; the phone's own camera app is the fallback.
  const [phoneCamera, setPhoneCamera] = useState(false);
  const [error, setError] = useState('');

  const take = async (angle: WalkaroundAngle, file: File | undefined) => {
    if (!file) return;
    setError('');
    try {
      await onCapture(angle, await normalizeConditionPhoto(file));
    } catch (err) {
      console.error('[walk-around] could not process the photo', err);
      setError('That photo could not be processed — take it again.');
    }
  };

  const open = (angle: WalkaroundAngle) => {
    setActive(angle);
    if (canUseInAppCamera() && !phoneCamera) setViewfinder(true);
    else inputRef.current?.click();
  };

  const close = () => {
    setViewfinder(false);
    setActive(null);
  };

  return { inputRef, active, viewfinder, phoneCamera, error, take, open, close, switchToPhoneCamera: () => setPhoneCamera(true) };
}

/**
 * "Walk-around photos" on a condition leg (damage billing, spec 2026-10-26
 * §4): eight fixed angles, live camera only, a retake replaces the shot.
 * Required on a check-in (the sign gate names what is missing), optional on
 * a check-out (a richer baseline).
 */
export default function WalkaroundCard({ shots, missing, required, readOnly, onCapture }: WalkaroundCardProps) {
  const ids = { title: useId(), hint: useId() };
  const { inputRef, active, viewfinder, phoneCamera, error, take, open, close, switchToPhoneCamera } = useAngleCamera(onCapture);
  const done = TOTAL - missing.length;
  const complete = missing.length === 0;

  return (
    <section aria-labelledby={ids.title} aria-describedby={ids.hint} className="flex flex-col gap-3 rounded-lg border border-[var(--color-warm-border)] bg-white p-3 min-[360px]:p-4">
      <header className="flex items-baseline justify-between gap-3">
        <h4 id={ids.title} className="label-section text-neutral-600">Walk-around photos</h4>
        <p
          className={cn(
            'rounded-sm px-1.5 py-0.5 text-mobile-label font-semibold tabular-nums',
            complete ? 'bg-[var(--status-success-bg)] text-[var(--status-success-fg)]' : 'bg-[var(--color-muted-bg)] text-neutral-700',
          )}
        >
          {done} of {TOTAL}
        </p>
      </header>
      <p id={ids.hint} className="text-mobile-label text-neutral-600">
        {required ? 'Required before this leg is signed.' : 'Optional — gives a fuller record at check-out.'} Tap an angle to take it with the camera; tap again to retake.
      </p>
      <ul className="grid grid-cols-4 gap-2">
        {WALKAROUND_ANGLES.map((a) => (
          <WalkaroundTile key={a.code} label={a.label} shot={shots[a.code]} disabled={readOnly} onTake={() => open(a.code)} />
        ))}
      </ul>
      {!readOnly && !phoneCamera && canUseInAppCamera() && (
        <button type="button" onClick={switchToPhoneCamera} className="interactive -my-1 self-start rounded-md px-1 py-2 text-mobile-label font-semibold text-[var(--color-primary-accessible)] underline underline-offset-2">
          Camera not opening? Use the phone camera
        </button>
      )}
      {error && (
        <p role="alert" className="rounded-md bg-[var(--status-danger-bg)] px-2 py-1.5 text-mobile-label font-semibold text-[var(--status-danger-fg)]">
          {error}
        </p>
      )}
      <input
        ref={inputRef}
        type="file"
        accept="image/*"
        capture="environment"
        tabIndex={-1}
        aria-hidden
        className="sr-only"
        onChange={(e) => {
          const input = e.target;
          if (active) void take(active, input.files?.[0]);
          input.value = '';
        }}
      />
      {viewfinder && active && (
        <InAppCamera
          maxShots={1}
          onCancel={close}
          onDone={(files) => {
            close();
            void take(active, files[0]);
          }}
        />
      )}
    </section>
  );
}
