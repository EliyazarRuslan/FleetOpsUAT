import type { Role } from '@/types/auth';
import { preopenQcEnabledInBrowserBundle } from '@/lib/preopen/flag';
import { PREOPEN_VIEW_ROLES } from '@/lib/preopen/permissions';

export type NavGroup = 'today' | 'fleet' | 'records' | 'team' | 'finance' | 'insights' | 'admin';

export interface NavItem {
  href: string;
  label: string;
  icon: string;
  /**
   * Legacy-mode visibility only. Access Control v2 ignores these lists entirely
   * and derives visibility from fc_field_permissions via GET /api/me/nav — see
   * useVisibleNav and docs/access-control-redesign.md. They are kept as the
   * rollback path: deleting the seeded `__policy__` marker row returns the app
   * to these lists. Don't add roles here to grant access under v2.
   */
  roles?: Role[];
  group: NavGroup;
  /**
   * Shown only when GET /api/me/nav lists the href, in both modes (and never
   * on the first paint). For a surface the browser bundle cannot judge alone:
   * Pre-Open QC needs its flag AND its schema, which only the server sees.
   */
  serverGated?: boolean;
}

export const NAV_ITEMS: NavItem[] = [
  // ── today ──
  { href: '/command-center', label: 'Command Center', icon: 'M3 12l2-2m0 0l7-7 7 7M5 10v10a1 1 0 001 1h3m10-11l2 2m-2-2v10a1 1 0 01-1 1h-3m-6 0a1 1 0 001-1v-4a1 1 0 011-1h2a1 1 0 011 1v4a1 1 0 001 1m-6 0h6', group: 'today' },
  { href: '/recoveries', label: 'Recovery & Breakdown', icon: 'M13 10V3L4 14h7v7l9-11h-7z', roles: ['super_admin', 'branch_manager', 'customer_service', 'rental_officer', 'recovery_team', 'cce'], group: 'today' },
  { href: '/workshop', label: 'Workshop', icon: 'M19 11H5m14 0a2 2 0 012 2v6a2 2 0 01-2 2H5a2 2 0 01-2-2v-6a2 2 0 012-2m14 0V9a2 2 0 00-2-2M5 11V9a2 2 0 012-2m0 0V5a2 2 0 012-2h6a2 2 0 012 2v2M7 7h10', roles: ['super_admin', 'branch_manager', 'rental_officer', 'workshop_staff', 'inspector'], group: 'today' },
  { href: '/accidents', label: 'Accident', icon: 'M12 9v3.75m-9.303 3.376c-.866 1.5.217 3.374 1.948 3.374h14.71c1.73 0 2.813-1.874 1.948-3.374L13.949 3.378c-.866-1.5-3.032-1.5-3.898 0L2.697 16.126zM12 15.75h.007v.008H12v-.008z', roles: ['super_admin', 'branch_manager', 'rental_officer', 'customer_service', 'cce'], group: 'today' },
  { href: '/limousine', label: 'Limousine Services', icon: 'M3 13.5h18m-16.5 0V9.75A2.25 2.25 0 016.75 7.5h10.5a2.25 2.25 0 012.25 2.25v3.75M5.25 13.5v3.75m13.5-3.75v3.75M6.75 17.25h10.5M7.5 10.5h.008v.008H7.5V10.5zm9 0h.008v.008H16.5V10.5z', roles: ['super_admin', 'branch_manager', 'customer_service', 'rental_officer'], group: 'today' },
  { href: '/my-approvals', label: 'My Approvals', icon: 'M9 12.75l2.25 2.25 4.5-4.5M21 12a9 9 0 11-18 0 9 9 0 0118 0z', roles: ['super_admin', 'branch_manager', 'cce', 'customer_service', 'finance'], group: 'today' },
  // ── fleet ──
  { href: '/fleet', label: 'Fleet', icon: 'M8.25 18.75a1.5 1.5 0 01-3 0m3 0a1.5 1.5 0 00-3 0m3 0h6m-9 0H3.375a1.125 1.125 0 01-1.125-1.125V14.25m17.25 4.5a1.5 1.5 0 01-3 0m3 0a1.5 1.5 0 00-3 0m3 0h1.125c.621 0 1.125-.504 1.125-1.125v-3.026a2.999 2.999 0 00-.879-2.121l-2.17-2.17A3 3 0 0014.88 9H13.5m-6 0V6.375c0-.621.504-1.125 1.125-1.125h5.25c.621 0 1.125.504 1.125 1.125V9m-6 0h6', group: 'fleet' },
  { href: '/replacements', label: 'Replacements', icon: 'M8 7h12m0 0l-4-4m4 4l-4 4m0 6H4m0 0l4 4m-4-4l4-4', roles: ['super_admin', 'branch_manager', 'rental_officer', 'customer_service'], group: 'fleet' },
  { href: '/maintenance', label: 'Preventive Maintenance', icon: 'M21.75 6.75a4.5 4.5 0 01-4.884 4.484c-1.076-.091-2.264.071-2.95.904l-7.152 8.684a2.548 2.548 0 11-3.586-3.586l8.684-7.152c.833-.686.995-1.874.904-2.95a4.5 4.5 0 016.336-4.486l-3.276 3.276a3.004 3.004 0 002.25 2.25l3.276-3.276c.256.565.398 1.192.398 1.852zM4.867 19.125h.008v.008h-.008v-.008z', roles: ['super_admin'], group: 'fleet' },
  { href: '/vehicle-history', label: 'Vehicle History', icon: 'M12 6v6h4.5m4.5 0a9 9 0 11-18 0 9 9 0 0118 0z', roles: ['super_admin', 'branch_manager', 'cce', 'customer_service', 'rental_officer', 'traffic_controller', 'recovery_team'], group: 'fleet' },
  { href: '/vehicle-checks', label: 'Vehicle Checks', icon: 'M11.35 3.836c-.065.21-.1.433-.1.664 0 .414.336.75.75.75h4.5a.75.75 0 00.75-.75 2.25 2.25 0 00-.1-.664m-5.8 0A2.251 2.251 0 0113.5 2.25H15c1.012 0 1.867.668 2.15 1.586m-5.8 0c-.376.023-.75.05-1.124.08C9.095 4.01 8.25 4.973 8.25 6.108V8.25m8.9-4.414c.376.023.75.05 1.124.08 1.131.094 1.976 1.057 1.976 2.192V16.5A2.25 2.25 0 0118 18.75h-2.25m-7.5-10.5H4.875c-.621 0-1.125.504-1.125 1.125v11.25c0 .621.504 1.125 1.125 1.125h9.75c.621 0 1.125-.504 1.125-1.125V18.75m-7.5-10.5h6.375c.621 0 1.125.504 1.125 1.125v9.375m-8.25-3l1.5 1.5 3-3.75', roles: ['super_admin', 'branch_manager', 'cce', 'customer_service', 'rental_officer', 'traffic_controller', 'recovery_team'], group: 'fleet' },
  // Pre-open readiness & QC sign-off (spec 2026-11-02 §9) — listed only while the flag is on.
  // Roles are the spec view roles, so the legacy nav never offers a page whose API answers 403.
  // Server-gated: with the flag on but the schema not applied yet, /api/me/nav leaves it out (HARD RULE 4).
  ...(preopenQcEnabledInBrowserBundle()
    ? [{ href: '/pre-open', label: 'Pre-Open QC', icon: 'M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2m-6 9l2 2 4-4', roles: ['super_admin' as const, ...PREOPEN_VIEW_ROLES], group: 'fleet' as const, serverGated: true }]
    : []),
  { href: '/utilization', label: 'Vehicle Utilization', icon: 'M3 13.125C3 12.504 3.504 12 4.125 12h2.25c.621 0 1.125.504 1.125 1.125v6.75C7.5 20.496 6.996 21 6.375 21h-2.25A1.125 1.125 0 013 19.875v-6.75zM9.75 8.625c0-.621.504-1.125 1.125-1.125h2.25c.621 0 1.125.504 1.125 1.125v11.25c0 .621-.504 1.125-1.125 1.125h-2.25a1.125 1.125 0 01-1.125-1.125V8.625zM16.5 4.125c0-.621.504-1.125 1.125-1.125h2.25C20.496 3 21 3.504 21 4.125v15.75c0 .621-.504 1.125-1.125 1.125h-2.25a1.125 1.125 0 01-1.125-1.125V4.125z', roles: ['super_admin', 'branch_manager', 'finance'], group: 'fleet' },
  // ── records ──
  { href: '/job-completed', label: 'Job Completed', icon: 'M5 13l4 4L19 7', roles: ['super_admin', 'branch_manager', 'customer_service', 'rental_officer', 'traffic_controller', 'cce'], group: 'records' },
  { href: '/recovery-completed', label: 'Recovery Completed', icon: 'M10.125 2.25h-4.5c-.621 0-1.125.504-1.125 1.125v17.25c0 .621.504 1.125 1.125 1.125h12.75c.621 0 1.125-.504 1.125-1.125v-9M10.125 2.25h.375a9 9 0 019 9v.375M10.125 2.25A3.375 3.375 0 0113.5 5.625v1.5c0 .621.504 1.125 1.125 1.125h1.5a3.375 3.375 0 013.375 3.375M9 15l2.25 2.25L15 12', roles: ['super_admin', 'branch_manager', 'customer_service', 'rental_officer', 'recovery_team', 'cce'], group: 'records' },
  { href: '/customers', label: 'Customers', icon: 'M17 20h5v-2a3 3 0 00-5.356-1.857M17 20H7m10 0v-2c0-.656-.126-1.283-.356-1.857M7 20H2v-2a3 3 0 015.356-1.857M7 20v-2c0-.656.126-1.283.356-1.857m0 0a5.002 5.002 0 019.288 0M15 7a3 3 0 11-6 0 3 3 0 016 0zm6 3a2 2 0 11-4 0 2 2 0 014 0zM7 10a2 2 0 11-4 0 2 2 0 014 0z', group: 'records' },
  // ── team ──
  { href: '/breakdown-roster', label: 'Breakdown Roster', icon: 'M6.75 3v2.25M17.25 3v2.25M3 18.75V7.5a2.25 2.25 0 012.25-2.25h13.5A2.25 2.25 0 0121 7.5v11.25m-18 0A2.25 2.25 0 005.25 21h13.5A2.25 2.25 0 0021 18.75m-18 0v-7.5A2.25 2.25 0 015.25 9h13.5A2.25 2.25 0 0121 11.25v7.5M12 12.75h.008v.008H12v-.008zm0 3h.008v.008H12v-.008zm-3-3h.008v.008H9v-.008zm0 3h.008v.008H9v-.008zm6-3h.008v.008H15v-.008z', roles: ['super_admin', 'branch_manager', 'cce', 'customer_service', 'recovery_team'], group: 'team' },
  { href: '/traffic', label: 'Traffic', icon: 'M9 20l-5.447-2.724A1 1 0 013 16.382V5.618a1 1 0 011.447-.894L9 7m0 13l6-3m-6 3V7m6 10l4.553 2.276A1 1 0 0021 18.382V7.618a1 1 0 00-.553-.894L15 4m0 13V4m0 0L9 7', roles: ['super_admin', 'branch_manager', 'rental_officer', 'traffic_controller'], group: 'team' },
  // ── finance ──
  { href: '/quotations', label: 'Quotations', icon: 'M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z', roles: ['super_admin', 'branch_manager', 'customer_service', 'finance'], group: 'finance' },
  { href: '/incentives', label: 'Incentives', icon: 'M12 8c-1.657 0-3 .895-3 2s1.343 2 3 2 3 .895 3 2-1.343 2-3 2m0-8c1.11 0 2.08.402 2.599 1M12 8V7m0 1v8m0 0v1m0-1c-1.11 0-2.08-.402-2.599-1M21 12a9 9 0 11-18 0 9 9 0 0118 0z', roles: ['super_admin', 'branch_manager', 'finance', 'cce'], group: 'finance' },
  // ── insights ──
  { href: '/management-dashboard', label: 'Management Dashboard', icon: 'M3.75 6A2.25 2.25 0 016 3.75h2.25A2.25 2.25 0 0110.5 6v2.25a2.25 2.25 0 01-2.25 2.25H6a2.25 2.25 0 01-2.25-2.25V6zM3.75 15.75A2.25 2.25 0 016 13.5h2.25a2.25 2.25 0 012.25 2.25V18a2.25 2.25 0 01-2.25 2.25H6A2.25 2.25 0 013.75 18v-2.25zM13.5 6a2.25 2.25 0 012.25-2.25H18A2.25 2.25 0 0120.25 6v2.25A2.25 2.25 0 0118 10.5h-2.25a2.25 2.25 0 01-2.25-2.25V6zM13.5 15.75a2.25 2.25 0 012.25-2.25H18a2.25 2.25 0 012.25 2.25V18A2.25 2.25 0 0118 20.25h-2.25A2.25 2.25 0 0113.5 18v-2.25z', roles: ['super_admin', 'branch_manager', 'finance'], group: 'insights' },
  { href: '/analytics', label: 'Analytics', icon: 'M9 19v-6a2 2 0 00-2-2H5a2 2 0 00-2 2v6a2 2 0 002 2h2a2 2 0 002-2zm0 0V9a2 2 0 012-2h2a2 2 0 012 2v10m-6 0a2 2 0 002 2h2a2 2 0 002-2m0 0V5a2 2 0 012-2h2a2 2 0 012 2v14a2 2 0 01-2 2h-2a2 2 0 01-2-2z', roles: ['super_admin', 'branch_manager', 'finance'], group: 'insights' },
  { href: '/reports', label: 'Reports', icon: 'M19.5 14.25v-2.625a3.375 3.375 0 00-3.375-3.375h-1.5A1.125 1.125 0 0113.5 7.125v-1.5A3.375 3.375 0 0010.125 2.25H8.25m2.25 0H5.625c-.621 0-1.125.504-1.125 1.125v17.25c0 .621.504 1.125 1.125 1.125h12.75c.621 0 1.125-.504 1.125-1.125V11.25a9 9 0 00-9-9zM9 16.5v.75m3-3v3m3-4.5v4.5', roles: ['super_admin', 'branch_manager', 'finance'], group: 'insights' },
  { href: '/ai', label: 'AI Insights', icon: 'M9.663 17h4.673M12 3v1m6.364 1.636l-.707.707M21 12h-1M4 12H3m3.343-5.657l-.707-.707m2.828 9.9a5 5 0 117.072 0l-.548.547A3.374 3.374 0 0014 18.469V19a2 2 0 11-4 0v-.531c0-.895-.356-1.754-.988-2.386l-.548-.547z', roles: ['super_admin', 'branch_manager'], group: 'insights' },
  // ── admin ──
  { href: '/data-load', label: 'Data Load', icon: 'M3 16.5v2.25A2.25 2.25 0 005.25 21h13.5A2.25 2.25 0 0021 18.75V16.5M7.5 8.25L12 3.75m0 0l4.5 4.5M12 3.75v12.75', roles: ['super_admin'], group: 'admin' },
  // Company-wide public holiday calendar (fc_public_holidays) — referenced by payouts, timesheets, carry-forward and limousine pricing.
  { href: '/public-holidays', label: 'Public Holidays', icon: 'M6.75 3v2.25M17.25 3v2.25M3 18.75V7.5a2.25 2.25 0 012.25-2.25h13.5A2.25 2.25 0 0121 7.5v11.25m-18 0A2.25 2.25 0 005.25 21h13.5A2.25 2.25 0 0021 18.75m-18 0v-7.5A2.25 2.25 0 015.25 9h13.5A2.25 2.25 0 0121 11.25v7.5m-9-6h.008v.008H12v-.008z', roles: ['super_admin', 'branch_manager', 'finance'], group: 'admin' },
  { href: '/settings', label: 'Settings', icon: 'M10.325 4.317c.426-1.756 2.924-1.756 3.35 0a1.724 1.724 0 002.573 1.066c1.543-.94 3.31.826 2.37 2.37a1.724 1.724 0 001.066 2.573c1.756.426 1.756 2.924 0 3.35a1.724 1.724 0 00-1.066 2.573c.94 1.543-.826 3.31-2.37 2.37a1.724 1.724 0 00-2.573 1.066c-.426 1.756-2.924 1.756-3.35 0a1.724 1.724 0 00-2.573-1.066c-1.543.94-3.31-.826-2.37-2.37a1.724 1.724 0 00-1.066-2.573c-1.756-.426-1.756-2.924 0-3.35a1.724 1.724 0 001.066-2.573c-.94-1.543.826-3.31 2.37-2.37.996.608 2.296.07 2.572-1.065z', roles: ['super_admin'], group: 'admin' },
  // Retired pages (routes still resolve; kept out of the sidebar):
  // Core
  // Operations
  // Hidden from the sidebar 2026-08-18 (ops request) — page + permissions intact, direct URL still works:
  // { href: '/call-intakes', label: 'Call Intakes', icon: 'M2.25 6.75c0 8.284 6.716 15 15 15h2.25a2.25 2.25 0 002.25-2.25v-1.372c0-.516-.351-.966-.852-1.091l-4.423-1.106c-.44-.11-.902.055-1.173.417l-.97 1.293c-.282.376-.769.542-1.21.38a12.035 12.035 0 01-7.143-7.143c-.162-.441.004-.928.38-1.21l1.293-.97c.363-.271.527-.734.417-1.173L6.963 3.102a1.125 1.125 0 00-1.091-.852H4.5A2.25 2.25 0 002.25 4.5v2.25z', roles: ['super_admin', 'branch_manager', 'cce', 'customer_service'], group: 'today' },
  // Hidden from the sidebar 2026-08-18 (ops request) — page + permissions intact, direct URL still works:
  // { href: '/repair-completed', label: 'Repair Completed', icon: 'M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z', roles: ['super_admin', 'branch_manager', 'rental_officer', 'workshop_staff', 'inspector'], group: 'today' },
  // Hidden from the sidebar 2026-08-18 (ops request) — page + permissions intact, direct URL still works:
  // { href: '/wash-jobs', label: 'Wash Jobs', icon: 'M20 7l-8-4-8 4m16 0l-8 4m8-4v10l-8 4m0-10L4 7m8 4v10M4 7v10l8 4', roles: ['super_admin', 'branch_manager', 'rental_officer', 'wash_vendor', 'inspector'], group: 'today' },
  // Hidden from the sidebar 2026-08-18 (ops request) — page + permissions intact, direct URL still works:
  // { href: '/open-rentals', label: 'Open Rentals', icon: 'M15.75 5.25a3 3 0 013 3m3 0a6 6 0 01-7.029 5.912c-.563-.097-1.159.026-1.563.43L10.5 17.25H8.25v2.25H6v2.25H2.25v-2.818c0-.597.237-1.17.659-1.591l6.499-6.499c.404-.404.527-1 .43-1.563A6 6 0 1121.75 8.25z', roles: ['super_admin', 'branch_manager', 'cce', 'customer_service', 'sales_exec'], group: 'today' },
  // Hidden from the sidebar 2026-08-18 (ops request) — page + permissions intact, direct URL still works:
  // { href: '/close-rentals', label: 'Close Rentals', icon: 'M9 12.75L11.25 15 15 9.75M21 12a9 9 0 11-18 0 9 9 0 0118 0z', roles: ['super_admin', 'branch_manager', 'cce', 'customer_service', 'sales_exec'], group: 'today' },
  // Finance
  // Hidden from the sidebar 2026-08-18 (ops request) — page + permissions intact, direct URL still works:
  // { href: '/vouchers', label: 'Vouchers', icon: 'M11.42 15.17L17.25 21A2.652 2.652 0 0021 17.25l-5.877-5.877M11.42 15.17l2.496-3.03c.317-.384.74-.626 1.208-.766M11.42 15.17l-4.655 5.653a2.548 2.548 0 11-3.586-3.586l6.837-5.63m5.108-.233c.55-.164 1.163-.188 1.743-.14a4.5 4.5 0 004.486-6.336l-3.276 3.277a3.004 3.004 0 01-2.25-2.25l3.276-3.276a4.5 4.5 0 00-6.336 4.486c.091 1.076-.071 2.264-.904 2.95l-.102.085m-1.745 1.437L5.909 7.5H4.5L2.25 3.75l1.5-1.5L7.5 4.5v1.409l4.26 4.26m5.585 5.585a2.25 2.25 0 11-3.182-3.182 2.25 2.25 0 013.182 3.182z', roles: ['super_admin', 'branch_manager', 'cce', 'customer_service', 'recovery_team', 'finance'], group: 'finance' },
  // Hidden from the sidebar 2026-08-18 (ops request) — page + permissions intact, direct URL still works:
  // { href: '/customer-charges', label: 'Customer Charges', icon: 'M12 8c-1.657 0-3 .895-3 2s1.343 2 3 2 3 .895 3 2-1.343 2-3 2m0-8c1.11 0 2.08.402 2.599 1M12 8V7m0 1v8m0 0v1m0-1c-1.11 0-2.08-.402-2.599-1M21 12a9 9 0 11-18 0 9 9 0 0118 0z', roles: ['super_admin', 'branch_manager', 'cce', 'customer_service', 'finance'], group: 'finance' },
  // Hidden from the sidebar 2026-08-18 (ops request) — page + permissions intact, direct URL still works:
  // { href: '/customer-bills', label: 'Customer Bills', icon: 'M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z', roles: ['super_admin', 'branch_manager', 'cce', 'customer_service', 'finance'], group: 'finance' },
  // Admin
];

export const GROUP_LABELS: Record<NavGroup, string> = {
  today: 'Today',
  fleet: 'Fleet',
  records: 'Records',
  team: 'Team',
  finance: 'Finance',
  insights: 'Insights',
  admin: 'Admin',
};

/** Sidebar order. Every item sits in a group. */
export const GROUP_ORDER: NavGroup[] = ['today', 'fleet', 'records', 'team', 'finance', 'insights', 'admin'];
