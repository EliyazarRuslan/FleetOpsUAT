'use client';

import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { cn } from '@/lib/utils';

interface UserActionsMenuProps {
  /** Opens the Edit dialog — rendered as the primary, always-visible button. */
  onEdit: () => void;
  /** Opens the Set PIN dialog. */
  onSetPin: () => void;
  /** Opens the Reset password dialog. */
  onResetPassword: () => void;
  /** Toggles active↔inactive. */
  onChangeStatus: () => void;
  /** Disable the Change status item (e.g. acting on yourself). */
  changeStatusDisabled?: boolean;
  /** Label for the change-status item, reflecting the current status. */
  changeStatusLabel?: string;
  /** Accessible label for the kebab trigger. */
  ariaLabel?: string;
}

/**
 * IBM Maximo-style "Select Action" menu for a single user row.
 *
 * Renders a primary "Edit" button plus a kebab (⋯) trigger that opens a
 * portaled dropdown with Set PIN / Reset password / Change status items.
 *
 * Accessibility: kebab is a real <button> with aria-haspopup="menu" and
 * aria-expanded; items are <button role="menuitem">; the menu closes on
 * Escape, outside-click, and item select, returning focus to the trigger.
 */
export default function UserActionsMenu({
  onEdit,
  onSetPin,
  onResetPassword,
  onChangeStatus,
  changeStatusDisabled = false,
  changeStatusLabel = 'Change status',
  ariaLabel = 'More actions',
}: UserActionsMenuProps) {
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState<{ top: number; left: number; width: number } | null>(null);
  const [mounted, setMounted] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  // SSR-safe portal mount flag.
  // eslint-disable-next-line react-hooks/set-state-in-effect -- portal mount flag set once on mount; SSR-safe gate before createPortal
  useEffect(() => { setMounted(true); }, []); // react-doctor-disable-line react-doctor/rendering-hydration-no-flicker react-doctor/no-initialize-state -- SSR-safe portal gate: server renders no menu, `mounted` flips after hydration so the kebab menu portals client-side only; the extra mount render is intentional

  // Position the portaled menu flush under the trigger, clamped inside viewport.
  useLayoutEffect(() => {
    if (!open || !triggerRef.current) return;
    const rect = triggerRef.current.getBoundingClientRect();
    const menuWidth = 200;
    const margin = 8;
    // Right-align under the trigger by default, then clamp to the viewport.
    let left = rect.right - menuWidth;
    if (left < margin) left = margin;
    if (left + menuWidth > window.innerWidth - margin) {
      left = window.innerWidth - menuWidth - margin;
    }
    setPos({ top: rect.bottom + 4, left, width: menuWidth });
  }, [open]);

  // Close on viewport changes to avoid stale positioning.
  useEffect(() => {
    if (!open) return;
    const close = () => setOpen(false);
    window.addEventListener('scroll', close, true);
    window.addEventListener('resize', close);
    return () => {
      window.removeEventListener('scroll', close, true);
      window.removeEventListener('resize', close);
    };
  }, [open]);

  // Close on outside click.
  useEffect(() => {
    if (!open) return;
    const onDoc = (e: MouseEvent) => {
      if (!menuRef.current?.contains(e.target as Node) && !triggerRef.current?.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', onDoc);
    return () => document.removeEventListener('mousedown', onDoc);
  }, [open]);

  const runAndClose = (fn: () => void) => {
    setOpen(false);
    triggerRef.current?.focus();
    fn();
  };

  return (
    <div className="inline-flex items-center gap-1.5">
      <button
        type="button"
        onClick={onEdit}
        title="Edit user details"
        className="rounded-md border border-neutral-200 px-2 py-1 text-xs font-medium text-neutral-600 hover:border-[var(--color-primary)] hover:text-[var(--color-primary-dark)]"
      >
        Edit
      </button>

      <div className="relative inline-block">
        <button
          ref={triggerRef}
          type="button"
          onClick={() => setOpen((o) => !o)}
          onKeyDown={(e) => {
            if (e.key === 'Escape') {
              setOpen(false);
            } else if (!open && (e.key === 'ArrowDown' || e.key === 'Enter' || e.key === ' ')) {
              e.preventDefault();
              setOpen(true);
            }
          }}
          aria-haspopup="menu"
          aria-expanded={open}
          aria-label={ariaLabel}
          className="flex size-7 items-center justify-center rounded-md border border-neutral-200 text-neutral-500 hover:border-[var(--color-primary)] hover:text-[var(--color-primary-dark)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-charcoal"
        >
          <svg className="size-4" fill="currentColor" viewBox="0 0 20 20" aria-hidden>
            <circle cx="10" cy="4" r="1.5" />
            <circle cx="10" cy="10" r="1.5" />
            <circle cx="10" cy="16" r="1.5" />
          </svg>
        </button>

        {open && mounted && pos && createPortal(
          <div
            ref={menuRef}
            role="menu"
            aria-label={ariaLabel}
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                e.preventDefault();
                setOpen(false);
                triggerRef.current?.focus();
              }
            }}
            style={{ position: 'fixed', top: pos.top, left: pos.left, width: pos.width }}
            className="z-[80] rounded-xl border border-neutral-200 bg-white py-1 text-left shadow-lg"
          >
            <button
              type="button"
              role="menuitem"
              onClick={() => runAndClose(onSetPin)}
              className="block w-full px-3 py-2 text-left text-sm text-neutral-600 hover:bg-neutral-50 hover:text-charcoal focus-visible:bg-neutral-50 focus-visible:outline-none"
            >
              Set PIN
            </button>
            <button
              type="button"
              role="menuitem"
              onClick={() => runAndClose(onResetPassword)}
              className="block w-full px-3 py-2 text-left text-sm text-neutral-600 hover:bg-neutral-50 hover:text-charcoal focus-visible:bg-neutral-50 focus-visible:outline-none"
            >
              Reset password
            </button>
            <div className="my-1 border-t border-neutral-100" />
            <button
              type="button"
              role="menuitem"
              disabled={changeStatusDisabled}
              onClick={() => runAndClose(onChangeStatus)}
              className={cn(
                'block w-full px-3 py-2 text-left text-sm focus-visible:outline-none',
                changeStatusDisabled
                  ? 'cursor-not-allowed text-neutral-300'
                  : 'text-neutral-600 hover:bg-neutral-50 hover:text-charcoal focus-visible:bg-neutral-50',
              )}
            >
              {changeStatusLabel}
            </button>
          </div>,
          document.body,
        )}
      </div>
    </div>
  );
}
