import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';

const m = vi.hoisted(() => ({ requireRole: vi.fn(), loadRows: vi.fn(), save: vi.fn(), audit: vi.fn() }));
vi.mock('@/lib/auth', () => ({ requireRole: m.requireRole, AuthError: class AuthError extends Error { status = 403; } }));
vi.mock('@/server/audit', () => ({ logActionAudit: m.audit }));
vi.mock('@/server/formRules/store', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/server/formRules/store')>();
  return { ...actual, loadFormRuleRows: m.loadRows, saveFormRule: m.save };
});

import { GET, PUT } from './route';

const req = (method: string, body?: unknown) =>
  new NextRequest('http://localhost/api/settings/form-rules', { method, headers: { 'content-type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) });

beforeEach(() => {
  vi.clearAllMocks();
  m.requireRole.mockResolvedValue({ userId: 1, email: 'admin@x', role: 'super_admin' });
  m.loadRows.mockResolvedValue([{ form_key: 'mobile-detailing-job', field_key: 'remarks', required: true, updated_by: 'admin@x', updated_at: '2026-10-02T01:00:00Z' }]);
  m.save.mockResolvedValue(undefined);
});

describe('GET /api/settings/form-rules', () => {
  it('returns every catalog form with effective rules and change metadata', async () => {
    const res = await GET(req('GET'));
    expect(res.status).toBe(200);
    const forms = (await res.json()).data;
    const detailing = forms.find((f: { key: string }) => f.key === 'mobile-detailing-job');
    const remarks = detailing.fields.find((f: { key: string }) => f.key === 'remarks');
    expect(remarks).toMatchObject({ required: true, defaultRequired: false, locked: false, updatedBy: 'admin@x' });
    expect(detailing.fields.find((f: { key: string }) => f.key === 'vehicleNumber')).toMatchObject({ locked: true, required: true });
  });
});

describe('PUT /api/settings/form-rules', () => {
  it('upserts and audits a rule change', async () => {
    const res = await PUT(req('PUT', { formKey: 'mobile-detailing-job', fieldKey: 'remarks', required: false }));
    expect(res.status).toBe(200);
    expect(m.save).toHaveBeenCalledWith('mobile-detailing-job', 'remarks', false, 'admin@x');
    expect(m.audit).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ recordTable: 'fc_form_field_rules', recordId: 'mobile-detailing-job::remarks' }));
  });

  it('400 on a bad body', async () => {
    expect((await PUT(req('PUT', { formKey: 'x' }))).status).toBe(400);
  });
});
