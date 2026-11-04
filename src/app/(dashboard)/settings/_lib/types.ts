// Shared types and constants for the settings page sections.

import type { StatusTone } from '@/components/ui/StatusBadge';
import { NAV_ITEMS } from '@/components/layout/nav-config';

export interface UserRow {
  id: number;
  email: string;
  full_name: string;
  first_name: string | null;
  last_name: string | null;
  phone: string | null;
  role: string;
  roles: string[];
  branch_id: number | null;
  status: string;
  must_change_password: boolean;
  last_login_at: string | null;
  created_at: string;
  /** Consecutive bad passwords since the last successful login (brute-force lockout). */
  failed_login_count: number;
  /** ISO timestamp while a sign-in lock is active; year 9999 = permanent. */
  locked_until: string | null;
  /** Service / test login (VAPT, AppAdmin, …) — badged here, never offered in pickers. */
  is_service_account?: boolean;
}

export interface MeResponse {
  success: boolean;
  data?: { id: number; email: string; role: string; roles?: string[] };
}

// Map each role to a StatusBadge semantic tone so role badges draw from the
// design-system palette (globals.css --status-* tokens) instead of Tailwind
// color utilities. Roles collapse into the 5 canonical tones (ISS-041).
export const ROLE_TONE: Record<string, StatusTone> = {
  super_admin: 'danger',
  branch_manager: 'info',
  customer_service: 'info',
  rental_officer: 'success',
  traffic_controller: 'warning',
  workshop_staff: 'warning',
  recovery_team: 'danger',
  inspector: 'info',
  driver: 'neutral',
  finance: 'success',
  wash_vendor: 'info',
  cce: 'info',
  ccr: 'warning',
  srt: 'warning',
  sales_exec: 'success',
  manager: 'info',
  asset: 'success',
  admin_team: 'warning',
  qc_lead: 'success',
};

export const roleTone = (role: string): StatusTone => ROLE_TONE[role] ?? 'neutral';

/** Acronym roles that should render fully uppercased, not title-cased. */
const ROLE_ACRONYMS: Record<string, string> = {
  ccr: 'CCR',
  srt: 'SRT',
  cce: 'CCE',
};

/** Display-name overrides for the GBCR role model (access-control v2).
 *  Keys stay stable; only the label changes. */
const ROLE_LABEL_OVERRIDES: Record<string, string> = {
  super_admin: 'System Admin',
  traffic_controller: 'Traffic',
  ccr: 'CCR',
  manager: 'Manager',
  asset: 'Asset',
  admin_team: 'Admin Team',
  qc_lead: 'QC Lead',
};

/** Humanize a role key for display, e.g. "customer_service" → "Customer Service",
 *  "ccr" → "CCR". Overrides and acronyms win over title-casing. */
export const humanizeRole = (role: string): string =>
  ROLE_LABEL_OVERRIDES[role] ??
  ROLE_ACRONYMS[role] ??
  role
    .split('_')
    .map((w) => ROLE_ACRONYMS[w] ?? w.charAt(0).toUpperCase() + w.slice(1))
    .join(' ');

export const ROLES = [
  'super_admin', 'branch_manager', 'customer_service', 'rental_officer',
  'inspector', 'driver', 'finance', 'recovery_team', 'traffic_controller',
  'workshop_staff', 'wash_vendor', 'cce', 'ccr', 'srt', 'sales_exec',
  'manager', 'asset', 'admin_team', 'qc_lead',
];

/** Mobile-only roles — these accounts can ONLY use the mobile app (/m),
 *  never the web dashboard. Enforced in proxy.ts. */
export const MOBILE_ONLY_ROLES = ['ccr', 'srt'];

// Derived from the sidebar nav so the Module Access matrix always matches
// the modules that actually exist (nav-config is the single source of truth).
export const MODULES = NAV_ITEMS.map((item) => item.href);

export const MODULE_LABELS: Record<string, string> = Object.fromEntries(
  NAV_ITEMS.map((item) => [item.href, item.label]),
);

// Field-permission catalog moved to a shared module so API routes and seed
// scripts stay in sync with the settings UI.
export { FIELD_MODULES, MODULE_READ_FIELD, MODULE_CREATE_FIELD } from '@/lib/fieldPermissionCatalog';
