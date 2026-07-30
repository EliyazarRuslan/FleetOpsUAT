import { NextRequest, NextResponse } from 'next/server';
import { rolesOf } from '@/types/auth';
import { getUserFromRequest } from '@/lib/auth';
import {
  ACCESS_MODULES, MODULE_READ_FIELD, MODULE_CREATE_FIELD, actionFieldName,
} from '@/lib/accessCatalog';
import {
  ensureFieldPermissionsTable, getPermissionMap, isPolicyV2, explicitVerdict,
} from '@/server/fieldPermissions';

interface ModulePerms {
  canView: boolean;
  canCreate: boolean;
  /** action keys the user may execute; null = unknown (legacy mode, the
   *  route's legacy allowlist decides) so the UI must not grey buttons. */
  actions: string[] | null;
}

/**
 * The current user's effective permissions, mirroring server enforcement
 * exactly (union across held roles, mode-aware defaults):
 * - editableFields / deniedFields — deny-by-default per field.
 * - modules — { canView, canCreate, actions } per catalog module.
 */
export async function GET(request: NextRequest) {
  try {
    const user = await getUserFromRequest(request);
    if (!user) return NextResponse.json({ success: false, error: 'Not authenticated' }, { status: 401 });

    const roles = rolesOf(user);
    if (roles.includes('super_admin')) {
      const editableFields: Record<string, string[]> = {};
      const modules: Record<string, ModulePerms> = {};
      for (const mod of ACCESS_MODULES) {
        editableFields[mod.module] = mod.fields.map((f) => f.key);
        modules[mod.module] = { canView: true, canCreate: true, actions: mod.actions.map((a) => a.key) };
      }
      return NextResponse.json({
        success: true,
        data: { mode: 'super_admin', deniedFields: {}, editableFields, moduleAccess: legacyModuleAccess(modules), modules },
      });
    }

    await ensureFieldPermissionsTable();
    const perms = await getPermissionMap();
    const v2 = isPolicyV2(perms);

    const deniedFields: Record<string, string[]> = {};
    const editableFields: Record<string, string[]> = {};
    const modules: Record<string, ModulePerms> = {};

    for (const mod of ACCESS_MODULES) {
      deniedFields[mod.module] = [];
      editableFields[mod.module] = [];
      for (const field of mod.fields) {
        if (explicitVerdict(perms, roles, mod.module, field.key) === true) editableFields[mod.module].push(field.key);
        else deniedFields[mod.module].push(field.key);
      }

      const viewVerdict = explicitVerdict(perms, roles, mod.module, MODULE_READ_FIELD);
      const createVerdict = explicitVerdict(perms, roles, mod.module, MODULE_CREATE_FIELD);
      const canView = viewVerdict ?? !v2;
      const canCreate = createVerdict ?? !v2;

      let actions: string[] | null;
      if (v2) {
        actions = mod.actions.flatMap((a) => {
          const verdict = explicitVerdict(perms, roles, mod.module, actionFieldName(a.key));
          const allowed = verdict !== undefined ? verdict : (a.sensitive ? false : canView);
          return allowed ? [a.key] : [];
        });
      } else {
        // Legacy mode: explicit rows are respected server-side, but default
        // allowances depend on each route's legacy allowlist — unknown here.
        actions = null;
      }

      modules[mod.module] = { canView, canCreate, actions };
    }

    return NextResponse.json({
      success: true,
      data: { mode: v2 ? 'v2' : 'legacy', deniedFields, editableFields, moduleAccess: legacyModuleAccess(modules), modules },
    });
  } catch (err) {
    return NextResponse.json({ success: false, error: err instanceof Error ? err.message : 'Failed' }, { status: 500 });
  }
}

/** Pre-v2 response shape ({ canView, canCreate } only) — kept so existing
 *  consumers keep working until they migrate to `modules`. */
function legacyModuleAccess(modules: Record<string, ModulePerms>): Record<string, { canView: boolean; canCreate: boolean }> {
  return Object.fromEntries(
    Object.entries(modules).map(([k, v]) => [k, { canView: v.canView, canCreate: v.canCreate }]),
  );
}
