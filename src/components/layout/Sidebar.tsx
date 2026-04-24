'use client';

import { NavList } from './NavItems';
import type { Role } from '@/types/auth';

interface SidebarProps {
  userRole: Role;
  collapsed: boolean;
}

export default function Sidebar({ userRole, collapsed }: SidebarProps) {
  return (
    <aside className={`hidden lg:flex flex-col bg-sidebar-bg text-white shrink-0 border-r border-white/5 transition-all duration-200 ${collapsed ? 'w-16' : 'w-56'}`}>
      <div className={`relative flex h-16 items-center border-b border-white/5 ${collapsed ? 'justify-center px-2' : 'gap-3 px-5'}`}>
        <span className="absolute bottom-0 left-0 h-[2px] w-full bg-[var(--color-primary)]" aria-hidden />
        <div className="font-display flex h-8 w-8 shrink-0 items-center justify-center rounded-sm bg-[var(--color-primary)] text-xs font-black leading-none text-black">
          GB
        </div>
        {!collapsed && (
          <div className="flex flex-col leading-none">
            <span className="text-xs font-bold uppercase tracking-eyebrow text-[var(--color-primary)]">Goldbell</span>
            <span className="font-display mt-0.5 text-sm font-extrabold tracking-tight">FleetOps</span>
          </div>
        )}
      </div>

      <nav className={`flex-1 overflow-y-auto py-4 space-y-1 ${collapsed ? 'px-2' : 'px-3'}`}>
        <NavList userRole={userRole} variant="sidebar" collapsed={collapsed} />
      </nav>

      {!collapsed && (
        <div className="border-t border-white/5 px-5 py-3">
          <p className="text-xs uppercase tracking-eyebrow text-white/40">Goldbell · Est. 1980</p>
        </div>
      )}
    </aside>
  );
}
