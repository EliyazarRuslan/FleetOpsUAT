import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { AuthError } from '@/lib/auth';
const mocks = vi.hoisted(() => ({
  view: vi.fn(),
  action: vi.fn(),
  list: vi.fn(),
  detail: vi.fn(),
  mutate: vi.fn(),
}));
vi.mock('@/server/accessControl', () => ({
  requireModuleView: mocks.view,
  requireModuleAction: mocks.action,
}));
vi.mock('@/server/maintenance/repository', () => ({
  listMaintenance: mocks.list,
  getMaintenanceDetail: mocks.detail,
}));
vi.mock('@/server/maintenance/mutations', () => ({ mutateMaintenance: mocks.mutate }));
import { GET as list } from '@/app/api/maintenance/route';
import { GET, POST } from '@/app/api/maintenance/[vehicleId]/route';
const context = { params: Promise.resolve({ vehicleId: 'vehicle' }) };
const payload = {
  action: 'mileage',
  requestId: '00000000-0000-4000-8000-000000000001',
  date: '2026-01-01',
  km: 100,
};
const post = (body: unknown) =>
  new NextRequest('http://localhost/api/maintenance/vehicle', {
    method: 'POST',
    body: JSON.stringify(body),
  });
beforeEach(() => {
  vi.clearAllMocks();
  mocks.view.mockResolvedValue({ userId: 1 });
  mocks.action.mockResolvedValue({ userId: 1 });
  mocks.list.mockResolvedValue({ data: [], meta: { total: 0, page: 1, pageSize: 50 } });
  mocks.detail.mockResolvedValue({ id: 'vehicle' });
  mocks.mutate.mockResolvedValue(undefined);
});
describe('maintenance API gates', () => {
  it('denies unauthenticated reads before repository access', async () => {
    mocks.view.mockRejectedValue(new AuthError('Not authenticated', 401));
    expect((await GET(new NextRequest('http://localhost'), context)).status).toBe(401);
    expect(mocks.detail).not.toHaveBeenCalled();
  });
  it('denies forbidden module writes before parsing or DB writes', async () => {
    mocks.view.mockRejectedValue(new AuthError('Forbidden', 403));
    expect((await POST(post(payload), context)).status).toBe(403);
    expect(mocks.mutate).not.toHaveBeenCalled();
  });
  it('denies forbidden actions', async () => {
    mocks.action.mockRejectedValue(new AuthError('Forbidden', 403));
    expect((await POST(post(payload), context)).status).toBe(403);
    expect(mocks.mutate).not.toHaveBeenCalled();
  });
  it('validates input before any mutation', async () => {
    expect((await POST(post({ ...payload, km: -1 }), context)).status).toBe(400);
    expect(mocks.mutate).not.toHaveBeenCalled();
  });
  it('rejects malformed JSON', async () => {
    expect(
      (await POST(new NextRequest('http://localhost', { method: 'POST', body: '{' }), context))
        .status
    ).toBe(400);
    expect(mocks.mutate).not.toHaveBeenCalled();
  });
  it('requires deny-default module and action grants', async () => {
    expect((await POST(post(payload), context)).status).toBe(200);
    expect(mocks.view).toHaveBeenCalledWith(expect.anything(), 'maintenance', { legacyRoles: [] });
    expect(mocks.action).toHaveBeenCalledWith(expect.anything(), 'maintenance', 'mileage', {
      legacyRoles: [],
    });
    expect(mocks.mutate).toHaveBeenCalledWith('vehicle', 1, payload);
  });
  it('validates list filters', async () => {
    expect((await list(new NextRequest('http://localhost/api/maintenance?page=-1'))).status).toBe(
      400
    );
    expect(mocks.list).not.toHaveBeenCalled();
  });
  it('returns a migration prerequisite as 503', async () => {
    mocks.detail.mockRejectedValue({
      number: 208,
      message: "Invalid object name 'fc_maintenance_plans'.",
    });
    const response = await GET(new NextRequest('http://localhost'), context);
    expect(response.status).toBe(503);
    expect((await response.json()).error).toMatch(/migration/);
  });
});
