/**
 * Scene API for the guide screenshot harness (see shoot.ts for how to run it).
 *
 * A fixture file `scripts/guide/fixtures/<name>.ts` exports `scenes: Scene[]`.
 * Each scene drives one REAL app page in Playwright while every /api/** call is
 * answered from `api` (first match wins). Nothing reaches a database.
 *
 * Scene fields
 *   id        file name (public/guide/shots/<id>.webp) and shot-meta key.
 *   kind      'desktop' (1440x900) or 'phone' (390x844, touch).
 *   path      page to open, e.g. '/command-center' or '/m/assignments'.
 *   roles     signed-in roles, default ['super_admin']; the first is the
 *             primary role. /api/auth/me and /api/me/nav answer from these
 *             automatically, so the sidebar shows the right menu. Every module
 *             is also fully permitted (/api/me/permissions) so no button is
 *             greyed out; override that route in `api` to show a limited role.
 *   api       routes. `match` string = exact pathname; RegExp = tested against
 *             pathname + search. `method` optional. `body` is JSON or a
 *             function (url) => JSON. Wrap lists in the same envelope the real
 *             route returns (usually { success: true, data: [...] }). Calls
 *             nothing matches get { success: true, data: [] } and are printed
 *             as "unmocked" - add a route when the picture is affected.
 *   prepare   async (page) => void, runs after load: click, expand, type.
 *   marks     numbered markers: { n, selector }. The centre of the first
 *             visible match becomes the marker point (percent of the image).
 *
 * Use only FAKE data from fixtures/fake.ts. Never real people, plates or firms.
 */
import type { Page } from 'playwright';
import { NAV_ITEMS } from '@/components/layout/nav-config';
import { visibleNavItems } from '@/components/layout/useVisibleNav';
import { ACCESS_MODULES } from '@/lib/accessCatalog';
import { DEFAULT_THEME } from '@/lib/theme/theme';
import type { Role } from '@/types/auth';

export interface ApiRoute {
  method?: string;
  match: string | RegExp;
  body: unknown | ((url: URL) => unknown);
  status?: number;
}

export interface Scene {
  id: string;
  kind: 'desktop' | 'phone';
  path: string;
  roles?: Role[];
  api: ApiRoute[];
  prepare?: (page: Page) => Promise<void>;
  marks: { n: number; selector: string }[];
}

export interface ResolvedApi {
  status: number;
  body: unknown;
  unmocked?: boolean;
}

export const DEFAULT_ROLES: Role[] = ['super_admin'];

/** Hrefs a role set sees in the sidebar; server-gated entries are never listed. */
function navHrefs(roles: Role[]): string[] {
  return visibleNavItems(NAV_ITEMS, undefined, roles)
    .filter((i) => !i.serverGated)
    .map((i) => i.href);
}

/** Routes every scene gets for free (after the scene's own routes). */
export function defaultApi(scene: Scene): ApiRoute[] {
  const roles = scene.roles?.length ? scene.roles : DEFAULT_ROLES;
  return [
    {
      method: 'GET',
      match: '/api/auth/me',
      body: () => ({
        success: true,
        data: {
          id: 1,
          email: 'guide@example.test',
          full_name: 'Guide Demo',
          role: roles[0],
          roles,
          branch_id: 1,
          must_change_password: false,
          theme: DEFAULT_THEME,
        },
      }),
    },
    {
      method: 'GET',
      match: '/api/me/permissions',
      body: () => {
        const modules = Object.fromEntries(
          ACCESS_MODULES.map((m) => [m.module, { canView: true, canCreate: true, actions: m.actions.map((a) => a.key) }]),
        );
        const editableFields = Object.fromEntries(ACCESS_MODULES.map((m) => [m.module, m.fields.map((f) => f.key)]));
        const moduleAccess = Object.fromEntries(Object.keys(modules).map((k) => [k, { canView: true, canCreate: true }]));
        return { success: true, data: { mode: 'super_admin', deniedFields: {}, editableFields, moduleAccess, modules } };
      },
    },
    { method: 'GET', match: '/api/me/nav', body: () => ({ success: true, data: navHrefs(roles), mode: 'legacy' }) },
  ];
}

function matches(route: ApiRoute, method: string, url: URL): boolean {
  if (route.method && route.method.toUpperCase() !== method.toUpperCase()) return false;
  return typeof route.match === 'string'
    ? url.pathname === route.match
    : route.match.test(url.pathname + url.search);
}

/** Pure router: scene routes first, then the defaults, then the unmocked fallback. */
export function resolveApi(scene: Scene, method: string, url: URL): ResolvedApi {
  const hit = [...scene.api, ...defaultApi(scene)].find((r) => matches(r, method, url));
  if (!hit) return { status: 200, body: { success: true, data: [] }, unmocked: true };
  const body = typeof hit.body === 'function' ? (hit.body as (u: URL) => unknown)(url) : hit.body;
  return { status: hit.status ?? 200, body };
}
