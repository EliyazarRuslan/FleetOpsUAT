'use client';

import { useRef } from 'react';
import { useRouter } from 'next/navigation';
import { clearThemeCache } from '@/lib/theme/dom';
import { clearAssistantStorage } from '@/components/assistant/assistantTabs';
import { useOverlay } from '@/components/providers/useOverlay';
import { useFocusTrap } from '@/hooks/useFocusTrap';
import Avatar from '@/components/ui/Avatar';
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

  const roleLabel = user.role.replace(/_/g, ' ').replace(/\b\w/g, (l) => l.toUpperCase());

  async function handleLogout() {
    try {
      await fetch('/api/auth/logout', { method: 'POST' });
    } catch (err) {
      console.error('[account] logout request failed:', err);
    }
    // The assistant history lives in localStorage; never leave it for the next user.
    clearAssistantStorage();
    clearThemeCache();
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
        className="interactive flex size-11 items-center justify-center rounded-full sm:size-10"
      >
        {/* The one slate initials avatar (UAT); its token never flips in dark mode. */}
        <Avatar name={user.full_name} size="md" />
      </button>

      {open && (
        <>
          <div className="fixed inset-0 z-40" onClick={close} aria-hidden="true" />
          <div
            ref={menuRef}
            role="menu"
            tabIndex={-1}
            aria-label="Account"
            className="account-menu absolute right-0 top-full z-50 mt-2 w-60 rounded-md border border-warm-border py-1"
          >
            <div className="border-b border-warm-border px-4 py-3">
              <p className="truncate text-sm font-semibold text-ink">{user.full_name}</p>
              <p className="text-xs text-neutral-600">{roleLabel}</p>
              <p className="truncate text-xs text-neutral-600">{user.email}</p>
            </div>
            <a
              href="/guide"
              target="_blank"
              rel="noopener noreferrer"
              role="menuitem"
              onClick={close}
              className="dashboard-touch flex min-h-[40px] w-full items-center gap-2 px-4 py-2 text-sm text-ink hover:bg-muted-bg"
            >
              User Guide
            </a>
            <button
              type="button"
              role="menuitem"
              onClick={handleLogout}
              className="dashboard-touch flex min-h-[40px] w-full items-center gap-2 px-4 py-2 text-sm text-[var(--status-danger-fg)] hover:bg-[var(--status-danger-bg)]"
            >
              Sign Out
            </button>
          </div>
        </>
      )}
    </div>
  );
}
