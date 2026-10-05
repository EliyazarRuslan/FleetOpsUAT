import { expect, test } from '@playwright/test';

// Hardening headers from the VAPT readiness pack (docs/security). The pages
// chosen are public so the check needs no session.
const PAGES = ['/login', '/m/login'];

for (const path of PAGES) {
  test(`security headers present on ${path}`, async ({ request }) => {
    const res = await request.get(path);
    expect(res.status()).toBe(200);
    const h = res.headers();
    expect(h['x-frame-options']).toBe('DENY');
    expect(h['x-content-type-options']).toBe('nosniff');
    expect(h['referrer-policy']).toBe('strict-origin-when-cross-origin');
    expect(h['permissions-policy']).toContain('camera=()');
    const csp = h['content-security-policy'] ?? '';
    expect(csp).toContain("default-src 'self'");
    expect(csp).toContain("object-src 'none'");
    expect(csp).toContain("frame-src 'none'");
    expect(csp).toContain("base-uri 'self'");
    expect(csp).toContain("form-action 'self'");
  });
}

test('404 for unknown API routes does not leak a stack trace', async ({ request }) => {
  const res = await request.get('/api/definitely-not-a-route');
  expect([401, 404]).toContain(res.status());
  const text = await res.text();
  expect(text).not.toMatch(/at .*\.(ts|js):\d+/);
});
