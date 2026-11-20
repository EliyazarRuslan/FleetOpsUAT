/* Settings sidebar catalogue — ids, labels, icons, role gates and grouping.
 * Single source of truth for the nav chrome AND the content pane registry. */
import { damageBillingEnabledInBrowserBundle } from '@/lib/damageBilling/flag';
import { maximoSyncUiEnabledInBrowserBundle } from '@/lib/maximo/flag';
import { preopenQcEnabledInBrowserBundle } from '@/lib/preopen/flag';

export type SettingsGroup = 'people' | 'operations' | 'system';

export interface SettingsNavItem {
  id: string;
  label: string;
  icon: string;
  /** If set, the item is only shown when the current user has this role. */
  role?: string;
  /** Sidebar group — People & Access / Operations / System. */
  group: SettingsGroup;
  /** Words people search for that the label doesn't say ("cron", "permission"). */
  keywords: string[];
}

export const GROUP_LABEL: Record<SettingsGroup, string> = {
  people: 'People & Access',
  operations: 'Operations',
  system: 'System',
};

export const GROUP_ORDER: SettingsGroup[] = ['people', 'operations', 'system'];

/** Section ids that folded into Access Control — kept so existing deep links
 *  ("module-access", "field-permissions") still land somewhere sensible. */
export const SECTION_ALIASES: Record<string, string> = {
  'module-access': 'access-control',
  'field-permissions': 'access-control',
};

export const SETTINGS_NAV: SettingsNavItem[] = [
  { id: 'users', label: 'Users', icon: 'M15 19.128a9.38 9.38 0 002.625.372 9.337 9.337 0 004.121-.952 4.125 4.125 0 00-7.533-2.493M15 19.128v-.003c0-1.113-.285-2.16-.786-3.07M15 19.128v.106A12.318 12.318 0 018.624 21c-2.331 0-4.512-.645-6.374-1.766l-.001-.109a6.375 6.375 0 0111.964-3.07M12 6.375a3.375 3.375 0 11-6.75 0 3.375 3.375 0 016.75 0zm8.25 2.25a2.625 2.625 0 11-5.25 0 2.625 2.625 0 015.25 0z', group: 'people', keywords: ['account', 'login', 'password', 'reset', 'role', 'deactivate', 'email', 'mobile', 'web user', 'people'] },
  { id: 'ccr-srt', label: 'CCR/SRT', icon: 'M10.5 1.5H8.25A2.25 2.25 0 006 3.75v16.5a2.25 2.25 0 002.25 2.25h7.5A2.25 2.25 0 0018 20.25V3.75a2.25 2.25 0 00-2.25-2.25H13.5m-3 0V3h3V1.5m-3 0h3m-3 18.75h3', group: 'people', keywords: ['runner', 'roster', 'driver', 'field officer', 'team', 'detailing staff', 'recovery team'] },
  { id: 'cce', label: 'CCE', icon: 'M2.25 8.25l9.546-3.182a.75.75 0 01.474 0L21.75 8.25M4.5 9v9.75A1.5 1.5 0 006 20.25h12a1.5 1.5 0 001.5-1.5V9M9.75 21V12.75h4.5V21', group: 'people', keywords: ['customer care', 'cce code', 'assignment', 'follow-up', 'owner', 'backup'] },
  { id: 'salespersons', label: 'Salespersons', icon: 'M15.75 6a3.75 3.75 0 11-7.5 0 3.75 3.75 0 017.5 0zM4.501 20.118a7.5 7.5 0 0114.998 0A17.933 17.933 0 0112 21.75c-2.676 0-5.216-.584-7.499-1.632z', role: 'super_admin', group: 'people', keywords: ['sales', 'sales code', 'account manager', 'salesman'] },
  { id: 'access-control', label: 'Access Control', icon: 'M9 12.75L11.25 15 15 9.75m-3-7.036A11.959 11.959 0 013.598 6 11.99 11.99 0 003 9.749c0 5.592 3.824 10.29 9 11.623 5.176-1.332 9-6.03 9-11.622 0-1.31-.21-2.571-.598-3.751h-.152c-3.196 0-6.1-1.248-8.25-3.285z', group: 'people', keywords: ['permission', 'role', 'module', 'field', 'grant', 'rbac', 'nav', 'visibility', 'hidden role', 'copy role'] },
  { id: 'active-sessions', label: 'Active Sessions', icon: 'M8.288 15.038a5.25 5.25 0 017.424 0M5.106 11.856c3.807-3.808 9.98-3.808 13.788 0M1.924 8.674c5.565-5.565 14.587-5.565 20.152 0M12.53 18.22l-.53.53-.53-.53a.75.75 0 011.06 0z', role: 'super_admin', group: 'people', keywords: ['online', 'logged in', 'session', 'activity', 'who is on'] },
  { id: 'job-types', label: 'Job Types', icon: 'M9.568 3H5.25A2.25 2.25 0 003 5.25v4.318c0 .597.237 1.17.659 1.591l9.581 9.581c.699.699 1.78.872 2.607.33a18.095 18.095 0 005.223-5.223c.542-.827.369-1.908-.33-2.607L11.16 3.66A2.25 2.25 0 009.568 3z', role: 'super_admin', group: 'operations', keywords: ['detailing type', 'recovery type', 'job scope', 'category', 'list'] },
  { id: 'workshops', label: 'Workshops', icon: 'M11.42 15.17L17.25 21A2.652 2.652 0 0021 17.25l-5.877-5.877M11.42 15.17l2.496-3.03c.317-.384.74-.626 1.208-.766M11.42 15.17l-4.655 5.653a2.548 2.548 0 11-3.586-3.586l6.837-5.63m5.108-.233c.55-.164 1.163-.188 1.743-.14a4.5 4.5 0 004.486-6.336l-3.276 3.277a3.004 3.004 0 01-2.25-2.25l3.276-3.276a4.5 4.5 0 00-6.336 4.486c.091 1.076-.071 2.264-.904 2.95l-.102.085', role: 'super_admin', group: 'operations', keywords: ['workshop', 'garage', 'repair shop', 'suggestions', 'slot capacity'] },
  { id: 'approvals', label: 'Approvals', icon: 'M9 12.75L11.25 15 15 9.75M21 12a9 9 0 11-18 0 9 9 0 0118 0z', role: 'super_admin', group: 'operations', keywords: ['approver', 'quotation', 'sign-off', 'approval limit'] },
  { id: 'workflows', label: 'Workflows', icon: 'M3.75 3v11.25A2.25 2.25 0 006 16.5h2.25M3.75 3h-1.5m1.5 0h16.5m0 0h1.5m-1.5 0v11.25A2.25 2.25 0 0118 16.5h-2.25m-7.5 0h7.5m-7.5 0l-1 3m8.5-3l1 3m0 0l.5 1.5m-.5-1.5h-9.5m0 0l-.5 1.5M9 11.25v1.5M12 9v3.75m3-6v6', role: 'super_admin', group: 'operations', keywords: ['process', 'approval flow', 'routing', 'draft', 'publish', 'state', 'step'] },
  { id: 'incentive-rules', label: 'Incentive Rules', icon: 'M12 6v6h4.5m4.5 0a9 9 0 11-18 0 9 9 0 0118 0zM9.75 9.75a2.25 2.25 0 104.5 0 2.25 2.25 0 00-4.5 0z', role: 'super_admin', group: 'operations', keywords: ['incentive', 'payout', 'rate', 'claim', 'job type', 'tier'] },
  { id: 'incentive-types', label: 'Incentive Types', icon: 'M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z', role: 'super_admin', group: 'operations', keywords: ['incentive', 'category', 'payout type', 'claim type'] },
  // Close-rental damage billing (spec 2026-10-26 §2) — listed only while the flag is on.
  ...(damageBillingEnabledInBrowserBundle()
    ? [{ id: 'damage-rates', label: 'Damage Rate Card', icon: 'M2.25 18.75a60.07 60.07 0 0115.797 2.101c.727.198 1.453-.342 1.453-1.096V18.75M3.75 4.5v.75A.75.75 0 013 6h-.75m0 0v-.375c0-.621.504-1.125 1.125-1.125H20.25M2.25 6v9m18-10.5v.75c0 .414.336.75.75.75h.75m-1.5-1.5h.375c.621 0 1.125.504 1.125 1.125v9.75c0 .621-.504 1.125-1.125 1.125h-.375m1.5-1.5H21a.75.75 0 00-.75.75v.75m0 0H3.75m0 0h-.375a1.125 1.125 0 01-1.125-1.125V15m1.5 1.5v-.75A.75.75 0 003 15h-.75M15 10.5a3 3 0 11-6 0 3 3 0 016 0zm3 0h.008v.008H18V10.5zm-12 0h.008v.008H6V10.5z', role: 'super_admin', group: 'operations' as const, keywords: ['damage', 'billing', 'price list', 'rate', 'gst', 'settlement', 'scratch', 'dent', 'close rental'] }]
    : []),
  // Pre-open readiness & QC sign-off (spec 2026-11-02 §9) — listed only while the flag is on.
  ...(preopenQcEnabledInBrowserBundle()
    ? [{ id: 'preopen-qc', label: 'Pre-open QC', icon: 'M11.35 3.836c-.065.21-.1.433-.1.664 0 .414.336.75.75.75h4.5a.75.75 0 00.75-.75 2.25 2.25 0 00-.1-.664m-5.8 0A2.251 2.251 0 0113.5 2.25H15c1.012 0 1.867.668 2.15 1.586m-5.8 0c-.376.023-.75.05-1.124.08C9.095 4.01 8.25 4.973 8.25 6.108V8.25m8.9-4.414c.376.023.75.05 1.124.08 1.131.094 1.976 1.057 1.976 2.192V16.5A2.25 2.25 0 0118 18.75h-2.25m-7.5-10.5H4.875c-.621 0-1.125.504-1.125 1.125v11.25c0 .621.504 1.125 1.125 1.125h9.75c.621 0 1.125-.504 1.125-1.125V18.75m-7.5-10.5h6.375c.621 0 1.125.504 1.125 1.125v9.375m-8.25-3l1.5 1.5 3-3.75', role: 'super_admin', group: 'operations' as const, keywords: ['pre-open', 'qc', 'tyre', 'enforcement', 'readiness', 'tread', 'delivery', 'handover', 'block', 'warn'] }]
    : []),
  { id: 'vendors', label: 'Vendors', icon: 'M20.25 7.5l-.625 10.632a2.25 2.25 0 01-2.247 2.118H6.622a2.25 2.25 0 01-2.247-2.118L3.75 7.5M10 11.25h4M3.375 7.5h17.25c.621 0 1.125-.504 1.125-1.125v-1.5c0-.621-.504-1.125-1.125-1.125H3.375c-.621 0-1.125.504-1.125 1.125v1.5c0 .621.504 1.125 1.125 1.125z', role: 'super_admin', group: 'operations', keywords: ['tow', 'towing', 'wash', 'onsite', 'supplier', 'vendor master'] },
  { id: 'required-fields', label: 'Required Fields', icon: 'M9 12.75L11.25 15 15 9.75M21 12c0 1.268-.63 2.39-1.593 3.068a3.745 3.745 0 01-1.043 3.296 3.745 3.745 0 01-3.296 1.043A3.745 3.745 0 0112 21c-1.268 0-2.39-.63-3.068-1.593a3.746 3.746 0 01-3.296-1.043 3.745 3.745 0 01-1.043-3.296A3.745 3.745 0 013 12c0-1.268.63-2.39 1.593-3.068a3.745 3.745 0 011.043-3.296 3.746 3.746 0 013.296-1.043A3.746 3.746 0 0112 3c1.268 0 2.39.63 3.068 1.593a3.746 3.746 0 013.296 1.043 3.746 3.746 0 011.043 3.296A3.745 3.745 0 0121 12z', role: 'super_admin', group: 'operations', keywords: ['mandatory', 'form rules', 'validation', 'action taken', 'required'] },
  { id: 'data-sync', label: 'Data Sync', icon: 'M16.023 9.348h4.992v-.001M2.985 19.644v-4.992m0 0h4.992m-4.993 0l3.181 3.183a8.25 8.25 0 0013.803-3.7M4.031 9.865a8.25 8.25 0 0113.803-3.7l3.181 3.182', group: 'system', keywords: ['import', 'sync', 'fabric', 'maximo', 'refresh', 'upload', 'status'] },
  { id: 'scheduled-jobs', label: 'Scheduled Jobs', icon: 'M12 6v6l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z', role: 'super_admin', group: 'system', keywords: ['cron', 'schedule', 'background job', 'timer', 'next run', 'scheduler'] },
  { id: 'email', label: 'Email Settings', icon: 'M21.75 6.75v10.5a2.25 2.25 0 01-2.25 2.25h-15a2.25 2.25 0 01-2.25-2.25V6.75m19.5 0A2.25 2.25 0 0019.5 4.5h-15a2.25 2.25 0 00-2.25 2.25m19.5 0v.243a2.25 2.25 0 01-1.07 1.916l-7.5 4.615a2.25 2.25 0 01-2.36 0L3.32 8.91a2.25 2.25 0 01-1.07-1.916V6.75', role: 'super_admin', group: 'system', keywords: ['smtp', 'mailer', 'sender', 'test email', 'notification'] },
  { id: 'ai-providers', label: 'AI Providers', icon: 'M9.813 15.904L9 18.75l-.813-2.846a4.5 4.5 0 00-3.09-3.09L2.25 12l2.846-.813a4.5 4.5 0 003.09-3.09L9 5.25l.813 2.846a4.5 4.5 0 003.09 3.09L15.75 12l-2.846.813a4.5 4.5 0 00-3.09 3.09zM18.259 8.715L18 9.75l-.259-1.035a3.375 3.375 0 00-2.455-2.456L14.25 6l1.036-.259a3.375 3.375 0 002.455-2.456L18 2.25l.259 1.035a3.375 3.375 0 002.456 2.456L21.75 6l-1.035.259a3.375 3.375 0 00-2.456 2.456z', role: 'super_admin', group: 'system', keywords: ['ai', 'llm', 'model', 'provider', 'api key', 'openai', 'claude', 'gemini', 'assistant', 'chat'] },
  // Maximo work-order sync health (spec 2026-11-20 §4.1) — listed only while the public flag is on.
  ...(maximoSyncUiEnabledInBrowserBundle()
    ? [{ id: 'maximo-sync', label: 'Maximo Sync', icon: 'M16.023 9.348h4.992v-.001M2.985 19.644v-4.992m0 0h4.992m-4.993 0l3.181 3.183a8.25 8.25 0 0013.803-3.7M4.031 9.865a8.25 8.25 0 0113.803-3.7l3.181 3.182', role: 'super_admin', group: 'system' as const, keywords: ['maximo', 'work order', 'wo', 'sync', 'integration', 'retry'] }]
    : []),
  { id: 'audit-log', label: 'Audit Log', icon: 'M12 6v6h4.5m4.5 0a9 9 0 11-18 0 9 9 0 0118 0z', group: 'system', keywords: ['history', 'changes', 'who changed', 'activity', 'log', 'trail'] },
  { id: 'system', label: 'System Info', icon: 'M11.42 15.17l-5.384-3.1A2 2 0 003 14.07V17a2 2 0 002 2h14a2 2 0 002-2v-2.93a2 2 0 00-3.036-2l-5.384 3.1a2 2 0 01-2.16 0z', group: 'system', keywords: ['version', 'environment', 'runtime', 'database', 'socket', 'info'] },
];

/**
 * "Find a setting": every word of the query must appear in the section's label
 * or keywords, so "reset password" finds Users and "cron" finds Scheduled Jobs.
 */
export function matchesSettingsQuery(item: Pick<SettingsNavItem, 'label' | 'keywords'>, query: string): boolean {
  const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  if (words.length === 0) return true;
  const haystack = [item.label, ...item.keywords].join(' ').toLowerCase();
  return words.every((word) => haystack.includes(word));
}
