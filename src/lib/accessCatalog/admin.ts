// Admin-group modules. The four dashboards-* sub-tab modules were retired on
// 2026-09-04 when /dashboards was replaced by /management-dashboard — their
// replacements (mgmt-dash-*) live in operations.ts.
import type { AccessModule } from './types';

export const ADMIN_MODULES: AccessModule[] = [
  { module: 'analytics', label: 'Analytics', group: 'admin', navHref: '/analytics', fields: [], actions: [
    { key: 'export', label: 'Export' },
  ]},
  { module: 'utilization', label: 'Vehicle Utilization', group: 'admin', navHref: '/utilization', fields: [], actions: []},
  // Reports has no editable surface — viewing the page and downloading a
  // workbook are the only two rights.
  { module: 'reports', label: 'Reports', group: 'admin', navHref: '/reports', fields: [], actions: [
    { key: 'export', label: 'Download Reports' },
  ]},
  { module: 'ai-insights', label: 'AI Insights', group: 'admin', navHref: '/ai', fields: [], actions: [
    { key: 'chat', label: 'AI Chat' },
  ]},
  // /data-load and /settings stay hard super_admin (requireRole) — listed for
  // nav completeness only; grants here do NOT open them.
  { module: 'data-load', label: 'Data Load', group: 'admin', navHref: '/data-load', fields: [], actions: []},
  // vendors:manage-users gates the vendor portal user API (create / reset /
  // deactivate). The Settings page itself is still super_admin-only.
  { module: 'settings', label: 'Settings', group: 'admin', navHref: '/settings', fields: [], actions: [
    { key: 'vendors:manage-users', label: 'Manage vendor portal users', sensitive: true },
  ]},
];
