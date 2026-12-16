'use client';

import { useEffect, useRef, useState } from 'react';
import Button from '@/components/ui/Button';

interface TempPasswordBoxProps {
  username: string;
  password: string;
  onDismiss: () => void;
}

/**
 * Shows a freshly issued temporary password exactly once. Focus lands on the
 * box so screen readers announce it; dismissing clears it from the parent's
 * state, after which it cannot be shown again.
 */
export default function TempPasswordBox({ username, password, onDismiss }: TempPasswordBoxProps) {
  const boxRef = useRef<HTMLDivElement>(null);
  const [copy, setCopy] = useState<'idle' | 'copied' | 'failed'>('idle');

  useEffect(() => {
    boxRef.current?.focus();
  }, [password]);

  const copyPassword = async () => {
    try {
      await navigator.clipboard.writeText(password);
      setCopy('copied');
    } catch {
      setCopy('failed');
    }
  };

  return (
    <div
      ref={boxRef}
      tabIndex={-1}
      role="region"
      aria-label="Temporary password"
      className="card space-y-3 border-[var(--color-primary)] bg-[var(--status-warning-bg)] p-4 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink"
    >
      <div>
        <p className="label-th">Temporary password · shown once</p>
        <p className="mt-1 text-sm text-ink">
          Give this to <span className="font-medium">{username}</span>. They must change it at first login.
        </p>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <code
          data-testid="temp-password"
          // polish-allow:uppercase Space the temporary password for transcription.
          className="select-all rounded-md border border-[var(--color-warm-border)] bg-surface-raised px-3 py-2 font-mono text-base tracking-wide text-ink"
        >
          {password}
        </code>
        <Button variant="command" size="sm" onClick={copyPassword}>
          {copy === 'copied' ? 'Copied' : 'Copy'}
        </Button>
      </div>
      {copy === 'failed' && (
        <p role="alert" className="text-xs text-[var(--status-danger-fg)]">Copy failed — select the password and copy it manually.</p>
      )}
      <Button variant="primary" size="sm" onClick={onDismiss}>I&apos;ve given it to the vendor</Button>
    </div>
  );
}
