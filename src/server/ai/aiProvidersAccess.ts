/**
 * The one access rule for Settings → AI Providers: the `settings:ai-providers`
 * sensitive action (deny-by-default in v2), super_admin bypass and
 * super_admin-only in legacy mode. The admin API gates on it and the chat
 * routes use it to decide whether to point the user at the settings page.
 */
import type { NextRequest } from 'next/server';
import { AuthError } from '@/lib/auth';
import { requireModuleAction, requirePrincipalAction } from '@/server/accessControl';
import type { AuthUser, Role } from '@/types/auth';

const AI_SETTINGS_MODULE = 'settings';
const AI_SETTINGS_ACTION = 'ai-providers';
const AI_SETTINGS_OPTS: { legacyRoles: Role[] } = { legacyRoles: ['super_admin'] };

/** Throws AuthError (401/403) unless the request's user may manage AI providers. */
export function requireAiProvidersAdmin(request: NextRequest): Promise<AuthUser> {
  return requireModuleAction(request, AI_SETTINGS_MODULE, AI_SETTINGS_ACTION, AI_SETTINGS_OPTS);
}

/** Non-throwing twin for an already resolved user. A failed lookup reads as "no". */
export async function canConfigureAiProviders(user: AuthUser): Promise<boolean> {
  try {
    await requirePrincipalAction(user, AI_SETTINGS_MODULE, AI_SETTINGS_ACTION, AI_SETTINGS_OPTS);
    return true;
  } catch (error) {
    if (!(error instanceof AuthError)) {
      console.error('[ai] AI Providers access check failed:', error instanceof Error ? error.message : String(error));
    }
    return false;
  }
}
