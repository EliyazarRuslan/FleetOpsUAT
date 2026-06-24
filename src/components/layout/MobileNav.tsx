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
            {/* eslint-disable-next-line @next/next/no-img-element -- small static brand SVG; Next Image is overkill and needs SVG config */}
            <img src="/goldbell-group-logo.svg" alt="Goldbell" className="size-8 shrink-0" />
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
