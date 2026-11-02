import { expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
const m = vi.hoisted(() => ({ findUnique: vi.fn(), findFirst: vi.fn() }));
vi.mock('@/server/accessControl', () => ({ requireModuleView: vi.fn() }));
vi.mock('@/lib/auth', () => ({ AuthError: class extends Error {} }));
vi.mock('@/server/db', () => ({ db: { breakdownCase: { findUnique: m.findUnique }, replacementAssignment: { findFirst: m.findFirst } } }));
import { GET } from './route';

it('escapes historical stored payloads and uses external styles for every voucher section', async () => {
  const payload = '<img src=x onerror=alert(1)>';
  m.findUnique.mockResolvedValue({
    vehicleId: 'v1', vehicle: { vehicleNumber: payload, model: payload, vehicleType: payload, cceOwner: payload },
    summary: payload, location: payload, severity: payload, towVendor: payload, workshopName: payload,
    reportedByUser: { fullName: payload }, reportedAt: new Date('2026-10-21T00:00:00Z'),
    claimType: payload, customerName: payload, customerPhone: payload,
  });
  m.findFirst.mockResolvedValue({ replacementVehicle: { vehicleNumber: payload, model: payload }, status: payload, notes: payload });
  const res = await GET(new NextRequest('http://localhost/api/vouchers/case1'), { params: Promise.resolve({ id: 'case1' }) });
  expect(res.status).toBe(200);
  const html = await res.text();
  expect(html).not.toContain(payload);
  expect(html).toContain('&lt;img src=x onerror=alert(1)&gt;');
  expect(html).toContain('<link rel="stylesheet" href="/voucher-print.css">');
  expect(html).not.toMatch(/<style\b|\sstyle\s*=/i);
  expect(html).toContain('<h2>Customer Information</h2>');
  expect(html).toContain('<h2>Replacement Vehicle</h2>');
});
