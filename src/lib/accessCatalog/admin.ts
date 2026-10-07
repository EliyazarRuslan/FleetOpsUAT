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
  // Company-wide public holiday calendar (fc_public_holidays); viewing it is
  // open to signed-in users, adding / removing holidays is the 'edit' action.
  { module: 'public-holidays', label: 'Public Holidays', group: 'admin', navHref: '/public-holidays', fields: [], actions: [
    { key: 'edit', label: 'Add / remove holidays' },
  ]},
  { module: 'ai-insights', label: 'AI Insights', group: 'admin', navHref: '/ai', fields: [], actions: [
    { key: 'chat', label: 'AI Chat' },
  ]},
  // /data-load and /settings stay hard super_admin (requireRole) — listed for
  // nav completeness only; grants here do NOT open them.
  { module: 'data-load', label: 'Data Load', group: 'admin', navHref: '/data-load', fields: [], actions: []},
  // `ai-providers` gates /api/settings/ai-providers* (sensitive: deny-by-default
  // in v2). A grant opens the API only; the /settings page stays super_admin.
  { module: 'settings', label: 'Settings', group: 'admin', navHref: '/settings', fields: [], actions: [
    { key: 'ai-providers', label: 'Manage AI Providers (API only; page stays super_admin)', sensitive: true },
  ]},
];
