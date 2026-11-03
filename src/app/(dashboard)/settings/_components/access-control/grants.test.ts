import { describe, it, expect } from 'vitest';
import { MODULE_CREATE_FIELD, MODULE_READ_FIELD, actionFieldName, type AccessModule } from '@/lib/accessCatalog';
import {
  actionGranted, countStagedGrants, filterModules, fieldGranted, moduleFlagState, overlayGrants, stageGrants, summarise,
} from './grants';

/**
 * The Access Control screen shows EFFECTIVE access, so these helpers have to
 * reproduce the server's defaults (src/server/fieldPermissions.ts): module
 * flags allow in legacy mode and deny in v2, field edits always deny, actions
 * follow the module's view flag except sensitive ones under v2.
 */

const MODULE: AccessModule = {
  module: 'demo',
  label: 'Demo Module',
  group: 'core',
  navHref: '/demo',
  fields: [
    { key: 'remarks', label: 'Remarks' },
    { key: 'jobDate', label: 'Job Date' },
  ],
  actions: [
    { key: 'export', label: 'Export' },
    { key: 'approve', label: 'Approve', sensitive: true },
  ],
};

describe('moduleFlagState', () => {
  it('defaults to allow in legacy mode and deny in v2 mode', () => {
    expect(moduleFlagState({}, MODULE_READ_FIELD, 'legacy')).toBe(true);
    expect(moduleFlagState({}, MODULE_READ_FIELD, 'v2')).toBe(false);
  });

  it('lets an explicit row win over either default', () => {
    expect(moduleFlagState({ [MODULE_READ_FIELD]: false }, MODULE_READ_FIELD, 'legacy')).toBe(false);
    expect(moduleFlagState({ [MODULE_CREATE_FIELD]: true }, MODULE_CREATE_FIELD, 'v2')).toBe(true);
  });
});

describe('fieldGranted', () => {
  it('is deny-by-default and needs an explicit true', () => {
    expect(fieldGranted({}, 'remarks')).toBe(false);
    expect(fieldGranted({ remarks: false }, 'remarks')).toBe(false);
    expect(fieldGranted({ remarks: true }, 'remarks')).toBe(true);
  });
});

describe('actionGranted', () => {
  const [plain, sensitive] = MODULE.actions;

  it('follows the module view flag when no row exists', () => {
    expect(actionGranted({}, plain, 'legacy', true)).toBe(true);
    expect(actionGranted({}, plain, 'legacy', false)).toBe(false);
  });

  it('denies sensitive actions by default under v2 even when the module is visible', () => {
    expect(actionGranted({}, sensitive, 'v2', true)).toBe(false);
    expect(actionGranted({}, sensitive, 'legacy', true)).toBe(true);
  });

  it('lets an explicit grant or deny win', () => {
    expect(actionGranted({ [actionFieldName('approve')]: true }, sensitive, 'v2', true)).toBe(true);
    expect(actionGranted({ [actionFieldName('export')]: false }, plain, 'legacy', true)).toBe(false);
  });
});

describe('summarise', () => {
  it('counts granted fields and effective actions', () => {
    const summary = summarise(MODULE, { remarks: true }, 'v2');
    expect(summary).toEqual({
      canView: false,
      canCreate: false,
      grantedFields: 1,
      // Module hidden under v2 → plain action follows view (false), sensitive denied.
      grantedActions: 0,
    });
  });

  it('counts plain actions as granted once the module is visible', () => {
    const summary = summarise(MODULE, { [MODULE_READ_FIELD]: true }, 'v2');
    expect(summary.canView).toBe(true);
    expect(summary.grantedActions).toBe(1);
  });
});

describe('filterModules', () => {
  it('returns every module untouched without a query', () => {
    const [match] = filterModules([MODULE], '  ');
    expect(match.wholeModule).toBe(true);
    expect(match.fields).toHaveLength(2);
    expect(match.actions).toHaveLength(2);
  });

  it('keeps the whole module on a module-label hit', () => {
    const [match] = filterModules([MODULE], 'demo mod');
    expect(match.wholeModule).toBe(true);
    expect(match.fields).toHaveLength(2);
  });

  it('narrows to the matching field or action', () => {
    const [byField] = filterModules([MODULE], 'remarks');
    expect(byField.wholeModule).toBe(false);
    expect(byField.fields.map((f) => f.key)).toEqual(['remarks']);
    expect(byField.actions).toHaveLength(0);

    const [byAction] = filterModules([MODULE], 'approve');
    expect(byAction.actions.map((a) => a.key)).toEqual(['approve']);
  });

  it('drops modules with no hit anywhere', () => {
    expect(filterModules([MODULE], 'zzz')).toHaveLength(0);
  });
});

describe('staged grants', () => {
  it('stages per role::module and drops reverted fields and empty groups', () => {
    const saved = { name: false };
    let staged = stageGrants({}, 'cce::fleet', [{ fieldName: 'name', canEdit: true }], saved);
    expect(staged).toEqual({ 'cce::fleet': { name: true } });
    expect(countStagedGrants(staged)).toBe(1);
    staged = stageGrants(staged, 'cce::fleet', [{ fieldName: 'name', canEdit: false }], saved);
    expect(staged).toEqual({});
    expect(countStagedGrants(staged)).toBe(0);
  });

  it('overlays staged values on the saved matrix without mutating it', () => {
    const matrix = { cce: { fleet: { name: false, plate: true } } };
    const out = overlayGrants(matrix, { 'cce::fleet': { name: true }, 'ccr::jobs': { __module__: true } });
    expect(out.cce.fleet).toEqual({ name: true, plate: true });
    expect(out.ccr.jobs).toEqual({ __module__: true });
    expect(matrix.cce.fleet.name).toBe(false);
  });
});
