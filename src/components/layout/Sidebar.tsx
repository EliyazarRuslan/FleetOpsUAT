'use client';

import { NavList } from './NavItems';
import type { Role } from '@/types/auth';

import { TENANT } from '@/lib/tenant';
interface SidebarProps {
  userRoles: Role[];
  collapsed: boolean;
}

export default function Sidebar({ userRoles, collapsed }: SidebarProps) {
  return (
    <aside className={`dashboard-shell hidden lg:flex flex-col shrink-0 border-r transition-all duration-200 ${collapsed ? 'w-16' : 'w-60'}`}>
      <div className={`shell-divider relative flex h-16 items-center border-b ${collapsed ? 'justify-center px-2' : 'gap-3 px-5'}`}>
        {/* eslint-disable-next-line @next/next/no-img-element -- small static brand SVG; Next Image is overkill and needs SVG config */}
        <img src={TENANT.logo.svg} alt={TENANT.name} className="size-8 shrink-0" />
        {!collapsed && (
          <div className="flex flex-col leading-none">
            <span className="text-xs font-semibold text-[var(--color-primary-on-dark)]">{TENANT.name}</span>
            <span className="mt-0.5 text-sm font-extrabold">FleetOps</span>
          </div>
        )}
      </div>

      <nav className={`min-h-0 flex-1 basis-0 overflow-y-auto overscroll-contain touch-pan-y py-4 space-y-1 ${collapsed ? 'px-2' : 'px-3'}`}>
        <NavList userRoles={userRoles} variant="sidebar" collapsed={collapsed} />
      </nav>

    </aside>
  );
}
