// Pure helpers for the vendor portal users panel (Settings → Vendors → Users).
import { fmtSgTime } from '@/lib/sgTime';
import type { SemanticTone } from '@/components/ui/StatusBadge';

export interface VendorUser {
  id: string;
  username: string;
  displayName: string;
  email: string | null;
  active: boolean;
  mustChangePassword: boolean;
  lastLoginAt: string | null;
  lockedUntil: string | null;
}

export type VendorUserAction = 'reset' | 'deactivate' | 'activate';

export interface NewVendorUser {
  username: string;
  displayName: string;
  email: string;
}

export const EMPTY_NEW_USER: NewVendorUser = { username: '', displayName: '', email: '' };

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** Mirrors the API's zod schema so the form can explain a refusal before posting. */
export function newUserErrors(v: NewVendorUser): Partial<Record<keyof NewVendorUser, string>> {
  const errors: Partial<Record<keyof NewVendorUser, string>> = {};
  if (!EMAIL_RE.test(v.username.trim())) errors.username = 'Enter the vendor’s email address';
  if (v.displayName.trim().length < 2) errors.displayName = 'At least 2 characters';
  if (v.email.trim() && !EMAIL_RE.test(v.email.trim())) errors.email = 'Enter a valid email or leave blank';
  return errors;
}

/** Status badge, most urgent first: Inactive → Locked → Must change password → Active. */
export function vendorUserStatus(u: VendorUser, now: Date = new Date()): { label: string; tone: SemanticTone } {
  if (!u.active) return { label: 'Inactive', tone: 'neutral' };
  if (u.lockedUntil && new Date(u.lockedUntil).getTime() > now.getTime()) {
    return { label: `Locked until ${fmtSgTime(u.lockedUntil)}`, tone: 'danger' };
  }
  if (u.mustChangePassword) return { label: 'Must change password', tone: 'warning' };
  return { label: 'Active', tone: 'success' };
}

export const ACTION_CONFIRM: Record<VendorUserAction, {
  title: string; description: string; confirmLabel: string; variant: 'danger' | 'warning' | 'info';
}> = {
  reset: {
    title: 'Reset password',
    description: 'Issues a new temporary password, signs the user out everywhere and asks them to choose a new one at next login.',
    confirmLabel: 'Reset password',
    variant: 'warning',
  },
  deactivate: {
    title: 'Deactivate user',
    description: 'The user is signed out right away and can no longer log in to the vendor portal.',
    confirmLabel: 'Deactivate',
    variant: 'danger',
  },
  activate: {
    title: 'Activate user',
    description: 'The user can log in again with their current password; any lockout is cleared.',
    confirmLabel: 'Activate',
    variant: 'info',
  },
};

/** fetch → `data`, throwing the API's error message on refusal. */
export async function vendorUsersRequest<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, init);
  type Body = { success?: boolean; data?: T; error?: string };
  if (!res.ok) {
    const failed = (await res.json().catch(() => ({}))) as Body;
    throw new Error(failed.error ?? 'Request failed');
  }
  const body = (await res.json().catch(() => ({}))) as Body;
  if (!body.success) throw new Error(body.error ?? 'Request failed');
  return body.data as T;
}
