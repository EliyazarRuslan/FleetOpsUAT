'use client';

import Dialog from '@/components/ui/Dialog';
import { NavList } from './NavItems';
import type { Role } from '@/types/auth';

interface MobileNavProps {
  userRoles: Role[];
  isOpen: boolean;
  onClose: () => void;
}

export default function MobileNav({ userRoles, isOpen, onClose }: MobileNavProps) {
  return (
    <div className="lg:hidden">
      <Dialog
        isOpen={isOpen}
        onClose={onClose}
        variant="drawer-left"
        ariaLabel="Main navigation"
        className="bg-surface-raised text-charcoal shadow-2xl w-72 max-w-[90vw]"
      >
        <div className="flex h-16 items-center justify-between gap-3 px-5 border-b border-neutral-200">
          <div className="flex items-center gap-3">
            <div className="flex size-8 items-center justify-center rounded-lg bg-primary/20">
              <svg className="size-4 text-primary" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M8.25 18.75a1.5 1.5 0 01-3 0m3 0a1.5 1.5 0 00-3 0m3 0h6m-9 0H3.375a1.125 1.125 0 01-1.125-1.125V14.25m17.25 4.5a1.5 1.5 0 01-3 0m3 0a1.5 1.5 0 00-3 0m3 0h1.125c.621 0 1.125-.504 1.125-1.125v-3.026a2.999 2.999 0 00-.879-2.121l-2.17-2.17A3 3 0 0014.88 9H13.5m-6 0V6.375c0-.621.504-1.125 1.125-1.125h5.25c.621 0 1.125.504 1.125 1.125V9m-6 0h6" />
              </svg>
            </div>
            <span className="text-sm font-bold tracking-tight">FleetOps</span>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg text-neutral-500 hover:bg-neutral-50 hover:text-charcoal"
            aria-label="Close navigation"
          >
            <svg className="size-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
            </svg>
          </button>
        </div>

        <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-1">
          <NavList userRoles={userRoles} variant="sheet" onItemClick={onClose} />
        </nav>
      </Dialog>
    </div>
  );
}
