'use client';

import { useId, useState, type InputHTMLAttributes, type ReactNode } from 'react';
import styles from './vendorShell.module.css';

const LABEL = 'block text-mobile-label font-semibold uppercase tracking-label text-neutral-600';

// Slate-500 border clears the 3:1 non-text contrast floor on white; hover darkens
// to charcoal, focus adds the gold ring on top of a charcoal edge.
const INPUT =
  'block h-12 w-full rounded-md border border-neutral-500 bg-muted-bg px-3 text-mobile-body text-charcoal ' +
  'transition-[border-color,background-color,box-shadow] duration-150 ' +
  'placeholder:text-neutral-500 hover:border-charcoal hover:bg-surface-raised ' +
  'focus-visible:border-charcoal focus-visible:bg-surface-raised focus-visible:outline-none ' +
  'focus-visible:shadow-[0_0_0_3px_var(--color-primary)] aria-[invalid=true]:border-danger';

type FieldProps = Omit<InputHTMLAttributes<HTMLInputElement>, 'className' | 'id'> & {
  label: string;
  hint?: ReactNode;
};

export function TextField({ label, hint, ...input }: FieldProps) {
  const id = useId();
  const hintId = hint ? `${id}-hint` : undefined;
  return (
    <div>
      <label htmlFor={id} className={LABEL}>{label}</label>
      <input id={id} aria-describedby={hintId} className={`${INPUT} mt-2`} {...input} />
      {hint && <p id={hintId} className="mt-2 text-mobile-label text-neutral-500">{hint}</p>}
    </div>
  );
}

/** Password input with a Show toggle (aria-pressed) sitting inside the field. */
export function PasswordField({ label, hint, ...input }: Omit<FieldProps, 'type'>) {
  const id = useId();
  const hintId = hint ? `${id}-hint` : undefined;
  const [visible, setVisible] = useState(false);
  return (
    <div>
      <label htmlFor={id} className={LABEL}>{label}</label>
      <div className="relative mt-2">
        <input
          id={id}
          type={visible ? 'text' : 'password'}
          aria-describedby={hintId}
          autoCapitalize="none"
          spellCheck={false}
          className={`${INPUT} pr-20`}
          {...input}
        />
        <button
          type="button"
          aria-pressed={visible}
          aria-label={`Show ${label.toLowerCase()}`}
          onClick={() => setVisible((v) => !v)}
          className={
            'absolute inset-y-1 right-1 flex min-w-16 items-center justify-center gap-1 rounded-sm px-2 ' +
            'text-mobile-label font-semibold uppercase tracking-label text-neutral-600 ' +
            'transition-colors duration-150 hover:bg-command-hover-bg hover:text-charcoal ' +
            'active:bg-command-active-bg focus-visible:outline-2 focus-visible:outline-offset-0 focus-visible:outline-charcoal ' +
            'aria-pressed:bg-charcoal aria-pressed:text-cream aria-pressed:hover:bg-charcoal-light'
          }
        >
          <EyeIcon open={visible} />
          Show
        </button>
      </div>
      {hint && <p id={hintId} className="mt-2 text-mobile-label text-neutral-500">{hint}</p>}
    </div>
  );
}

function EyeIcon({ open }: { open: boolean }) {
  return (
    <svg aria-hidden viewBox="0 0 24 24" className="size-4" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
      <path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12Z" />
      <circle cx="12" cy="12" r="3" />
      {!open && <path d="M4 4l16 16" />}
    </svg>
  );
}

interface SubmitButtonProps {
  pending: boolean;
  disabled?: boolean;
  pendingLabel: string;
  children: ReactNode;
}

/** Gold primary action; shows a (reduced-motion aware) spinner while pending. */
export function SubmitButton({ pending, disabled = false, pendingLabel, children }: SubmitButtonProps) {
  return (
    <button
      type="submit"
      disabled={disabled || pending}
      aria-busy={pending}
      className={
        'group relative flex h-12 w-full items-center justify-center gap-2 rounded-md bg-primary px-5 ' +
        'text-mobile-body font-semibold text-charcoal shadow-[var(--shadow-card)] ' +
        'transition-[background-color,transform,box-shadow] duration-150 ' +
        'hover:bg-primary-dark hover:shadow-[var(--shadow-raised)] active:translate-y-px active:bg-primary-dark ' +
        'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-charcoal ' +
        'disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:bg-primary disabled:active:translate-y-0'
      }
    >
      {pending && <span aria-hidden className={styles.spinner} />}
      <span>{pending ? pendingLabel : children}</span>
      {!pending && (
        <span aria-hidden className="transition-transform duration-150 group-enabled:group-hover:translate-x-0.5">
          →
        </span>
      )}
    </button>
  );
}

/**
 * Always-mounted alert region so a message is announced the moment it appears.
 * Empty → renders nothing visible.
 */
export function FormAlert({ message, items }: { message: string | null; items?: string[] }) {
  return (
    <div role="alert" className="empty:hidden">
      {message && (
        <div className="border-l-4 border-danger bg-[var(--status-danger-bg)] px-4 py-3 text-mobile-support text-[var(--status-danger-fg)]">
          <p className="font-semibold">{message}</p>
          {items && items.length > 0 && (
            <ul className="mt-1 list-disc pl-5">
              {items.map((p) => <li key={p}>{p}</li>)}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
