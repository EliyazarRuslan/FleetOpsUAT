/**
 * Damage billing catalog actions on the `vehicle-checks` module and their
 * default grants (spec 2026-10-26 §9). Seeded by
 * scripts/seed-damage-billing-permissions.ts; super_admin bypasses every
 * check, so it never gets a row. Only approve-raise is sensitive: raising a
 * line above the engine amount needs a manager.
 */
import type { Role } from '@/types/auth';

export const DAMAGE_BILLING_ACTIONS = ['damage:assess', 'damage:approve-raise', 'damage:send', 'damage:outcome'] as const;
export type DamageBillingAction = (typeof DAMAGE_BILLING_ACTIONS)[number];

const OFFICE: Role[] = ['cce', 'admin_team'];

const GRANTS_BY_ACTION: Record<DamageBillingAction, Role[]> = {
  'damage:assess': OFFICE,
  'damage:approve-raise': ['manager'],
  'damage:send': ['cce'],
  'damage:outcome': OFFICE,
};

export const DAMAGE_BILLING_GRANTS: ReadonlyArray<{ role: Role; action: DamageBillingAction }> =
  DAMAGE_BILLING_ACTIONS.flatMap((action) => GRANTS_BY_ACTION[action].map((role) => ({ role, action })));
