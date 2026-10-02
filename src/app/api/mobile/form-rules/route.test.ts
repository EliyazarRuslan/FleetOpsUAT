import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';

const m = vi.hoisted(() => ({ user: vi.fn(), load: vi.fn() }));
vi.mock('@/lib/mobile-auth', () => ({ getMobileUserFromRequest: m.user }));
vi.mock('@/server/formRules/store', () => ({ loadEffectiveFormRules: m.load }));

import { GET } from './route';

const req = () => new NextRequest('http://localhost/api/mobile/form-rules');

beforeEach(() => {
  vi.clearAllMocks();
  m.user.mockResolvedValue({ id: 'mu-1', email: 'r@x' });
  m.load.mockResolvedValue({ 'mobile-detailing-job': { actionTaken: true } });
});

describe('GET /api/mobile/form-rules', () => {
  it('returns the effective rules to a signed-in mobile user', async () => {
    const res = await GET(req());
    expect(res.status).toBe(200);
    expect((await res.json()).data['mobile-detailing-job'].actionTaken).toBe(true);
  });
  it('401 without a session', async () => {
    m.user.mockResolvedValue(null);
    expect((await GET(req())).status).toBe(401);
  });
});
