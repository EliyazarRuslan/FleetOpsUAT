'use client';

import { useRef } from 'react';
import { useRouter } from 'next/navigation';
import { clearAssistantStorage } from '@/components/assistant/assistantTabs';
import { useOverlay } from '@/components/providers/useOverlay';
import { useFocusTrap } from '@/hooks/useFocusTrap';
import type { TopBarUser } from './types';

export function AccountMenu({ user }: { user: TopBarUser }) {
  const router = useRouter();
  const { activeOverlay, setActiveOverlay } = useOverlay();
  const open = activeOverlay === 'account';
  const menuRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const close = () => {
    setActiveOverlay(null);
    requestAnimationFrame(() => triggerRef.current?.focus());
  };
  useFocusTrap(open, menuRef, { onEscape: close });

  const initials = user.full_name.split(' ').map((n) => n[0]).join('').slice(0, 2).toUpperCase();
  const roleLabel = user.role.replace(/_/g, ' ').replace(/\b\w/g, (l) => l.toUpperCase());

  async function handleLogout() {
    try {
      await fetch('/api/auth/logout', { method: 'POST' });
    } catch (err) {
      console.error('[account] logout request failed:', err);
    }
    // The assistant history lives in localStorage; never leave it for the next user.
    clearAssistantStorage();
    router.push('/login');
  }

  return (
    <div className="relative">
      <button
        ref={triggerRef}
        type="button"
        onClick={() => setActiveOverlay(open ? null : 'account')}
        aria-label="Account menu"
        aria-haspopup="menu"
        aria-expanded={open}
        className="flex size-10 items-center justify-center rounded-full bg-charcoal text-xs font-bold text-white ring-2 ring-[var(--color-primary)] ring-offset-2 ring-offset-[var(--color-surface-raised)]"
      >
        {initials}
      </button>

      {open && (
        <>
          <div className="fixed inset-0 z-40" onClick={close} aria-hidden="true" />
          <div
            ref={menuRef}
            role="menu"
            tabIndex={-1}
            aria-label="Account"
            className="account-menu absolute right-0 top-full z-50 mt-2 w-60 rounded-lg border border-warm-border py-1"
          >
            <div className="border-b border-warm-border px-4 py-3">
              <p className="truncate text-sm font-semibold text-ink">{user.full_name}</p>
              <p className="text-xs text-neutral-600">{roleLabel}</p>
              <p className="truncate text-xs text-neutral-600">{user.email}</p>
            </div>
            <a
              href="/user-guide.html"
              target="_blank"
              rel="noopener noreferrer"
              role="menuitem"
              onClick={close}
              className="flex min-h-[40px] w-full items-center gap-2 px-4 py-2 text-sm text-ink hover:bg-muted-bg"
            >
              User Guide
            </a>
            <button
              type="button"
              role="menuitem"
              onClick={handleLogout}
              className="flex min-h-[40px] w-full items-center gap-2 px-4 py-2 text-sm text-[var(--status-danger-fg)] hover:bg-[var(--status-danger-bg)]"
            >
              Sign Out
            </button>
          </div>
        </>
      )}
    </div>
  );
}
