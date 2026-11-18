import { describe, expect, it, vi } from 'vitest';

const pool = vi.hoisted(() => ({ query: vi.fn(), inputs: [] as [string, unknown][] }));
vi.mock('@/lib/db', () => {
  const request = () => {
    const req = { input: (name: string, _t: unknown, value: unknown) => { pool.inputs.push([name, value]); return req; }, query: pool.query };
    return req;
  };
  return { getReadPool: async () => ({ request }), sql: { NVarChar: () => 'nvarchar', Int: 'int' } };
});

import { listSharedVoucherForms, mergeVoucherLists } from './sharedList';

const row = (id: number, over: Record<string, unknown> = {}) => ({
  id, voucher_type: 'exchange-commercial', status: 'DRAFT', job_id: 'job-1', vehicle_number: 'SNB1K', company: null,
  form_data: '{}', signatures: '[]', section_locks: null, pdf_url: null, created_by_mobile_user: 'mu-a',
  created_by_name: 'Ahmad', created_at: new Date('2026-11-10T02:00:00Z'), updated_at: null,
  workshop_scopes: null, pick_up_by: null, attended_by: null, completed_by: null, caller_dispatched: 0, ...over,
});
const bala = { id: 'mu-b', email: 'bala@x.sg', fullName: 'Bala', role: 'ccr' };

describe('listSharedVoucherForms', () => {
  it('keeps only vouchers whose job the caller is on', async () => {
    pool.inputs.length = 0;
    pool.query.mockResolvedValueOnce({ recordset: [row(1, { attended_by: 'Bala' }), row(2, { attended_by: 'Chandra' }), row(3, { caller_dispatched: 1 })] });
    const forms = await listSharedVoucherForms(bala, null);
    expect(forms.map((f) => f.id)).toEqual([1, 3]);
    expect(forms[0].createdByName).toBe('Ahmad');
    const sqlText = String(pool.query.mock.calls.at(-1)?.[0]);
    expect(sqlText).toContain('created_by_mobile_user <> @me');
    expect(sqlText).toContain('job_id IS NOT NULL');
    expect(sqlText).toContain('x.caller_dispatched = 1');
    expect(pool.inputs).toContainEqual(['likeName', '%Bala%']);
    expect(pool.inputs).toContainEqual(['likeEmail', '%bala@x.sg%']);
    expect(pool.inputs).toContainEqual(['me', 'mu-b']);
    expect(pool.inputs).toContainEqual(['jobAccessMe', 'mu-b']);
  });

  it('does not open every job to an admin in the list', async () => {
    pool.query.mockResolvedValueOnce({ recordset: [row(1, { attended_by: 'Chandra' })] });
    expect(await listSharedVoucherForms({ ...bala, role: 'super_admin' }, null)).toEqual([]);
  });

  it('escapes LIKE wildcards in the caller name, and looks for nothing when it is blank', async () => {
    pool.inputs.length = 0;
    pool.query.mockResolvedValueOnce({ recordset: [] });
    await listSharedVoucherForms({ ...bala, fullName: '50%_off [x]', email: '' }, null);
    expect(pool.inputs).toContainEqual(['likeName', '%50\\%\\_off \\[x]%']);
    expect(pool.inputs).toContainEqual(['likeEmail', null]);
  });

  it('narrows to one job when asked', async () => {
    pool.inputs.length = 0;
    pool.query.mockResolvedValueOnce({ recordset: [] });
    await listSharedVoucherForms(bala, 'job-9');
    expect(String(pool.query.mock.calls.at(-1)?.[0])).toContain('job_id = @job_id');
    expect(pool.inputs).toContainEqual(['job_id', 'job-9']);
  });

  it('answers nothing rather than failing the list when the lookup breaks', async () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    pool.query.mockRejectedValueOnce(new Error('boom'));
    expect(await listSharedVoucherForms(bala, null)).toEqual([]);
    expect(spy).toHaveBeenCalled();
    spy.mockRestore();
  });
});

describe('mergeVoucherLists', () => {
  it('orders newest first across both lists, without repeats, capped', () => {
    const f = (id: number, createdAt: string) => ({ id, createdAt }) as never;
    const merged = mergeVoucherLists([f(3, '2026-11-12T00:00:00Z'), f(1, '2026-11-10T00:00:00Z')], [f(2, '2026-11-11T00:00:00Z'), f(3, '2026-11-12T00:00:00Z')], 2);
    expect(merged.map((x: { id: number }) => x.id)).toEqual([3, 2]);
  });
});
