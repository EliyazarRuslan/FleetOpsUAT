import { describe, it, expect, vi, beforeEach } from 'vitest';
vi.mock('@/lib/db', () => ({ sql: {} }));
import { VEHICLE_CONDITION_DDL, hasVehicleConditionSchema, resetVehicleConditionSchemaCache } from './schema';
import {
  CONDITION_ROLES, DIAGRAM_TYPES, DIAGRAM_VIEWS, DAMAGE_TYPES, SEVERITIES, MARK_STATUSES,
  PHOTO_KINDS, ENERGY_KINDS, GPS_STATUSES,
} from '@/lib/vehicleCondition/types';

const exec = (ready: number) => {
  const query = vi.fn().mockResolvedValue({ recordset: [{ ready }] });
  return { exec: { request: () => ({ query }) }, query };
};
const find = (needle: string) => VEHICLE_CONDITION_DDL.find((s) => s.includes(needle)) ?? '';
const checkOf = (stmt: string, name: string) => stmt.match(new RegExp(`CONSTRAINT ${name} CHECK \\(([^\\n]*)\\),?\\n`))?.[1] ?? '';

describe('VEHICLE_CONDITION_DDL', () => {
  it('every statement is guarded', () => {
    for (const s of VEHICLE_CONDITION_DDL) expect(s).toMatch(/^\s*IF /);
  });
  it('starts with the voucher table precheck', () => {
    expect(VEHICLE_CONDITION_DDL[0]).toContain('THROW');
    expect(VEHICLE_CONDITION_DDL[0]).toContain('fc_vehicle_voucher_forms');
  });
  it.each([
    ['CREATE TABLE fc_vehicle_conditions', 'CK_vc_role', CONDITION_ROLES],
    ['CREATE TABLE fc_vehicle_conditions', 'CK_vc_diagram_type', DIAGRAM_TYPES],
    ['CREATE TABLE fc_vehicle_conditions', 'CK_vc_energy', ENERGY_KINDS],
    ['CREATE TABLE fc_vehicle_conditions', 'CK_vc_gps_status', GPS_STATUSES],
    ['CREATE TABLE fc_vehicle_conditions', 'CK_vc_cleanliness', ['CLEAN', 'ACCEPTABLE', 'DIRTY']],
    ['CREATE TABLE fc_vehicle_condition_marks', 'CK_vcm_view', DIAGRAM_VIEWS],
    ['CREATE TABLE fc_vehicle_condition_marks', 'CK_vcm_damage', DAMAGE_TYPES],
    ['CREATE TABLE fc_vehicle_condition_marks', 'CK_vcm_severity', SEVERITIES],
    ['CREATE TABLE fc_vehicle_condition_marks', 'CK_vcm_status', MARK_STATUSES],
    ['CREATE TABLE fc_vehicle_condition_photos', 'CK_vcp_kind', PHOTO_KINDS],
  ])('%s %s CHECK lists every vocabulary value', (table, name, values) => {
    const check = checkOf(find(table), name);
    expect(check).not.toBe('');
    for (const v of values) expect(check).toContain(`'${v}'`);
  });
  it('has numeric range checks', () => {
    const vc = find('CREATE TABLE fc_vehicle_conditions');
    expect(vc).toContain('fuel_eighths BETWEEN 0 AND 8');
    expect(vc).toContain('battery_pct BETWEEN 0 AND 100');
    const m = find('CREATE TABLE fc_vehicle_condition_marks');
    expect(m).toContain('x BETWEEN 0 AND 1');
    expect(m).toContain('y BETWEEN 0 AND 1');
  });
  it('declares keys, uniqueness and FKs', () => {
    const vc = find('CREATE TABLE fc_vehicle_conditions');
    expect(vc).toContain('UNIQUE (voucher_id, section_key)');
    expect(vc).toContain('voucher_id INT NOT NULL');
    expect(vc).toContain('REFERENCES fc_vehicle_voucher_forms(id)');
    expect(find('CREATE TABLE fc_vehicle_condition_marks')).toContain('REFERENCES fc_vehicle_conditions(id)');
    const p = find('CREATE TABLE fc_vehicle_condition_photos');
    expect(p).toContain('REFERENCES fc_vehicle_condition_marks(id) ON DELETE NO ACTION');
    expect(p).toMatch(/mark_id NVARCHAR\(100\) NULL/);
  });
  it('brackets the reserved word view', () => {
    expect(find('CREATE TABLE fc_vehicle_condition_marks')).toContain('[view] VARCHAR');
  });
  it('names timestamp defaults DF_*', () => {
    expect(find('CREATE TABLE fc_vehicle_conditions')).toMatch(/CONSTRAINT DF_vc_created DEFAULT GETDATE\(\)/);
  });
  it('adds voucher columns and all indexes', () => {
    for (const c of ['agreement_no', 'customer_email', 'sent_at', 'sent_to', 'section_locks'])
      expect(find(`COL_LENGTH('fc_vehicle_voucher_forms', '${c}')`)).not.toBe('');
    for (const i of ['IX_vc_vehicle_role', 'IX_vc_agreement', 'IX_vc_chassis', 'IX_vc_captured', 'IX_vcm_condition', 'IX_vcp_condition', 'IX_vcp_mark'])
      expect(find(`CREATE INDEX ${i}`)).not.toBe('');
    expect(find('CREATE INDEX IX_vc_vehicle_role')).toContain('(vehicle_number, role, locked_at DESC)');
  });
});

describe('index guards', () => {
  it('every sys.indexes name check is scoped to its table', () => {
    for (const s of VEHICLE_CONDITION_DDL.filter((x) => x.includes('sys.indexes')))
      expect(s).toMatch(/name = 'IX_\w+' AND object_id = OBJECT_ID\('fc_vehicle_\w+'\)/);
  });
  it('the final statement is the IX_vcp_mark index, which readiness checks', async () => {
    expect(VEHICLE_CONDITION_DDL[VEHICLE_CONDITION_DDL.length - 1]).toContain('CREATE INDEX IX_vcp_mark ON fc_vehicle_condition_photos (mark_id)');
    const t = exec(1);
    await hasVehicleConditionSchema(t.exec as never);
    expect(String(t.query.mock.calls[0][0])).toMatch(/name = 'IX_vcp_mark'\s+AND object_id = OBJECT_ID\('fc_vehicle_condition_photos'\)/);
  });
});

describe('hasVehicleConditionSchema', () => {
  beforeEach(() => {
    resetVehicleConditionSchemaCache();
    vi.spyOn(console, 'error').mockImplementation(() => {});
  });
  it('caches true only', async () => {
    const t = exec(1);
    expect(await hasVehicleConditionSchema(t.exec as never)).toBe(true);
    expect(await hasVehicleConditionSchema(t.exec as never)).toBe(true);
    expect(t.query).toHaveBeenCalledTimes(1);
  });
  it('does not cache false and warns once', async () => {
    const f = exec(0);
    expect(await hasVehicleConditionSchema(f.exec as never)).toBe(false);
    expect(await hasVehicleConditionSchema(f.exec as never)).toBe(false);
    expect(f.query).toHaveBeenCalledTimes(2);
    expect(console.error).toHaveBeenCalledTimes(1);
  });
  it('checks tables, section_locks and the baseline index', async () => {
    const t = exec(1);
    await hasVehicleConditionSchema(t.exec as never);
    const q = String(t.query.mock.calls[0][0]);
    for (const s of ['fc_vehicle_conditions', 'fc_vehicle_condition_marks', 'fc_vehicle_condition_photos', 'section_locks', 'IX_vc_vehicle_role'])
      expect(q).toContain(s);
  });
});
