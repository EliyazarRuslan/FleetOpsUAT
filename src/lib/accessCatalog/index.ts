// Access Control v2 — single registry of every module, field and action.
// Grants live in fc_field_permissions (role::module::field_name); see
// ./types for the sentinel/prefix conventions and DESIGN in
// docs/access-control-redesign.md.
import type { AccessModule } from './types';
import { CORE_MODULES } from './core';
import { OPERATIONS_MODULES } from './operations';
import { FINANCE_MODULES } from './finance';
import { ADMIN_MODULES } from './admin';

export * from './types';

export const ACCESS_MODULES: AccessModule[] = [
  ...CORE_MODULES,
  ...OPERATIONS_MODULES,
  ...FINANCE_MODULES,
  ...ADMIN_MODULES,
];

const byModule = new Map(ACCESS_MODULES.map((m) => [m.module, m]));

export function getAccessModule(module: string): AccessModule | undefined {
  return byModule.get(module);
}

export function isSensitiveAction(module: string, actionKey: string): boolean {
  const action = byModule.get(module)?.actions.find((a) => a.key === actionKey);
  return action?.sensitive === true;
}

/** navHref → modules mapping. A sidebar item is visible when ANY of its
 *  modules is viewable by one of the user's roles. */
export function modulesForHref(href: string): AccessModule[] {
  return ACCESS_MODULES.filter((m) => m.navHref === href);
}

export const ALL_NAV_HREFS: string[] = [...new Set(
  ACCESS_MODULES.flatMap((m) => (m.navHref ? [m.navHref] : [])),
)];
