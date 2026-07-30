// Quotation decide authorization, shared by the approve and reject endpoints.
//
// The approver-pool rule (`canDecideQuotation`) still decides whenever a pool
// or an assigned approver exists. Only its 'LEGACY' answer — no pool
// configured — falls through to the module action policy, where
// LEGACY_DECIDER_ROLES is the pre-v2 allowlist.
import type { NextRequest } from 'next/server';
import { AuthError } from '@/lib/auth';
import { requireModuleAction } from '@/server/accessControl';
import type { Role } from '@/types/auth';

const LEGACY_DECIDER_ROLES: Role[] = ['super_admin', 'branch_manager', 'cce', 'customer_service'];

/** Non-throwing `decide-quotation` policy check. Returns false on a 403 so the
 *  caller can keep its own "assigned to another approver" response; anything
 *  else (401) propagates. */
export async function canDecideQuotationByPolicy(request: NextRequest): Promise<boolean> {
  try {
    await requireModuleAction(request, 'workshop', 'decide-quotation', {
      legacyRoles: LEGACY_DECIDER_ROLES,
    });
    return true;
  } catch (error) {
    if (error instanceof AuthError && error.status === 403) return false;
    throw error;
  }
}
