'use client';

import React, { useEffect, useState, useCallback } from 'react';
import { createPortal } from 'react-dom';
import Link from 'next/link';
import { cn } from '@/lib/utils';
import { CspDiv } from '@/components/security/Csp';


/* ---------- Toast item types ---------- */

type ToastVariant = 'success' | 'error' | 'warning' | 'info';

interface ToastItem {
  id: string;
  message: string;
  variant: ToastVariant;
  duration: number;
  exiting?: boolean;
  /** Optional in-app link rendered beside the message (e.g. "View"). */
  action?: ToastAction;
}

export interface ToastAction {
  label: string;
  href: string;
}

/**
 * Toast visuals are driven by `--status-*-bg` / `--status-*-fg` CSS vars defined
 * in globals.css `:root`, so a theme change in tokens propagates here without
 * code changes. Avoid hardcoded Tailwind color utilities on the toast surface.
 */
const variantStyles: Record<ToastVariant, { background: string; color: string; borderColor: string }> = {
  success: {
    background: 'var(--status-success-bg)',
    color: 'var(--status-success-fg)',
    borderColor: 'var(--status-success-fg)',
  },
  error: {
    background: 'var(--status-danger-bg)',
    color: 'var(--status-danger-fg)',
    borderColor: 'var(--status-danger-fg)',
  },
  warning: {
    background: 'var(--status-warning-bg)',
    color: 'var(--status-warning-fg)',
    borderColor: 'var(--status-warning-fg)',
  },
  info: {
    background: 'var(--status-info-bg)',
    color: 'var(--status-info-fg)',
    borderColor: 'var(--status-info-fg)',
  },
};

const variantIcons: Record<ToastVariant, React.ReactNode> = {
  success: (
    <svg className="size-5 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} aria-hidden>
      <path strokeLinecap="round" strokeLinejoin="round" d="M9 12.75 11.25 15 15 9.75M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0Z" />
    </svg>
  ),
  error: (
    <svg className="size-5 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} aria-hidden>
      <path strokeLinecap="round" strokeLinejoin="round" d="M12 9v3.75m9-.75a9 9 0 1 1-18 0 9 9 0 0 1 18 0Zm-9 3.75h.008v.008H12v-.008Z" />
    </svg>
  ),
  warning: (
    <svg className="size-5 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} aria-hidden>
      <path strokeLinecap="round" strokeLinejoin="round" d="M12 9v3.75m-9.303 3.376c-.866 1.5.217 3.374 1.948 3.374h14.71c1.73 0 2.813-1.874 1.948-3.374L13.949 3.378c-.866-1.5-3.032-1.5-3.898 0L2.697 16.126ZM12 15.75h.007v.008H12v-.008Z" />
    </svg>
  ),
  info: (
    <svg className="size-5 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} aria-hidden>
      <path strokeLinecap="round" strokeLinejoin="round" d="m11.25 11.25.041-.02a.75.75 0 0 1 1.063.852l-.708 2.836a.75.75 0 0 0 1.063.853l.041-.021M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0Zm-9-3.75h.008v.008H12V8.25Z" />
    </svg>
  ),
};

/* ---------- Global toast state (module-level singleton) ---------- */

type ToastListener = (toasts: ToastItem[]) => void;

let toasts: ToastItem[] = [];
let listeners: ToastListener[] = [];
let idCounter = 0;

function emit() {
  for (const fn of listeners) fn([...toasts]);
}

function subscribe(fn: ToastListener) {
  listeners.push(fn);
  return () => {
    listeners = listeners.filter((l) => l !== fn);
  };
}

/** Show a toast notification. Call from any client component. */
// react-doctor-disable-next-line react-doctor/only-export-components -- `toast` is this module's public imperative API, imported repo-wide alongside the component
export function toast(
  message: string,
  variant: ToastVariant = 'info',
  duration = 3000,
  action?: ToastAction,
) {
  const id = `toast-${++idCounter}`;
  toasts = [...toasts, { id, message, variant, duration, ...(action ? { action } : {}) }];
  emit();
  return id;
}

/** Convenience helpers */
toast.success = (msg: string, duration?: number) => toast(msg, 'success', duration);
toast.error = (msg: string, duration?: number) => toast(msg, 'error', duration);
toast.warning = (msg: string, duration?: number) => toast(msg, 'warning', duration);
toast.info = (msg: string, duration?: number) => toast(msg, 'info', duration);

function removeToast(id: string) {
  toasts = toasts.filter((t) => t.id !== id);
  emit();
}

function markExiting(id: string) {
  toasts = toasts.map((t) => (t.id === id ? { ...t, exiting: true } : t));
  emit();
}

/* ---------- Toast container component ---------- */

/**
 * Render once in your root layout (e.g. inside RootLayout body).
 * Toasts appear in the top-right corner.
 */
interface ToastNotificationProps {
  item: ToastItem;
  onDismiss: (id: string) => void;
}

function ToastNotification({ item, onDismiss }: ToastNotificationProps) {
  useEffect(() => {
    if (item.exiting) return;
    const timer = setTimeout(() => onDismiss(item.id), item.duration);
    return () => clearTimeout(timer);
  }, [item.id, item.exiting, item.duration, onDismiss]);

  return (
    <CspDiv
      className={cn(
        'pointer-events-auto flex items-start gap-3 rounded-md border px-4 py-3 shadow-lg',
        'transition-all duration-300',
        item.exiting ? 'toast-exit opacity-0' : 'toast-enter',
      )}
      style={{
        background: variantStyles[item.variant].background,
        color: variantStyles[item.variant].color,
        borderColor: variantStyles[item.variant].borderColor + '33', // 20% alpha
      }}
      role="alert"
    >
      {variantIcons[item.variant]}
      <p className="text-sm font-medium flex-1 min-w-0">{item.message}</p>
      {item.action && (
        <Link
          href={item.action.href}
          onClick={() => onDismiss(item.id)}
          className="shrink-0 text-sm font-semibold underline underline-offset-2 hover:opacity-80 focus-visible:outline-2 focus-visible:outline-offset-2"
        >
          {item.action.label}
        </Link>
      )}
      <button
        type="button"
        onClick={() => onDismiss(item.id)}
        className="dashboard-touch shrink-0 opacity-60 hover:opacity-100 transition-opacity"
        aria-label="Dismiss"
      >
        <svg className="size-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
          <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
        </svg>
      </button>
    </CspDiv>
  );
}

export default function ToastContainer() {
  const [items, setItems] = useState<ToastItem[]>([]);
  // react-doctor-disable-next-line react-doctor/rerender-state-only-in-handlers -- mounted IS read in render: `if (!mounted || items.length === 0) return null` SSR-safe portal gate
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    // SSR-safe portal mount flag; subscribe is the external store hookup.
    // eslint-disable-next-line react-hooks/set-state-in-effect -- portal mount flag set once on mount; SSR-safe gate before createPortal
    setMounted(true); // react-doctor-disable-line react-doctor/no-initialize-state -- SSR-safe portal gate + external-store subscribe: server renders null, `mounted` flips after hydration so createPortal(document.body) is client-only; the same effect subscribes to the module-level toast store
    return subscribe(setItems);
  }, []);

  const dismiss = useCallback((id: string) => {
    markExiting(id);
    setTimeout(() => removeToast(id), 300);
  }, []);

  if (!mounted || items.length === 0) return null;

  return createPortal(
    <div
      // `toast-region`: globals.css moves it left of the docked assistant (body[data-assistant]).
      className="toast-region fixed top-4 right-4 z-[70] flex flex-col gap-2 max-w-sm w-full pointer-events-none"
      aria-live="polite"
      aria-label="Notifications"
    >
      {items.map((item) => (
        <ToastNotification key={item.id} item={item} onDismiss={dismiss} />
      ))}
    </div>,
    document.body,
  );
}
