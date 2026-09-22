import { AuthError } from '@/lib/auth';
import { getLinkedWebAccount, accountPrincipal } from '@/server/sessionAccount';
import { requirePrincipalAction } from '@/server/accessControl';
import type { Role } from '@/types/auth';

export async function requireMobileFinancialAction(mobile: { email: string }, module: string, action: string, legacyRoles: Role[]) {
  const account = await getLinkedWebAccount(mobile.email);
  if (!account || account.status !== 'active') throw new AuthError('No active linked financial account', 403);
  return requirePrincipalAction(accountPrincipal(account), module, action, { legacyRoles });
}
