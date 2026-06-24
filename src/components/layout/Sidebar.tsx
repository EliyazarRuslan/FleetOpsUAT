'use client';

import { NavList } from './NavItems';
import type { Role } from '@/types/auth';

interface SidebarProps {
  userRoles: Role[];
  collapsed: boolean;
}

export default function Sidebar({ userRoles, collapsed }: SidebarProps) {
  return (
    <aside className={`hidden lg:flex flex-col bg-surface-raised text-charcoal shrink-0 border-r border-neutral-200 transition-all duration-200 ${collapsed ? 'w-16' : 'w-56'}`}>
      <div className={`relative flex h-16 items-center border-b border-neutral-200 ${collapsed ? 'justify-center px-2' : 'gap-3 px-5'}`}>
        <span className="absolute bottom-0 left-0 h-[2px] w-full bg-[var(--color-primary)]" aria-hidden />
        {/* eslint-disable-next-line @next/next/no-img-element -- small static brand SVG; Next Image is overkill and needs SVG config */}
        <img src="/goldbell-group-logo.svg" alt="Goldbell" className="size-8 shrink-0" />
        {!collapsed && (
          <div className="flex flex-col leading-none">
            <span className="text-xs font-bold uppercase tracking-eyebrow text-[var(--color-primary)]">Goldbell</span>
            <span className="font-display mt-0.5 text-sm font-extrabold tracking-tight text-charcoal">FleetOps</span>
          </div>
        )}
      </div>

      <nav className={`flex-1 overflow-y-auto py-4 space-y-1 ${collapsed ? 'px-2' : 'px-3'}`}>
        <NavList userRoles={userRoles} variant="sidebar" collapsed={collapsed} />
      </nav>

      {!collapsed && (
        <div className="border-t border-neutral-200 px-5 py-3">
          <p className="text-xs uppercase tracking-eyebrow text-neutral-400">Goldbell · Est. 1980</p>
        </div>
      )}
    </aside>
  );
}
