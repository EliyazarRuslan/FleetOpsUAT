'use client';

import { useEffect, useRef, useState, FormEvent } from 'react';
import Button from '@/components/ui/Button';

interface RunnerPinGateProps {
  token: string;
  onVerified: () => void;
}

const PIN_LENGTH = 4;

export default function RunnerPinGate({ token, onVerified }: RunnerPinGateProps) {
  const [digits, setDigits] = useState<string[]>(() => Array(PIN_LENGTH).fill(''));
  const [error, setError] = useState<string>('');
  const [shake, setShake] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const inputsRef = useRef<Array<HTMLInputElement | null>>([]);

  useEffect(() => {
    // Focus first input on mount for fastest entry on mobile.
    inputsRef.current[0]?.focus();
  }, []);

  function setDigitAt(index: number, value: string): void {
    const sanitized = value.replace(/\D/g, '');
    if (sanitized.length === 0) {
      // Clear this digit.
      setDigits((prev) => prev.map((d, i) => (i === index ? '' : d)));
      return;
    }

    // If the user pasted or typed multiple digits, distribute them forward.
    setDigits((prev) => {
      const next = [...prev];
      const chars = sanitized.split('').slice(0, PIN_LENGTH - index);
      for (let i = 0; i < chars.length; i++) {
        next[index + i] = chars[i];
      }
      return next;
    });

    const lastFilled = Math.min(index + sanitized.length, PIN_LENGTH - 1);
    const nextFocusIndex = Math.min(index + sanitized.length, PIN_LENGTH - 1);
    inputsRef.current[nextFocusIndex]?.focus();
    if (lastFilled === PIN_LENGTH - 1) {
      inputsRef.current[lastFilled]?.blur();
    }
  }

  function handleChange(index: number, e: React.ChangeEvent<HTMLInputElement>): void {
    if (error) setError('');
    setDigitAt(index, e.target.value);
  }

  function handleKeyDown(index: number, e: React.KeyboardEvent<HTMLInputElement>): void {
    if (e.key === 'Backspace') {
      if (digits[index] === '' && index > 0) {
        e.preventDefault();
        setDigits((prev) => prev.map((d, i) => (i === index - 1 ? '' : d)));
        inputsRef.current[index - 1]?.focus();
      }
      return;
    }
    if (e.key === 'ArrowLeft' && index > 0) {
      e.preventDefault();
      inputsRef.current[index - 1]?.focus();
      return;
    }
    if (e.key === 'ArrowRight' && index < PIN_LENGTH - 1) {
      e.preventDefault();
      inputsRef.current[index + 1]?.focus();
      return;
    }
  }

  function handlePaste(e: React.ClipboardEvent<HTMLInputElement>): void {
    const text = e.clipboardData.getData('text').replace(/\D/g, '').slice(0, PIN_LENGTH);
    if (!text) return;
    e.preventDefault();
    if (error) setError('');
    setDigits(() => {
      const next = Array(PIN_LENGTH).fill('');
      for (let i = 0; i < text.length; i++) next[i] = text[i];
      return next;
    });
    const focusIndex = Math.min(text.length, PIN_LENGTH - 1);
    inputsRef.current[focusIndex]?.focus();
  }

  async function handleSubmit(e: FormEvent): Promise<void> {
    e.preventDefault();
    if (submitting) return;
    const pin = digits.join('');
    if (pin.length !== PIN_LENGTH) {
      setError('Enter all 4 digits');
      triggerShake();
      return;
    }

    setSubmitting(true);
    setError('');
    try {
      const res = await fetch(`/api/runner/${encodeURIComponent(token)}/verify`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ pin }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data?.success) {
        onVerified();
        return;
      }
      setError(data?.error || 'Wrong PIN');
      triggerShake();
      // Clear digits on failure so they can try again.
      setDigits(Array(PIN_LENGTH).fill(''));
      inputsRef.current[0]?.focus();
    } catch {
      setError('Network error. Try again.');
      triggerShake();
    } finally {
      setSubmitting(false);
    }
  }

  function triggerShake(): void {
    setShake(true);
    window.setTimeout(() => setShake(false), 450);
  }

  const pinFilled = digits.every((d) => d !== '');

  return (
    <div className="flex min-h-[100dvh] flex-col px-5 py-10 sm:px-8">
      <header className="mb-10 sm:mb-14">
        <p className="font-display text-[11px] font-bold uppercase tracking-eyebrow text-[var(--color-primary-dark)]">
          Goldbell · Fleet Ops
        </p>
        <h1 className="font-display mt-2 text-3xl font-semibold tracking-tight text-[var(--color-neutral-800)] sm:text-4xl">
          Enter Access PIN
        </h1>
        <div className="mt-3 h-[2px] w-12 bg-[var(--color-primary)]" />
        <p className="mt-4 max-w-sm text-sm leading-relaxed text-neutral-500">
          Enter the 4-digit PIN from your dispatch message to open this runner task.
        </p>
      </header>

      <form
        onSubmit={handleSubmit}
        noValidate
        className="mx-auto flex w-full max-w-sm flex-col gap-5"
        aria-describedby={error ? 'pin-error' : undefined}
      >
        <div
          className={`flex items-center justify-between gap-2 sm:gap-3 ${shake ? 'pin-shake' : ''}`}
          role="group"
          aria-label="4-digit PIN"
        >
          {digits.map((value, idx) => (
            // react-doctor-disable-next-line react-doctor/no-array-index-as-key
            // Fixed-length 4-digit PIN input array — positions are intrinsic, never reorder.
            <input
              key={idx}
              ref={(el) => {
                inputsRef.current[idx] = el;
              }}
              type="text"
              inputMode="numeric"
              autoComplete={idx === 0 ? 'one-time-code' : 'off'}
              pattern="[0-9]*"
              maxLength={idx === 0 ? PIN_LENGTH : 1}
              value={value}
              onChange={(e) => handleChange(idx, e)}
              onKeyDown={(e) => handleKeyDown(idx, e)}
              onPaste={handlePaste}
              onFocus={(e) => e.currentTarget.select()}
              aria-label={`Digit ${idx + 1} of ${PIN_LENGTH}`}
              disabled={submitting}
              className={`h-16 w-full rounded-xl border-2 bg-white text-center font-display text-2xl font-bold tracking-wider tabular-nums text-[var(--color-neutral-800)] shadow-sm transition-colors focus:outline-none sm:h-20 sm:text-3xl ${
                error
                  ? 'border-red-400 focus:border-red-500'
                  : value
                    ? 'border-[var(--color-primary)]'
                    : 'border-neutral-200 focus:border-[var(--color-primary)]'
              }`}
            />
          ))}
        </div>

        {error && (
          <p id="pin-error" role="alert" className="text-center text-sm font-medium text-red-600">
            {error}
          </p>
        )}

        <Button
          type="submit"
          variant="accent"
          size="lg"
          loading={submitting}
          disabled={!pinFilled || submitting}
          className="mt-2 w-full justify-center"
        >
          {submitting ? 'Verifying…' : 'Unlock Task'}
        </Button>

        <p className="mt-2 text-center text-[11px] uppercase tracking-section text-neutral-400">
          Secure link · Single use
        </p>
      </form>

      {/* react-doctor-disable-next-line react-doctor/no-unknown-property -- styled-jsx scoped style attribute */}
      <style jsx>{`
        @keyframes pin-shake {
          0%,
          100% {
            transform: translateX(0);
          }
          20% {
            transform: translateX(-6px);
          }
          40% {
            transform: translateX(6px);
          }
          60% {
            transform: translateX(-4px);
          }
          80% {
            transform: translateX(4px);
          }
        }
        .pin-shake {
          animation: pin-shake 0.45s cubic-bezier(0.36, 0.07, 0.19, 0.97);
        }
        @media (prefers-reduced-motion: reduce) {
          .pin-shake {
            animation: none;
          }
        }
      `}</style>
    </div>
  );
}
