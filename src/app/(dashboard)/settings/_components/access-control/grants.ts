// Pure helpers for the Access Control screen. Every "effective state" function
// here mirrors the server's verdict rules (src/server/fieldPermissions.ts) so
// the admin sees what the API will actually decide, not just the stored rows.

import {
  MODULE_CREATE_FIELD,
  MODULE_READ_FIELD,
  actionFieldName,
  type AccessAction,
  type AccessField,
  type AccessModule,
} from '@/lib/accessCatalog';
import { stageFlag, type StagedFlags } from '../../_lib/staging';

/** Policy mode reported by GET /api/me/nav. */
export type PolicyMode = 'legacy' | 'v2';

/** GET /api/settings/field-permissions shape: role → module → field → can_edit. */
export type PermMatrix = Record<string, Record<string, ModuleGrants>>;

/** Stored rows for one role+module, keyed by field_name. */
export type ModuleGrants = Record<string, boolean>;

/**
 * Module view/create sentinel verdict. Explicit rows win; otherwise legacy mode
 * allows and v2 mode denies — the `moduleFlag()` default on the server.
 */
export function moduleFlagState(grants: ModuleGrants, sentinel: string, mode: PolicyMode): boolean {
  return grants[sentinel] ?? mode === 'legacy';
}

/** Field edits are deny-by-default in both modes — an explicit grant only. */
export function fieldGranted(grants: ModuleGrants, fieldKey: string): boolean {
  return grants[fieldKey] === true;
}

/**
 * Action verdict: explicit grant/deny wins, then sensitive actions deny in v2
 * mode, and everything else follows the module's view flag.
 */
export function actionGranted(
  grants: ModuleGrants,
  action: AccessAction,
  mode: PolicyMode,
  canView: boolean,
): boolean {
  const explicit = grants[actionFieldName(action.key)];
  if (explicit !== undefined) return explicit;
  if (mode === 'v2' && action.sensitive) return false;
  return canView;
}

export interface ModuleSummary {
  canView: boolean;
  canCreate: boolean;
  grantedFields: number;
  grantedActions: number;
}

export function summarise(mod: AccessModule, grants: ModuleGrants, mode: PolicyMode): ModuleSummary {
  const canView = moduleFlagState(grants, MODULE_READ_FIELD, mode);
  return {
    canView,
    canCreate: moduleFlagState(grants, MODULE_CREATE_FIELD, mode),
    grantedFields: mod.fields.filter((f) => fieldGranted(grants, f.key)).length,
    grantedActions: mod.actions.filter((a) => actionGranted(grants, a, mode, canView)).length,
  };
}

/** One module as the search filter left it. */
export interface ModuleMatch {
  mod: AccessModule;
  /** Fields to render — all of them unless the query only hit some. */
  fields: AccessField[];
  actions: AccessAction[];
  /** The module's own label/key matched, so it shows in full. */
  wholeModule: boolean;
}

const hit = (q: string, ...values: string[]) => values.some((v) => v.toLowerCase().includes(q));

/**
 * Filter modules by free text across module label, field labels/keys and
 * action labels/keys. A module-level hit keeps the whole module; a field- or
 * action-level hit narrows the grids to what matched.
 */
export function filterModules(modules: AccessModule[], query: string): ModuleMatch[] {
  const q = query.trim().toLowerCase();
  if (!q) {
    return modules.map((mod) => ({ mod, fields: mod.fields, actions: mod.actions, wholeModule: true }));
  }

  return modules.flatMap((mod): ModuleMatch[] => {
    if (hit(q, mod.label, mod.module)) {
      return [{ mod, fields: mod.fields, actions: mod.actions, wholeModule: true }];
    }
    const fields = mod.fields.filter((f) => hit(q, f.label, f.key));
    const actions = mod.actions.filter((a) => hit(q, a.label, a.key));
    if (fields.length === 0 && actions.length === 0) return [];
    return [{ mod, fields, actions, wholeModule: false }];
  });
}

/* ------------------------------------------------------------ staged edits */

/** Unsaved grants keyed `role::module` → field_name → value. */
export type StagedGrants = Readonly<Record<string, StagedFlags>>;

/** Stage entries for one role::module; reverted fields and empty groups drop out. */
export function stageGrants(
  staged: StagedGrants,
  groupKey: string,
  entries: readonly { fieldName: string; canEdit: boolean }[],
  saved: ModuleGrants,
): StagedGrants {
  const group = entries.reduce<StagedFlags>(
    (acc, e) => stageFlag(acc, e.fieldName, e.canEdit, saved[e.fieldName]),
    staged[groupKey] ?? {},
  );
  const rest = Object.fromEntries(Object.entries(staged).filter(([k]) => k !== groupKey));
  return Object.keys(group).length > 0 ? { ...rest, [groupKey]: group } : rest;
}

/** Number of pending field edits across every role::module. */
export function countStagedGrants(staged: StagedGrants): number {
  return Object.values(staged).reduce((n, group) => n + Object.keys(group).length, 0);
}

/** The saved matrix with staged edits laid over it (new objects only). */
export function overlayGrants(matrix: PermMatrix, staged: StagedGrants): PermMatrix {
  return Object.entries(staged).reduce<PermMatrix>((acc, [groupKey, group]) => {
    const [role, module] = groupKey.split('::');
    const roleGrants = acc[role] ?? {};
    return { ...acc, [role]: { ...roleGrants, [module]: { ...(roleGrants[module] ?? {}), ...group } } };
  }, matrix);
}
