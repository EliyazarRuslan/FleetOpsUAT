// Access Control v2 — catalog types and sentinels.
// One registry (ACCESS_MODULES in ./index) describes every module's fields
// (edit permissions) and actions (button permissions). All grants live in
// fc_field_permissions rows keyed role::module::field_name, where field_name
// is a plain field key, a module sentinel, or an `__action__:` -prefixed
// action key.

export const MODULE_READ_FIELD = '__module__';
export const MODULE_CREATE_FIELD = '__create__';

/** field_name prefix for button/action permissions. */
export const ACTION_PREFIX = '__action__:';

/** Marker row (role/module/field) that switches the permission engine from
 *  legacy defaults (view/create/action allow) to v2 deny-by-default. Written
 *  by scripts/seed-access-control-v2.ts; delete the row to roll back. */
export const POLICY_ROLE = '__system__';
export const POLICY_MODULE = '__policy__';
export const POLICY_V2_FIELD = 'v2';

export type AccessGroup = 'core' | 'operations' | 'finance' | 'admin';

export interface AccessField {
  key: string;
  label: string;
}

export interface AccessAction {
  key: string;
  label: string;
  /** Sensitive actions (money, approvals, lifecycle, imports, deletes) are
   *  deny-by-default in v2 mode — they require an explicit grant. Plain
   *  actions default to allowed whenever the role can view the module. */
  sensitive?: boolean;
}

export interface AccessModule {
  module: string;
  label: string;
  group: AccessGroup;
  /** Sidebar route this module surfaces under. Several fleet-tab modules
   *  share '/fleet'; nav shows an href when ANY of its modules is viewable.
   *  Modules without navHref (e.g. sub-tabs) never drive nav directly. */
  navHref?: string;
  fields: AccessField[];
  actions: AccessAction[];
}

export function actionFieldName(actionKey: string): string {
  return `${ACTION_PREFIX}${actionKey}`;
}
