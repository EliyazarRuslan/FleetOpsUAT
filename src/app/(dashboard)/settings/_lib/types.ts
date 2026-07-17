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
  has_pin: boolean;
  last_login_at: string | null;
  created_at: string;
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
};

export const roleTone = (role: string): StatusTone => ROLE_TONE[role] ?? 'neutral';

/** Acronym roles that should render fully uppercased, not title-cased. */
const ROLE_ACRONYMS: Record<string, string> = {
  ccr: 'CCR',
  srt: 'SRT',
  cce: 'CCE',
};

/** Humanize a role key for display, e.g. "customer_service" → "Customer Service",
 *  "ccr" → "CCR". Acronyms in ROLE_ACRONYMS are uppercased whole. */
export const humanizeRole = (role: string): string =>
  ROLE_ACRONYMS[role] ??
  role
    .split('_')
    .map((w) => ROLE_ACRONYMS[w] ?? w.charAt(0).toUpperCase() + w.slice(1))
    .join(' ');

export const ROLES = [
  'super_admin', 'branch_manager', 'customer_service', 'rental_officer',
  'inspector', 'driver', 'finance', 'recovery_team', 'traffic_controller',
  'workshop_staff', 'wash_vendor', 'cce', 'ccr', 'srt',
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

export const FIELD_MODULES: { module: string; label: string; fields: { key: string; label: string }[] }[] = [
  { module: 'fleet-listing', label: 'Fleet Listing', fields: [
    { key: 'cceOwner', label: 'CCE' }, { key: 'backupCce', label: 'Backup CCE' }, { key: 'workshop', label: 'Workshop' },
    { key: 'vepInstall', label: 'VEP Install' }, { key: 'dpsFmp', label: 'FMP' }, { key: 'remarks1', label: 'Internal Remarks' },
    { key: 'userRemarks', label: 'User Remarks' }, { key: 'warrantyRemarks', label: 'Warranty' },
    { key: 'transportCharges', label: 'Transport Charges' }, { key: 'picContract', label: 'PIC Contract' },
    { key: 'ltaArranged', label: 'LTA Arranged' }, { key: 'servicingAppBooked', label: 'SVC Booked' },
  ]},
  { module: 'accidents', label: 'Accidents', fields: [
    { key: 'cce', label: 'CCE' }, { key: 'claimType', label: 'Claim Type' }, { key: 'workshop', label: 'Workshop' },
    { key: 'description', label: 'Description' }, { key: 'remarks', label: 'Remarks' }, { key: 'mxStatus', label: 'MX Status' },
    { key: 'section', label: 'Section Transfer' }, { key: 'excessAmount', label: 'Excess Amount' },
  ]},
  { module: 'detailing', label: 'Command Center', fields: [
    { key: 'jobPic', label: 'Job PIC' }, { key: 'status', label: 'Status' }, { key: 'jobScope', label: 'Job Scope' },
    { key: 'remarks', label: 'Remarks' }, { key: 'jobDate', label: 'Reschedule Date' }, { key: 'timeSlot', label: 'Time Slot' },
    { key: 'workshopScopes', label: 'Workshop & Scope' },
  ]},
];
