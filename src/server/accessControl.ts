// Access Control v2 — route-level authorization helpers.
//
// Replaces the per-route hardcoded requireRole([...]) arrays with policy
// checks against fc_field_permissions, so admins (Settings → Access Control)
// control module visibility, record creation and button/action execution per
// role — including admin-created custom roles.
//
// Dual-mode rollout: until the v2 seed writes the policy marker
// (scripts/seed-access-control-v2.ts), every helper falls back to the
// `legacyRoles` allowlist its call site had before the migration — behaviour
// is unchanged. Explicit grant/deny rows always win in both modes, so admins
// gain control immediately. requireRole(['super_admin']) remains the gate
// for system surfaces (settings, imports, uploads) and is NOT replaced.
import type { NextRequest } from 'next/server';
import { getUserFromRequest, AuthError } from '@/lib/auth';
import type { AuthUser, Role } from '@/types/auth';
import { rolesOf } from '@/types/auth';
import { isSensitiveAction, actionFieldName, MODULE_READ_FIELD, MODULE_CREATE_FIELD } from '@/lib/accessCatalog';
import { getPermissionMap, isPolicyV2, explicitVerdict } from '@/server/fieldPermissions';

interface LegacyOpts {
  /** Pre-v2 allowlist this endpoint enforced (or should have enforced).
   *  Applied only in legacy mode when no explicit permission rows exist.
   *  Omit for endpoints that were login-only by design. */
  legacyRoles?: Role[];
}

function legacyAllows(roles: string[], legacyRoles?: Role[]): boolean {
  if (!legacyRoles) return true;
  const allowed = new Set<string>(legacyRoles);
  return roles.some((r) => allowed.has(r));
}

async function resolveUser(request: NextRequest): Promise<AuthUser> {
  const user = await getUserFromRequest(request);
  if (!user) throw new AuthError('Not authenticated', 401);
  return user;
}

/** Non-throwing action check (union across roles). Explicit rows win; then
 *  v2: sensitive → deny, plain → allowed iff module viewable; legacy: allow
 *  (call sites gate via legacyRoles in requireModuleAction). */
export async function canPerformAction(
  roleOrRoles: string | string[], module: string, actionKey: string,
): Promise<boolean> {
  const roles = Array.isArray(roleOrRoles) ? roleOrRoles : [roleOrRoles];
  if (roles.includes('super_admin')) return true;

  const perms = await getPermissionMap();
  const verdict = explicitVerdict(perms, roles, module, actionFieldName(actionKey));
  if (verdict !== undefined) return verdict;

  if (!isPolicyV2(perms)) return true;
  if (isSensitiveAction(module, actionKey)) return false;
  const view = explicitVerdict(perms, roles, module, MODULE_READ_FIELD);
  return view === true;
}

/** Non-throwing twin of {@link requireModuleView} for an already resolved
 *  user — one verdict for both. Used where a denied module must be skipped
 *  rather than fail the request (global search). */
export async function canViewModuleFor(
  user: AuthUser, module: string, opts: LegacyOpts = {},
): Promise<boolean> {
  const roles = rolesOf(user);
  if (roles.includes('super_admin')) return true;

  const perms = await getPermissionMap();
  const verdict = explicitVerdict(perms, roles, module, MODULE_READ_FIELD);
  return verdict !== undefined
    ? verdict
    : (isPolicyV2(perms) ? false : legacyAllows(roles, opts.legacyRoles));
}

/** Gate a GET/page-data route on module visibility. */
export async function requireModuleView(
  request: NextRequest, module: string, opts: LegacyOpts = {},
): Promise<AuthUser> {
  const user = await resolveUser(request);
  if (!(await canViewModuleFor(user, module, opts))) {
    throw new AuthError('Insufficient permissions', 403);
  }
  return user;
}

/** Gate a record-creating route (implies view). */
export async function requireModuleCreate(
  request: NextRequest, module: string, opts: LegacyOpts = {},
): Promise<AuthUser> {
  const user = await resolveUser(request);
  const roles = rolesOf(user);
  if (roles.includes('super_admin')) return user;

  const perms = await getPermissionMap();
  const verdict = explicitVerdict(perms, roles, module, MODULE_CREATE_FIELD);
  const allowed = verdict !== undefined
    ? verdict
    : (isPolicyV2(perms) ? false : legacyAllows(roles, opts.legacyRoles));
  if (!allowed) throw new AuthError('Insufficient permissions', 403);
  return user;
}

/** Gate a button/action endpoint (approve, dispatch, export, …). */
export async function requireModuleAction(
  request: NextRequest, module: string, actionKey: string, opts: LegacyOpts = {},
): Promise<AuthUser> {
  const user = await resolveUser(request);
  return requirePrincipalAction(user, module, actionKey, opts);
}

/** Shared desktop/mobile policy, applied to an already resolved current principal. */
export async function requirePrincipalAction(user: AuthUser, module: string, actionKey: string, opts: LegacyOpts = {}): Promise<AuthUser> {
  const roles = rolesOf(user);
  if (roles.includes('super_admin')) return user;

  const perms = await getPermissionMap();
  const verdict = explicitVerdict(perms, roles, module, actionFieldName(actionKey));
  let allowed: boolean;
  if (verdict !== undefined) {
    allowed = verdict;
  } else if (isPolicyV2(perms)) {
    allowed = isSensitiveAction(module, actionKey)
      ? false
      : explicitVerdict(perms, roles, module, MODULE_READ_FIELD) === true;
  } else {
    allowed = legacyAllows(roles, opts.legacyRoles);
  }
  if (!allowed) throw new AuthError('Insufficient permissions', 403);
  return user;
}
