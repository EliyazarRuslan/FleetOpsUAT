// Back-compat shim — the catalog moved to src/lib/accessCatalog/ (Access
// Control v2: adds actions, nav hrefs, groups and full module coverage).
// Existing imports of FIELD_MODULES / sentinels keep working; new code
// should import from '@/lib/accessCatalog'.
import { ACCESS_MODULES } from './accessCatalog';

export { MODULE_READ_FIELD, MODULE_CREATE_FIELD } from './accessCatalog/types';

export interface FieldPermissionField {
  key: string;
  label: string;
}

export interface FieldPermissionModule {
  module: string;
  label: string;
  fields: FieldPermissionField[];
}

export const FIELD_MODULES: FieldPermissionModule[] = ACCESS_MODULES
  .map(({ module, label, fields }) => ({ module, label, fields }));
