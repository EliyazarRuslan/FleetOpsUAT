'use client';

/**
 * BacklogDrawer — shell around <BacklogRail>.
 *
 * Desktop (>= lg): fixed right-side drawer (320px) with a chevron toggle.
 *   Collapsed state persists to localStorage key "cc.backlog.collapsed"
 *   and shrinks the rail to a 40px edge with just a chevron.
 *
 * Mobile (< lg): floating button (bottom-right, above the chat bubble)
 *   opens a bottom sheet with the full backlog. Closed by default.
 *
 * Overlay coordination: registers with <OverlayProvider> under the
 * name "backlog" so opening it closes chat/account, and vice-versa.
 */

import { useEffect, useState, type ReactNode } from 'react';
import { useOverlay } from '@/components/providers/OverlayProvider';

const STORAGE_KEY = 'cc.backlog.collapsed';

interface BacklogDrawerProps {
  children: ReactNode;
}

export default function BacklogDrawer({ children }: BacklogDrawerProps) {
  const { activeOverlay, setActiveOverlay } = useOverlay();
  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [hydrated, setHydrated] = useState(false);

  // Hydrate desktop collapsed state
  useEffect(() => {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw !== null) setCollapsed(raw === 'true');
    } catch {
      /* ignore */
    }
    setHydrated(true);
  }, []);

  // Persist desktop collapsed state
  useEffect(() => {
    if (!hydrated) return;
    try {
      localStorage.setItem(STORAGE_KEY, String(collapsed));
    } catch {
      /* ignore */
    }
  }, [collapsed, hydrated]);

  // When another overlay becomes active on mobile, close this one
  useEffect(() => {
    if (mobileOpen && activeOverlay !== 'backlog') {
      setMobileOpen(false);
    }
  }, [activeOverlay, mobileOpen]);

  // ESC closes mobile sheet
  useEffect(() => {
    if (!mobileOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setMobileOpen(false);
        setActiveOverlay(null);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [mobileOpen, setActiveOverlay]);

  const openMobile = () => {
    setMobileOpen(true);
    setActiveOverlay('backlog');
  };
  const closeMobile = () => {
    setMobileOpen(false);
    setActiveOverlay(null);
  };

  return (
    <>
      {/* ─── Desktop: fixed right-side rail ─── */}
      <aside
        aria-label="Backlog drawer"
        className={`hidden lg:flex fixed top-16 bottom-0 right-0 z-30 flex-col border-l border-[#E8E0D8] bg-white transition-[width] duration-200 ${
          collapsed ? 'w-10' : 'w-[320px]'
        }`}
      >
        <button
          type="button"
          onClick={() => setCollapsed((v) => !v)}
          aria-label={collapsed ? 'Expand backlog' : 'Collapse backlog'}
          aria-expanded={!collapsed}
          title={collapsed ? 'Expand backlog' : 'Collapse backlog'}
          className="absolute -left-3 top-4 z-10 flex h-7 w-7 items-center justify-center rounded-full border border-[#E8E0D8] bg-white text-charcoal shadow-sm transition-colors hover:bg-neutral-50"
        >
          <svg
            className={`h-3.5 w-3.5 transition-transform ${collapsed ? '' : 'rotate-180'}`}
            fill="none"
            viewBox="0 0 24 24"
            stroke="currentColor"
            strokeWidth={2}
            aria-hidden="true"
          >
            <path strokeLinecap="round" strokeLinejoin="round" d="M15.75 19.5L8.25 12l7.5-7.5" />
          </svg>
        </button>

        {collapsed ? (
          <div className="flex flex-1 flex-col items-center justify-start pt-14">
            <span className="select-none text-[10px] font-semibold uppercase tracking-[0.12em] text-neutral-500 [writing-mode:vertical-rl]">
              Backlog
            </span>
          </div>
        ) : (
          <div className="flex-1 overflow-y-auto p-3">{children}</div>
        )}
      </aside>

      {/* ─── Mobile: floating trigger (stacked above chat bubble) ─── */}
      <button
        type="button"
        onClick={mobileOpen ? closeMobile : openMobile}
        aria-label={mobileOpen ? 'Close backlog' : 'Open backlog'}
        aria-expanded={mobileOpen}
        style={{
          bottom: 'calc(max(1rem, env(safe-area-inset-bottom)) + 3.75rem)',
          right: 'max(1rem, env(safe-area-inset-right))',
        }}
        className="fixed z-40 flex h-11 w-11 items-center justify-center rounded-full border border-[#E8E0D8] bg-white text-charcoal shadow-lg transition-transform hover:scale-105 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-charcoal/40 focus-visible:ring-offset-2 lg:hidden"
      >
        <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.6} aria-hidden="true">
          <path strokeLinecap="round" strokeLinejoin="round" d="M3.75 6.75h16.5M3.75 12h16.5m-16.5 5.25h16.5" />
        </svg>
      </button>

      {/* ─── Mobile: bottom sheet ─── */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden" role="dialog" aria-label="Backlog">
          <div
            className="absolute inset-0 bg-charcoal/30"
            onClick={closeMobile}
            aria-hidden
          />
          <div
            className="absolute inset-x-0 bottom-0 flex max-h-[85dvh] flex-col rounded-t-2xl border border-[#E8E0D8] bg-white shadow-2xl"
            style={{ paddingBottom: 'env(safe-area-inset-bottom)' }}
          >
            <div className="flex items-center justify-between border-b border-neutral-100 px-4 py-3">
              <div>
                <p className="text-[11px] font-semibold uppercase tracking-[0.08em] text-slate-500">
                  Backlog
                </p>
                <p className="text-sm font-semibold text-charcoal">Wait list &amp; rentals</p>
              </div>
              <button
                type="button"
                onClick={closeMobile}
                aria-label="Close backlog"
                className="interactive rounded-md p-1 text-neutral-500 hover:bg-neutral-100"
              >
                <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} aria-hidden="true">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
                </svg>
              </button>
            </div>
            <div className="flex-1 overflow-y-auto p-3">{children}</div>
          </div>
        </div>
      )}
    </>
  );
}
