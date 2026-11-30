import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

const m = vi.hoisted(() => ({ requireRole: vi.fn(), pull: vi.fn() }));
vi.mock('@/lib/auth', () => {
  class AuthError extends Error { constructor(message: string, readonly status: number) { super(message); } }
  return { requireRole: m.requireRole, AuthError };
});
vi.mock('@/server/imports/googleSheet', async (orig) => ({
  ...(await orig<typeof import('@/server/imports/googleSheet')>()),
  pullConfiguredSheet: m.pull,
}));

import { AuthError } from '@/lib/auth';
import { SheetPullError } from '@/server/imports/googleSheet';
import { POST } from './route';

const req = () => new NextRequest('http://localhost/api/fleet/upload/google-sheet', { method: 'POST' });

beforeEach(() => {
  vi.clearAllMocks();
  m.requireRole.mockResolvedValue({ userId: 1, email: 'a@b.c', fullName: 'Admin' });
});

describe('POST /api/fleet/upload/google-sheet', () => {
  it('is for super admins only', async () => {
    m.requireRole.mockRejectedValue(new AuthError('Forbidden', 403));
    const res = await POST(req());
    expect(res.status).toBe(403);
    expect(m.requireRole).toHaveBeenCalledWith(expect.anything(), ['super_admin']);
    expect(m.pull).not.toHaveBeenCalled();
  });

  it('returns the workbook, never cached', async () => {
    m.pull.mockResolvedValue(new Uint8Array([0x50, 0x4b, 3, 4]));
    const res = await POST(req());
    expect(m.pull).toHaveBeenCalledWith('fleet');
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toContain('spreadsheetml');
    expect(res.headers.get('cache-control')).toBe('no-store');
    expect(new Uint8Array(await res.arrayBuffer())).toHaveLength(4);
  });

  it('tells the admin why a pull could not be done', async () => {
    m.pull.mockRejectedValue(new SheetPullError('NOT_CONFIGURED', 'Pulling from Google Sheets is not set up on this server.'));
    const off = await POST(req());
    expect(off.status).toBe(503);
    expect(await off.json()).toMatchObject({ success: false, code: 'NOT_CONFIGURED' });
    m.pull.mockRejectedValue(new SheetPullError('NO_ACCESS', 'Share it with robot@x as Viewer'));
    const denied = await POST(req());
    expect(denied.status).toBe(502);
    expect((await denied.json()).error).toContain('robot@x');
  });
});
