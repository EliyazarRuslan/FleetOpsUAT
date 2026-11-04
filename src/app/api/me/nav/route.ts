import { NextRequest, NextResponse } from 'next/server';
import { rolesOf } from '@/types/auth';
import { getUserFromRequest } from '@/lib/auth';
import { getReadPool, sql } from '@/lib/db';
import { ACCESS_MODULES, ALL_NAV_HREFS, MODULE_READ_FIELD } from '@/lib/accessCatalog';
import { getPermissionMap, isPolicyV2, explicitVerdict } from '@/server/fieldPermissions';
import { preopenNavHrefs } from '@/server/preopen/nav';

/**
 * Sidebar hrefs the current user may see, plus the policy mode.
 * - v2 mode: an href is granted when ANY of its catalog modules is viewable
 *   (fc_field_permissions __module__ sentinel, deny-by-default). nav_access
 *   is retired.
 * - legacy mode: the pre-v2 nav_access grants (additive on top of the
 *   hardcoded NAV_ITEMS role lists, applied client-side in useVisibleNav).
 * Every list passes through preopenNavHrefs: /pre-open is listed only while the
 * pre-open flag is on AND its schema is applied (HARD RULE 4), and the
 * client shows that server-gated item only when it is listed here.
 */
export async function GET(request: NextRequest) {
  try {
    const user = await getUserFromRequest(request);
    if (!user) return NextResponse.json({ success: false, error: 'Not authenticated' }, { status: 401 });

    const roles = rolesOf(user);
    const perms = await getPermissionMap();
    const v2 = isPolicyV2(perms);

    if (roles.includes('super_admin')) {
      return NextResponse.json({ success: true, data: await preopenNavHrefs(ALL_NAV_HREFS, null), mode: v2 ? 'v2' : 'legacy' });
    }

    if (v2) {
      const hrefs = new Set<string>();
      for (const mod of ACCESS_MODULES) {
        if (!mod.navHref || hrefs.has(mod.navHref)) continue;
        if (explicitVerdict(perms, roles, mod.module, MODULE_READ_FIELD) === true) hrefs.add(mod.navHref);
      }
      return NextResponse.json({ success: true, data: await preopenNavHrefs([...hrefs], null), mode: 'v2' });
    }

    const pool = await getReadPool();
    const req = pool.request();
    const placeholders = roles.map((role, i) => {
      req.input(`role${i}`, sql.NVarChar(50), role);
      return `@role${i}`;
    });
    const result = await req.query(
      `SELECT DISTINCT nav_href FROM nav_access WHERE has_access = 1 AND role IN (${placeholders.join(', ')})`,
    );

    return NextResponse.json({
      success: true,
      data: await preopenNavHrefs(result.recordset.map((r: Record<string, unknown>) => String(r.nav_href)), roles),
      mode: 'legacy',
    });
  } catch (err) {
    return NextResponse.json({ success: false, error: err instanceof Error ? err.message : 'Failed' }, { status: 500 });
  }
}
