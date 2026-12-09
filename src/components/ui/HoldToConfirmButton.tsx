'use client';

import { useCallback, useEffect, useRef, useState, type ComponentProps } from 'react';
import Button from './Button';

interface HoldToConfirmButtonProps {
  onConfirm: () => void;
  loading?: boolean;
  durationMs?: number;
  label?: string;
  className?: string;
  progressClassName?: string;
  /** Defaults to danger (delete); use primary for a hold-to-save. */
  variant?: ComponentProps<typeof Button>['variant'];
}

export default function HoldToConfirmButton({
  onConfirm,
  loading = false,
  durationMs = 3000,
  label = 'Hold to delete job - 3s',
  className,
  progressClassName = 'bg-[var(--status-danger-bg)]',
  variant = 'danger',
}: HoldToConfirmButtonProps) {
  const timeout = useRef<ReturnType<typeof setTimeout> | null>(null);
  const interval = useRef<ReturnType<typeof setInterval> | null>(null);
  const startedAt = useRef(0);
  const [progress, setProgress] = useState(0);

  const clearTimers = useCallback(() => {
    if (timeout.current !== null) clearTimeout(timeout.current);
    if (interval.current !== null) clearInterval(interval.current);
    timeout.current = null;
    interval.current = null;
  }, []);

  const cancelHold = useCallback(() => {
    clearTimers();
    setProgress(0);
  }, [clearTimers]);

  useEffect(() => clearTimers, [clearTimers]);

  const startHold = () => {
    if (loading || timeout.current !== null) return;
    startedAt.current = Date.now();
    interval.current = setInterval(() => {
      setProgress(Math.min(100, ((Date.now() - startedAt.current) / durationMs) * 100));
    }, 50);
    timeout.current = setTimeout(() => {
      clearTimers();
      setProgress(100);
      onConfirm();
    }, durationMs);
  };

  return (
    <Button
      type="button"
      variant={variant}
      disabled={loading}
      aria-label={label}
      className={`relative overflow-hidden select-none touch-none ${className ?? ''}`}
      onClick={(event) => event.preventDefault()}
      onPointerDown={startHold}
      onPointerUp={cancelHold}
      onPointerCancel={cancelHold}
      onPointerLeave={cancelHold}
      onKeyDown={(event) => {
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault();
          startHold();
        }
      }}
      onKeyUp={(event) => {
        if (event.key === 'Enter' || event.key === ' ') cancelHold();
      }}
      onBlur={cancelHold}
    >
      <span
        aria-hidden="true"
        className={`pointer-events-none absolute inset-0 origin-left transition-transform duration-75 ease-linear ${progressClassName}`}
        style={{ transform: `scaleX(${progress / 100})` }}
      />
      <span className="relative z-10">{label}</span>
    </Button>
  );
}
