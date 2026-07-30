// Admin-group modules. Dashboards sub-tabs are their own modules so a role
// (incl. custom roles) can be granted individual tabs — previously the tabs
// were hardcoded role arrays in DashboardsShell.
import type { AccessModule } from './types';

export const ADMIN_MODULES: AccessModule[] = [
  { module: 'dashboards-management', label: 'Dashboards · Management', group: 'admin', navHref: '/dashboards', fields: [], actions: [
    { key: 'export', label: 'Export' },
  ]},
  { module: 'dashboards-traffic', label: 'Dashboards · Traffic & Recovery', group: 'admin', navHref: '/dashboards', fields: [], actions: [
    { key: 'export', label: 'Export' },
  ]},
  { module: 'dashboards-workshop', label: 'Dashboards · Workshop', group: 'admin', navHref: '/dashboards', fields: [], actions: [
    { key: 'export', label: 'Export' },
  ]},
  { module: 'dashboards-admin', label: 'Dashboards · Admin', group: 'admin', navHref: '/dashboards', fields: [], actions: [
    { key: 'export', label: 'Export' },
  ]},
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
  { module: 'settings', label: 'Settings', group: 'admin', navHref: '/settings', fields: [], actions: []},
];
