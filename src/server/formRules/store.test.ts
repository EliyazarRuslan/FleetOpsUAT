import { describe, it, expect, vi, beforeEach } from 'vitest';

const m = vi.hoisted(() => ({ readQuery: vi.fn(), writeQuery: vi.fn(), inputs: {} as Record<string, unknown> }));
vi.mock('@/lib/db', () => ({
  getReadPool: async () => ({ request: () => ({ query: m.readQuery }) }),
  getPool: async () => ({
    request: () => {
      const req = { input(name: string, _t: unknown, v: unknown) { m.inputs[name] = v; return req; }, query: m.writeQuery };
      return req;
    },
  }),
  sql: { VarChar: () => 'VarChar', NVarChar: () => 'NVarChar', Bit: 'Bit' },
}));

import { FormRuleError, loadEffectiveFormRules, rowsToOverrides, saveFormRule } from './store';

beforeEach(() => { vi.clearAllMocks(); m.inputs = {}; });

describe('form rules store', () => {
  it('maps rows to overrides and applies them over the catalog', async () => {
    m.readQuery.mockResolvedValue({ recordset: [
      { form_key: 'mobile-detailing-job', field_key: 'remarks', required: true, updated_by: 'a', updated_at: new Date() },
      { form_key: 'mobile-breakdown-report', field_key: 'actionTaken', required: false, updated_by: 'a', updated_at: new Date() },
    ] });
    const rules = await loadEffectiveFormRules();
    expect(rules['mobile-detailing-job'].remarks).toBe(true);
    expect(rules['mobile-breakdown-report'].actionTaken).toBe(false);
    expect(rowsToOverrides([])).toEqual({});
  });

  it('a missing table reads as no overrides (catalog defaults)', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    m.readQuery.mockRejectedValue(new Error("Invalid object name 'fc_form_field_rules'."));
    const rules = await loadEffectiveFormRules();
    expect(rules['mobile-detailing-job'].actionTaken).toBe(true);
    expect(error).toHaveBeenCalled();
    error.mockRestore();
  });

  it('saveFormRule upserts a known field and refuses unknown or locked ones', async () => {
    m.writeQuery.mockResolvedValue({ rowsAffected: [1] });
    await saveFormRule('mobile-detailing-job', 'remarks', true, 'admin@x');
    expect(m.inputs).toMatchObject({ form: 'mobile-detailing-job', field: 'remarks', required: true, by: 'admin@x' });
    expect(m.writeQuery.mock.calls[0][0]).toMatch(/MERGE fc_form_field_rules/);
    await expect(saveFormRule('mobile-detailing-job', 'nope', true, 'a')).rejects.toBeInstanceOf(FormRuleError);
    await expect(saveFormRule('mobile-breakdown-report', 'jobType', false, 'a')).rejects.toThrow(/always required/);
  });
});
