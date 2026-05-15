'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { cn } from '@/lib/utils';
import type { Role } from '@/types/auth';

export type NavGroup = 'core' | 'operations' | 'finance' | 'admin';

interface NavItem {
  href: string;
  label: string;
  icon: string;
  roles?: Role[];
  group?: NavGroup;
}

export const NAV_ITEMS: NavItem[] = [
  // Core
  { href: '/command-center', label: 'Command Center', icon: 'M3 12l2-2m0 0l7-7 7 7M5 10v10a1 1 0 001 1h3m10-11l2 2m-2-2v10a1 1 0 01-1 1h-3m-6 0a1 1 0 001-1v-4a1 1 0 011-1h2a1 1 0 011 1v4a1 1 0 001 1m-6 0h6', group: 'core' },
  { href: '/fleet', label: 'Fleet', icon: 'M8.25 18.75a1.5 1.5 0 01-3 0m3 0a1.5 1.5 0 00-3 0m3 0h6m-9 0H3.375a1.125 1.125 0 01-1.125-1.125V14.25m17.25 4.5a1.5 1.5 0 01-3 0m3 0a1.5 1.5 0 00-3 0m3 0h1.125c.621 0 1.125-.504 1.125-1.125v-3.026a2.999 2.999 0 00-.879-2.121l-2.17-2.17A3 3 0 0014.88 9H13.5m-6 0V6.375c0-.621.504-1.125 1.125-1.125h5.25c.621 0 1.125.504 1.125 1.125V9m-6 0h6', group: 'core' },
  { href: '/bookings', label: 'Bookings', icon: 'M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z', group: 'core' },
  { href: '/customers', label: 'Customers', icon: 'M17 20h5v-2a3 3 0 00-5.356-1.857M17 20H7m10 0v-2c0-.656-.126-1.283-.356-1.857M7 20H2v-2a3 3 0 015.356-1.857M7 20v-2c0-.656.126-1.283.356-1.857m0 0a5.002 5.002 0 019.288 0M15 7a3 3 0 11-6 0 3 3 0 016 0zm6 3a2 2 0 11-4 0 2 2 0 014 0zM7 10a2 2 0 11-4 0 2 2 0 014 0z', group: 'core' },

  // Operations
  { href: '/accidents', label: 'Accidents', icon: 'M12 9v3.75m-9.303 3.376c-.866 1.5.217 3.374 1.948 3.374h14.71c1.73 0 2.813-1.874 1.948-3.374L13.949 3.378c-.866-1.5-3.032-1.5-3.898 0L2.697 16.126ZM12 15.75h.008v.008H12v-.008Z', roles: ['super_admin', 'branch_manager', 'customer_service', 'rental_officer', 'recovery_team', 'cce'], group: 'operations' },
  { href: '/recoveries', label: 'Recoveries', icon: 'M13 10V3L4 14h7v7l9-11h-7z', roles: ['super_admin', 'branch_manager', 'customer_service', 'rental_officer', 'recovery_team'], group: 'operations' },
  { href: '/inspections', label: 'Inspections', icon: 'M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2m-6 9l2 2 4-4', roles: ['super_admin', 'branch_manager', 'rental_officer', 'inspector'], group: 'operations' },
  { href: '/workshop', label: 'Workshop', icon: 'M19 11H5m14 0a2 2 0 012 2v6a2 2 0 01-2 2H5a2 2 0 01-2-2v-6a2 2 0 012-2m14 0V9a2 2 0 00-2-2M5 11V9a2 2 0 012-2m0 0V5a2 2 0 012-2h6a2 2 0 012 2v2M7 7h10', roles: ['super_admin', 'branch_manager', 'rental_officer', 'workshop_staff', 'inspector'], group: 'operations' },
  { href: '/job-completed', label: 'Job Completed', icon: 'M5 13l4 4L19 7', roles: ['super_admin', 'branch_manager', 'customer_service', 'rental_officer', 'traffic_controller', 'cce'], group: 'operations' },
  { href: '/repair-completed', label: 'Repair Completed', icon: 'M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z', roles: ['super_admin', 'branch_manager', 'rental_officer', 'workshop_staff', 'inspector'], group: 'operations' },
  { href: '/wash-jobs', label: 'Wash Jobs', icon: 'M20 7l-8-4-8 4m16 0l-8 4m8-4v10l-8 4m0-10L4 7m8 4v10M4 7v10l8 4', roles: ['super_admin', 'branch_manager', 'rental_officer', 'wash_vendor', 'inspector'], group: 'operations' },
  { href: '/traffic', label: 'Traffic', icon: 'M9 20l-5.447-2.724A1 1 0 013 16.382V5.618a1 1 0 011.447-.894L9 7m0 13l6-3m-6 3V7m6 10l4.553 2.276A1 1 0 0021 18.382V7.618a1 1 0 00-.553-.894L15 4m0 13V4m0 0L9 7', roles: ['super_admin', 'branch_manager', 'rental_officer', 'traffic_controller'], group: 'operations' },
  { href: '/replacements', label: 'Replacement Pool', icon: 'M8 7h12m0 0l-4-4m4 4l-4 4m0 6H4m0 0l4 4m-4-4l4-4', roles: ['super_admin', 'branch_manager', 'rental_officer', 'customer_service'], group: 'operations' },

  // Finance
  { href: '/quotations', label: 'Quotations', icon: 'M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z', roles: ['super_admin', 'branch_manager', 'customer_service', 'finance'], group: 'finance' },
  { href: '/incentives', label: 'Incentives', icon: 'M12 8c-1.657 0-3 .895-3 2s1.343 2 3 2 3 .895 3 2-1.343 2-3 2m0-8c1.11 0 2.08.402 2.599 1M12 8V7m0 1v8m0 0v1m0-1c-1.11 0-2.08-.402-2.599-1M21 12a9 9 0 11-18 0 9 9 0 0118 0z', roles: ['super_admin', 'branch_manager', 'finance', 'cce'], group: 'finance' },

  // Admin
  { href: '/analytics', label: 'Analytics', icon: 'M9 19v-6a2 2 0 00-2-2H5a2 2 0 00-2 2v6a2 2 0 002 2h2a2 2 0 002-2zm0 0V9a2 2 0 012-2h2a2 2 0 012 2v10m-6 0a2 2 0 002 2h2a2 2 0 002-2m0 0V5a2 2 0 012-2h2a2 2 0 012 2v14a2 2 0 01-2 2h-2a2 2 0 01-2-2z', roles: ['super_admin', 'branch_manager', 'finance'], group: 'admin' },
  { href: '/ai', label: 'AI Insights', icon: 'M9.663 17h4.673M12 3v1m6.364 1.636l-.707.707M21 12h-1M4 12H3m3.343-5.657l-.707-.707m2.828 9.9a5 5 0 117.072 0l-.548.547A3.374 3.374 0 0014 18.469V19a2 2 0 11-4 0v-.531c0-.895-.356-1.754-.988-2.386l-.548-.547z', roles: ['super_admin', 'branch_manager'], group: 'admin' },
  { href: '/settings', label: 'Settings', icon: 'M10.325 4.317c.426-1.756 2.924-1.756 3.35 0a1.724 1.724 0 002.573 1.066c1.543-.94 3.31.826 2.37 2.37a1.724 1.724 0 001.066 2.573c1.756.426 1.756 2.924 0 3.35a1.724 1.724 0 00-1.066 2.573c.94 1.543-.826 3.31-2.37 2.37a1.724 1.724 0 00-2.573 1.066c-.426 1.756-2.924 1.756-3.35 0a1.724 1.724 0 00-2.573-1.066c-1.543.94-3.31-.826-2.37-2.37a1.724 1.724 0 00-1.066-2.573c-1.756-.426-1.756-2.924 0-3.35a1.724 1.724 0 001.066-2.573c-.94-1.543.826-3.31 2.37-2.37.996.608 2.296.07 2.572-1.065z', roles: ['super_admin'], group: 'admin' },
];

export const GROUP_LABELS: Record<NavGroup, string> = {
  core: 'Core',
  operations: 'Operations',
  finance: 'Finance',
  admin: 'Admin',
};

export function useVisibleNav(userRole: Role): NavItem[] {
  return NAV_ITEMS.filter((item) => !item.roles || item.roles.includes(userRole));
}

interface NavListProps {
  userRole: Role;
  onItemClick?: () => void;
  variant?: 'sidebar' | 'sheet';
  collapsed?: boolean;
}

export function NavList({ userRole, onItemClick, variant = 'sidebar', collapsed = false }: NavListProps) {
  const pathname = usePathname();
  const items = useVisibleNav(userRole);

  const grouped = items.reduce<Record<string, NavItem[]>>((acc, item) => {
    const group = item.group ?? 'core';
    acc[group] = acc[group] || [];
    acc[group].push(item);
    return acc;
  }, {});

  const groupOrder: NavGroup[] = ['core', 'operations', 'finance', 'admin'];

  return (
    <>
      {groupOrder.map((group) => {
        const groupItems = grouped[group];
        if (!groupItems?.length) return null;
        return (
          <div key={group} className="mb-1">
            {!collapsed && group !== 'core' && (
              <div className="px-3 pt-3 pb-1">
                <span className="text-xs font-bold text-neutral-400 uppercase tracking-section">
                  {GROUP_LABELS[group]}
                </span>
              </div>
            )}
            <div className="space-y-0.5">
              {groupItems.map((item) => {
                const isActive =
                  item.href === '/command-center'
                    ? pathname === '/' || pathname.startsWith('/command-center')
                    : pathname.startsWith(item.href);

                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    onClick={onItemClick}
                    aria-current={isActive ? 'page' : undefined}
                    title={collapsed ? item.label : undefined}
                    className={cn(
                      'group relative flex items-center rounded-lg text-sm font-medium transition-colors',
                      // Touch-friendly height: 44px on mobile drawer, 40px on desktop sidebar
                      variant === 'sheet' ? 'min-h-[44px] py-2.5' : 'min-h-[40px]',
                      collapsed ? 'justify-center px-2 py-2' : 'gap-3 px-3 py-2',
                      isActive
                        ? 'bg-neutral-100 text-charcoal'
                        : 'text-neutral-600 hover:bg-neutral-50 hover:text-charcoal',
                    )}
                  >
                    {isActive && !collapsed && (
                      <span className="absolute left-0 top-1/2 -translate-y-1/2 w-[3px] h-5 bg-primary rounded-r-full" />
                    )}
                    <svg
                      className={cn(
                        'h-5 w-5 shrink-0 transition-colors',
                        isActive ? 'text-primary' : 'text-neutral-500 group-hover:text-charcoal',
                      )}
                      fill="none"
                      viewBox="0 0 24 24"
                      stroke="currentColor"
                      strokeWidth={1.5}
                    >
                      <path strokeLinecap="round" strokeLinejoin="round" d={item.icon} />
                    </svg>
                    {!collapsed && <span className={isActive ? 'font-semibold' : ''}>{item.label}</span>}
                  </Link>
                );
              })}
            </div>
          </div>
        );
      })}
    </>
  );
}
