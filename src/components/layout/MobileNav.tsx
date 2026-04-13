'use client';

import { NavList } from './NavItems';
import type { Role } from '@/types/auth';

interface MobileNavProps {
  userRole: Role;
  isOpen: boolean;
  onClose: () => void;
}

export default function MobileNav({ userRole, isOpen, onClose }: MobileNavProps) {
  if (!isOpen) return null;

  return (
    <>
      <div className="fixed inset-0 z-40 bg-black/40 md:hidden" onClick={onClose} aria-hidden />
      <aside
        className="fixed left-0 top-0 bottom-0 z-50 flex w-72 flex-col bg-sidebar-bg text-white md:hidden"
        role="dialog"
        aria-label="Main navigation"
      >
        <div className="flex h-16 items-center justify-between gap-3 px-5 border-b border-white/5">
          <div className="flex items-center gap-3">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-primary/20">
              <svg className="h-4 w-4 text-primary" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M8.25 18.75a1.5 1.5 0 01-3 0m3 0a1.5 1.5 0 00-3 0m3 0h6m-9 0H3.375a1.125 1.125 0 01-1.125-1.125V14.25m17.25 4.5a1.5 1.5 0 01-3 0m3 0a1.5 1.5 0 00-3 0m3 0h1.125c.621 0 1.125-.504 1.125-1.125v-3.026a2.999 2.999 0 00-.879-2.121l-2.17-2.17A3 3 0 0014.88 9H13.5m-6 0V6.375c0-.621.504-1.125 1.125-1.125h5.25c.621 0 1.125.504 1.125 1.125V9m-6 0h6" />
              </svg>
            </div>
            <span className="text-sm font-bold tracking-tight">FleetOps</span>
          </div>
          <button
            onClick={onClose}
            className="inline-flex h-10 w-10 items-center justify-center rounded-lg text-white/60 hover:bg-white/5 hover:text-white"
            aria-label="Close navigation"
          >
            <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
            </svg>
          </button>
        </div>

        <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-1">
          <NavList userRole={userRole} variant="sheet" onItemClick={onClose} />
        </nav>
      </aside>
    </>
  );
}
