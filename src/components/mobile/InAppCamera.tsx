'use client';

import { useCallback, useEffect, useRef, useState } from 'react';

interface InAppCameraProps {
  /** Called once with every shot when the user taps Done. */
  onDone: (files: File[]) => void;
  onCancel: () => void;
  /** Cap on shots in one session (matches the picker's remaining capacity). */
  maxShots?: number;
}

type Facing = 'environment' | 'user';

const JPEG_QUALITY = 0.92;

/** True when the browser can run the in-app camera (secure context + MediaDevices). */
export function canUseInAppCamera(): boolean {
  return typeof navigator !== 'undefined' && !!navigator.mediaDevices?.getUserMedia && typeof HTMLCanvasElement !== 'undefined';
}

async function openStream(facing: Facing): Promise<MediaStream> {
  return navigator.mediaDevices.getUserMedia({
    video: { facingMode: { ideal: facing }, width: { ideal: 1920 }, height: { ideal: 1080 } },
    audio: false,
  });
}

function stopStream(stream: MediaStream | null) {
  stream?.getTracks().forEach((t) => t.stop());
}

/** Grab the current video frame as a JPEG File. */
async function captureFrame(video: HTMLVideoElement, index: number): Promise<File> {
  const canvas = document.createElement('canvas');
  canvas.width = video.videoWidth || 1280;
  canvas.height = video.videoHeight || 720;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas unavailable');
  ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
  const blob = await new Promise<Blob>((res, rej) =>
    canvas.toBlob((b) => (b ? res(b) : rej(new Error('capture failed'))), 'image/jpeg', JPEG_QUALITY),
  );
  return new File([blob], `photo-${Date.now()}-${index + 1}.jpg`, { type: 'image/jpeg' });
}

/**
 * Full-screen viewfinder that takes many photos in one go — the Android
 * camera intent only ever returns a single shot per launch. Shots queue up in
 * a thumbnail strip; Done hands them all back for the usual downsample/upload.
 */
export default function InAppCamera({ onDone, onCancel, maxShots = 20 }: InAppCameraProps) {
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const [facing, setFacing] = useState<Facing>('environment');
  const [shots, setShots] = useState<Array<{ file: File; url: string }>>([]);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  // Open as a modal dialog on mount; (re)start the stream whenever the facing changes.
  useEffect(() => {
    const dialog = dialogRef.current;
    if (dialog && !dialog.open) dialog.showModal();
  }, []);
  useEffect(() => {
    let cancelled = false;
    openStream(facing)
      .then((stream) => {
        if (cancelled) { stopStream(stream); return; }
        streamRef.current = stream;
        if (videoRef.current) videoRef.current.srcObject = stream;
      })
      .catch((err: unknown) => {
        console.error('[InAppCamera] getUserMedia failed:', err);
        setError('Camera unavailable. Allow camera access, or use Take Photo instead.');
      });
    return () => {
      cancelled = true;
      stopStream(streamRef.current);
      streamRef.current = null;
    };
  }, [facing]);
  // Release preview object URLs on unmount.
  useEffect(() => () => { shots.forEach((s) => URL.revokeObjectURL(s.url)); }, [shots]);

  const shoot = useCallback(async () => {
    const video = videoRef.current;
    if (!video || busy || shots.length >= maxShots) return;
    setBusy(true);
    try {
      const file = await captureFrame(video, shots.length);
      setShots((prev) => [...prev, { file, url: URL.createObjectURL(file) }]); // react-doctor-disable-line react-doctor/no-create-object-url-without-revoke -- revoked in the unmount effect above
    } catch (err) {
      console.error('[InAppCamera] capture failed:', err);
      setError('Could not capture that shot. Try again.');
    } finally {
      setBusy(false);
    }
  }, [busy, shots.length, maxShots]);

  const removeShot = (idx: number) =>
    setShots((prev) => {
      URL.revokeObjectURL(prev[idx].url);
      return prev.filter((_, i) => i !== idx);
    });

  const full = shots.length >= maxShots;

  return (
    <dialog
      ref={dialogRef}
      onCancel={(e) => { e.preventDefault(); onCancel(); }}
      onClose={onCancel}
      aria-label="Camera"
      className="fixed inset-0 m-0 h-[100dvh] w-screen max-h-none max-w-none bg-black p-0 text-white backdrop:bg-black"
    >
      <div className="flex h-full flex-col">
        <video ref={videoRef} autoPlay playsInline muted className="min-h-0 flex-1 bg-black object-cover" />

        {error && <p className="px-4 py-2 text-center text-sm text-red-300">{error}</p>}

        {shots.length > 0 && (
          <div className="flex gap-2 overflow-x-auto px-3 py-2">
            {shots.map((s, i) => (
              <button key={s.url} type="button" onClick={() => removeShot(i)} aria-label={`Remove shot ${i + 1}`} className="relative size-14 shrink-0 overflow-hidden rounded-md border border-white/30">
                {/* eslint-disable-next-line @next/next/no-img-element -- blob preview */}
                <img src={s.url} alt="" className="size-full object-cover" />
                <span className="absolute right-0.5 top-0.5 rounded-full bg-black/70 px-1 text-[10px] leading-4">×</span>
              </button>
            ))}
          </div>
        )}

        <div className="grid grid-cols-3 items-center px-4 pb-[max(1rem,env(safe-area-inset-bottom))] pt-2">
          <button type="button" onClick={onCancel} className="interactive justify-self-start rounded-full px-3 py-2 text-sm font-semibold text-white/90">
            Cancel
          </button>
          <button
            type="button"
            onClick={() => void shoot()}
            disabled={busy || full || !!error}
            aria-label={full ? 'Shot limit reached' : 'Take photo'}
            className="interactive justify-self-center flex size-[72px] items-center justify-center rounded-full border-4 border-white disabled:opacity-40"
          >
            <span className="size-14 rounded-full bg-white" />
          </button>
          <div className="flex items-center justify-self-end gap-2">
            <button
              type="button"
              onClick={() => {
                setError('');
                setFacing((f) => (f === 'environment' ? 'user' : 'environment'));
              }}
              aria-label="Flip camera"
              className="interactive rounded-full bg-white/15 p-2.5"
            >
              <svg className="size-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8} aria-hidden>
                <path strokeLinecap="round" strokeLinejoin="round" d="M16.023 9.348h4.992v-.001M2.985 19.644v-4.992m0 0h4.992m-4.993 0 3.181 3.183a8.25 8.25 0 0 0 13.803-3.7M4.031 9.865a8.25 8.25 0 0 1 13.803-3.7l3.181 3.182" />
              </svg>
            </button>
            <button type="button" onClick={() => onDone(shots.map((s) => s.file))} disabled={shots.length === 0} className="interactive rounded-full bg-[var(--color-primary)] px-4 py-2 text-sm font-bold text-charcoal disabled:opacity-40">
              Done{shots.length > 0 ? ` (${shots.length})` : ''}
            </button>
          </div>
        </div>
      </div>
    </dialog>
  );
}
