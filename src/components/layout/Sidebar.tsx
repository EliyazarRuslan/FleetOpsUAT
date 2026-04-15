'use client';

import { NavList } from './NavItems';
import type { Role } from '@/types/auth';

interface SidebarProps {
  userRole: Role;
  collapsed: boolean;
}

export default function Sidebar({ userRole, collapsed }: SidebarProps) {
  return (
    <aside className={`hidden md:flex flex-col bg-sidebar-bg text-white shrink-0 transition-all duration-200 ${collapsed ? 'w-16' : 'w-56'}`}>
      <div className={`flex h-16 items-center border-b border-white/5 ${collapsed ? 'justify-center px-2' : 'gap-3 px-5'}`}>
        <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-primary/20 shrink-0">
          <svg className="h-4 w-4 text-primary" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}>
            <path strokeLinecap="round" strokeLinejoin="round" d="M8.25 18.75a1.5 1.5 0 01-3 0m3 0a1.5 1.5 0 00-3 0m3 0h6m-9 0H3.375a1.125 1.125 0 01-1.125-1.125V14.25m17.25 4.5a1.5 1.5 0 01-3 0m3 0a1.5 1.5 0 00-3 0m3 0h1.125c.621 0 1.125-.504 1.125-1.125v-3.026a2.999 2.999 0 00-.879-2.121l-2.17-2.17A3 3 0 0014.88 9H13.5m-6 0V6.375c0-.621.504-1.125 1.125-1.125h5.25c.621 0 1.125.504 1.125 1.125V9m-6 0h6" />
          </svg>
        </div>
        {!collapsed && <span className="text-sm font-bold tracking-tight whitespace-nowrap">FleetOps</span>}
      </div>

      <nav className={`flex-1 overflow-y-auto py-4 space-y-1 ${collapsed ? 'px-2' : 'px-3'}`}>
        <NavList userRole={userRole} variant="sidebar" collapsed={collapsed} />
      </nav>

      {!collapsed && (
        <div className="border-t border-white/5 px-5 py-3">
          <p className="text-[11px] text-white/40 font-medium">FleetOps</p>
        </div>
      )}
    </aside>
  );
}
