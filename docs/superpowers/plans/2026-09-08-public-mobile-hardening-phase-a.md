# Public Mobile Edge Hardening — Phase A Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking. Shared working tree: never `git stash/reset/checkout` files; stage and commit with explicit pathspecs. react-doctor must stay **100/100** at every commit that touches `.tsx`.

**Goal:** Make FleetOps safe to publish through Microsoft Entra Application Proxy in **passthrough** mode (no Entra pre-auth, no WAF), where the app code is the only guard: a Host-based allow-list so the public hostname serves only the mobile console, cryptographic isolation of web vs mobile JWTs, brute-force lockout with escalating backoff on the password login CCR/SRT actually use, a login audit table, and an admin unlock.

**Architecture:** No new subsystems. `src/proxy.ts` gains one early branch: when the request's hostname is in `MOBILE_PUBLIC_HOSTS`, only `/m`, `/api/mobile/**` (minus the legacy Kotlin password endpoint), the four `/api/auth/*` endpoints the console uses, two lookup APIs, uploads and statics pass; everything else is 404. Web `/api/auth/login` (which `/m/login` posts to — the console then bridges to a mobile JWT via `/api/mobile/auth/from-web`) gets lockout columns on `users` and writes one row per attempt to a new `fc_login_events` table. JWT secrets move to one module that refuses to start production when web and mobile secrets are missing or identical. Pure policy (allow-list, backoff table, client-IP, secret checks) lives in small `src/lib/*.ts` files with unit tests; routes only wire them.

**Tech Stack:** Next.js 16 App Router (`src/proxy.ts` request proxy, `src/instrumentation.ts` startup hook), React 19, `jose` HS256, `mssql` raw pools (`getPool` = WriteUser, `getReadPool` = ReadUser), Prisma (`db.mobileUser`), zod, Vitest 4, TanStack Query 5 (Settings UI).

**Findings this plan is built on (verified 2026-09-08):**
- `/m/login` calls web `POST /api/auth/login` (table `users`, cookie `fleetops_token`, 8h) then `GET /api/mobile/auth/from-web` to mint the 30-day mobile bearer JWT. CCR/SRT passwords therefore live in `users.password_hash`, **not** `mobile_users`. Lockout goes on `users`.
- `POST /api/mobile/auth/login` (checks `mobile_users.password_hash`) is the archived Kotlin app's endpoint. Unused by `/m`. Denied on the public host.
- Non-`/api/mobile` endpoints the console calls: `/api/auth/login`, `/api/auth/sso`, `/api/fleet/vehicle-lookup`, `/api/lta-inspections`. Statics: `/sw.js`, `/sw-replay.js`, `/manifest.webmanifest`, `/_next/**`, logo svg/png, `/uploads/**` (rewritten to `/api/media/**`).
- Web `verifyToken` (`src/lib/auth.ts:38`) does not reject `type: 'mobile'` payloads; `MOBILE_JWT_SECRET` falls back to `JWT_SECRET` → a 30-day mobile token pasted into the web cookie is a dashboard session when secrets are shared.
- Three routes duplicate the X-Forwarded-For (rightmost hop) extraction: `src/app/api/auth/login/route.ts:21-24`, `src/app/api/mobile/auth/login/route.ts:18-21`, `src/app/api/mobile/auth/sso/route.ts:67-70`.
- HSTS is already emitted in production (`src/proxy.ts` `addSecurityHeaders`). Nothing to do.
- `users` migrations are idempotent `scripts/*.ts` guarded by `sys.columns` (pattern: `scripts/add-users-last-activity.ts`).

**Deploy caveats (surface to the user at hand-off):**
1. Run `scripts/add-users-lockout.ts` and `scripts/add-login-events.ts` on UAT (GBWH03V) and PROD (CRMDB01V) **before** deploying the build. Never run against the live DB without explicit sign-off (AGENTS.md).
2. Production will **refuse to start** unless `MOBILE_JWT_SECRET` is set, ≥32 chars, and ≠ `JWT_SECRET`. Set it on UAT and PROD first. If it was previously unset, every existing mobile token becomes invalid → drivers log in once more; queued offline items that get a 401 are re-queued on the next login (existing `/m` behaviour).
3. SSO from the public hostname will not work in Phase A: `redirect_uri` is a single static value (`AZURE_AD_REDIRECT_URI` / `PUBLIC_APP_URL`). CCR/SRT use passwords, so this is acceptable; per-host redirect is Phase B.

---

### Task 0: Branch

**Files:** none

- [ ] **Step 1: Confirm clean tree on main, create branch**

Run:
```bash
git status --porcelain && git branch --show-current
git checkout -b feat/public-mobile-hardening-a
```
Expected: empty porcelain output, `main`, then `Switched to a new branch 'feat/public-mobile-hardening-a'`.

---

### Task 1: `getClientIp` helper (one implementation, three call sites)

**Files:**
- Create: `src/lib/client-ip.ts`
- Create: `src/lib/client-ip.test.ts`
- Modify: `src/app/api/auth/login/route.ts:20-24`
- Modify: `src/app/api/mobile/auth/login/route.ts:18-21`
- Modify: `src/app/api/mobile/auth/sso/route.ts:67-70`

- [ ] **Step 1: Write the failing test**

`src/lib/client-ip.test.ts`:
```ts
import { describe, it, expect } from 'vitest';
import { getClientIp } from './client-ip';

function req(headers: Record<string, string>) {
  return { headers: new Headers(headers) };
}

describe('getClientIp', () => {
  it('takes the rightmost X-Forwarded-For hop (appended by the trusted proxy)', () => {
    expect(getClientIp(req({ 'x-forwarded-for': '203.0.113.9, 10.88.0.5' }))).toBe('10.88.0.5');
  });

  it('trims a single-hop header', () => {
    expect(getClientIp(req({ 'x-forwarded-for': ' 203.0.113.9 ' }))).toBe('203.0.113.9');
  });

  it('falls back to X-Real-IP', () => {
    expect(getClientIp(req({ 'x-real-ip': '198.51.100.7' }))).toBe('198.51.100.7');
  });

  it("returns 'unknown' when neither header is present", () => {
    expect(getClientIp(req({}))).toBe('unknown');
  });

  it("returns 'unknown' when the last hop is empty and no X-Real-IP", () => {
    expect(getClientIp(req({ 'x-forwarded-for': '203.0.113.9,' }))).toBe('unknown');
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run src/lib/client-ip.test.ts`
Expected: FAIL — `Failed to resolve import "./client-ip"`.

- [ ] **Step 3: Write the implementation**

`src/lib/client-ip.ts`:
```ts
import type { NextRequest } from 'next/server';

/**
 * Client IP for rate-limit keys and login audit rows.
 *
 * Uses the RIGHTMOST X-Forwarded-For hop — the one appended by the proxy
 * nearest to us (Entra Application Proxy connector, DMZ nginx), which a client
 * cannot forge. Leftmost hops are attacker-controlled. Falls back to X-Real-IP,
 * then 'unknown' (NextRequest exposes no socket address).
 *
 * Behind Entra Application Proxy every request arrives from the connector on
 * the app server itself, so a per-IP limiter that ignored this header would
 * throttle all drivers as one client. Verify the header during the pilot:
 * docs/deploy/entra-app-proxy.md.
 */
export function getClientIp(request: Pick<NextRequest, 'headers'>): string {
  const forwarded = request.headers.get('x-forwarded-for');
  if (forwarded) {
    const last = forwarded.split(',').pop()?.trim();
    if (last) return last;
  }
  const real = request.headers.get('x-real-ip')?.trim();
  return real || 'unknown';
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run src/lib/client-ip.test.ts`
Expected: PASS, 5 tests.

- [ ] **Step 5: Replace the three duplicated extractions**

In `src/app/api/auth/login/route.ts` replace:
```ts
    // Rate limit by IP — use rightmost trusted proxy IP or connection IP
    const forwarded = request.headers.get('x-forwarded-for');
    const ip = forwarded
      ? forwarded.split(',').pop()?.trim() || 'unknown'
      : request.headers.get('x-real-ip') || 'unknown';
```
with:
```ts
    // Rate limit by IP — rightmost trusted-proxy hop (see src/lib/client-ip.ts).
    const ip = getClientIp(request);
```
and add `import { getClientIp } from '@/lib/client-ip';` after the `checkRateLimit` import.

In `src/app/api/mobile/auth/login/route.ts` replace:
```ts
    const forwarded = request.headers.get('x-forwarded-for');
    const ip = forwarded
      ? forwarded.split(',').pop()?.trim() || 'unknown'
      : request.headers.get('x-real-ip') || 'unknown';
```
with:
```ts
    const ip = getClientIp(request);
```
and add `import { getClientIp } from '@/lib/client-ip';` after the `checkRateLimit` import.

In `src/app/api/mobile/auth/sso/route.ts` replace the identical four lines (currently 67-70) with `const ip = getClientIp(request);` and add the same import next to its `checkRateLimit` import.

- [ ] **Step 6: Verify existing login tests still pass and types compile**

Run: `npx vitest run src/app/api/auth/login && npx tsc --noEmit`
Expected: PASS; no type errors.

- [ ] **Step 7: Commit**

```bash
git add src/lib/client-ip.ts src/lib/client-ip.test.ts src/app/api/auth/login/route.ts src/app/api/mobile/auth/login/route.ts src/app/api/mobile/auth/sso/route.ts
git commit -m "refactor(auth): single getClientIp helper for rate-limit keys (rightmost XFF hop)"
```

---

### Task 2: Public-host allow-list in the request proxy

**Files:**
- Create: `src/lib/public-host.ts`
- Create: `src/lib/public-host.test.ts`
- Create: `src/proxy.test.ts`
- Modify: `src/proxy.ts` (imports + top of `proxy()`)
- Modify: `.env.example` (after `PORTAL_PUBLIC_URL=` block)

- [ ] **Step 1: Write the failing policy tests**

`src/lib/public-host.test.ts`:
```ts
import { describe, it, expect } from 'vitest';
import {
  parsePublicHosts,
  requestHost,
  isPublicMobileHost,
  publicHostDecision,
} from './public-host';

describe('parsePublicHosts', () => {
  it('splits, trims, lowercases and drops blanks', () => {
    expect([...parsePublicHosts(' Fleetops-M.goldbell.com.sg , ,fleetops-mobile.internal ')]).toEqual([
      'fleetops-m.goldbell.com.sg',
      'fleetops-mobile.internal',
    ]);
  });
  it('returns an empty set for undefined / empty', () => {
    expect(parsePublicHosts(undefined).size).toBe(0);
    expect(parsePublicHosts('').size).toBe(0);
  });
});

describe('requestHost', () => {
  it('prefers the first X-Forwarded-Host hop over Host', () => {
    const h = new Headers({ host: 'localhost:4010', 'x-forwarded-host': 'fleetops-m.goldbell.com.sg, other' });
    expect(requestHost(h)).toBe('fleetops-m.goldbell.com.sg');
  });
  it('falls back to Host and strips the port, lowercased', () => {
    expect(requestHost(new Headers({ host: 'Fleetops-M.goldbell.com.sg:4010' }))).toBe('fleetops-m.goldbell.com.sg');
  });
  it('returns empty string when neither header is present', () => {
    expect(requestHost(new Headers())).toBe('');
  });
});

describe('isPublicMobileHost', () => {
  const hosts = parsePublicHosts('fleetops-m.goldbell.com.sg');
  it('is false when no public hosts are configured', () => {
    expect(isPublicMobileHost(new Headers({ host: 'fleetops-m.goldbell.com.sg' }), new Set())).toBe(false);
  });
  it('matches the configured host', () => {
    expect(isPublicMobileHost(new Headers({ host: 'fleetops-m.goldbell.com.sg:443' }), hosts)).toBe(true);
  });
  it('does not match LAN hosts', () => {
    expect(isPublicMobileHost(new Headers({ host: '10.88.0.69:4010' }), hosts)).toBe(false);
  });
});

describe('publicHostDecision', () => {
  const allow = [
    '/m',
    '/m/assignments',
    '/m/login',
    '/api/mobile/reports',
    '/api/mobile/auth/from-web',
    '/api/mobile/auth/sso',
    '/api/auth/login',
    '/api/auth/logout',
    '/api/auth/sso',
    '/api/auth/sso/callback',
    '/api/fleet/vehicle-lookup',
    '/api/lta-inspections',
    '/api/lta-inspections/SGX1234A',
    '/uploads/breakdown/abc/photo.jpg',
    '/uploads/clips/evidence.mp4',
    '/api/media/breakdown/abc/photo.jpg',
    '/_next/static/chunks/main.js',
    '/sw.js',
    '/sw-replay.js',
    '/manifest.webmanifest',
    '/favicon.ico',
    '/goldbell-group-logo.svg',
  ];
  it.each(allow)('allows %s', (p) => {
    expect(publicHostDecision(p)).toBe('allow');
  });

  const deny = [
    '/login',
    '/settings',
    '/recoveries',
    '/api/auth/me',
    '/api/auth/change-password',
    '/api/settings/users',
    '/api/fleet/listing',
    '/api/mobile/auth/login',
    '/design-preview',
    '/r/abc',
    '/q/token',
    '/api/runner/link',
  ];
  it.each(deny)('denies %s', (p) => {
    expect(publicHostDecision(p)).toBe('deny');
  });

  it('redirects the bare root to /m', () => {
    expect(publicHostDecision('/')).toBe('redirect-to-m');
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run src/lib/public-host.test.ts`
Expected: FAIL — `Failed to resolve import "./public-host"`.

- [ ] **Step 3: Write the policy module**

`src/lib/public-host.ts`:
```ts
/**
 * Public mobile edge gating.
 *
 * When FleetOps is published to the internet (Entra Application Proxy in
 * passthrough mode, or a DMZ reverse proxy) the public hostname must serve
 * ONLY the mobile console and the endpoints it calls. Dashboard pages, every
 * other /api/**, settings, runner/quotation surfaces are 404 on that hostname,
 * so the app-level surface matches what is actually meant to be exposed.
 * LAN / VPN hostnames are untouched.
 *
 * Hostnames come from MOBILE_PUBLIC_HOSTS (comma-separated, no scheme/port).
 * Empty → gating disabled (dev, UAT-on-LAN). Matched against the first
 * X-Forwarded-Host hop, then Host — Application Proxy may rewrite Host to the
 * internal URL, so list that internal alias too (docs/deploy/entra-app-proxy.md).
 */

export type PublicHostDecision = 'allow' | 'redirect-to-m' | 'deny';

const STATIC_EXT = /\.(svg|png|jpg|jpeg|ico|css|js|woff2?|webmanifest|map)$/i;
// Runtime-uploaded video evidence (/uploads/**.mp4 → /api/media rewrite).
const MEDIA_EXT = /\.(mp4|mov|webm|3gp|m4v)$/i;

/** Exact paths the mobile console calls outside /m and /api/mobile. */
const EXACT_ALLOW = new Set([
  '/api/auth/login', // /m/login posts here (users table), then bridges via /api/mobile/auth/from-web
  '/api/auth/logout',
  '/api/auth/sso',
  '/api/auth/sso/callback',
  '/api/fleet/vehicle-lookup',
  '/api/lta-inspections',
  '/sw.js',
  '/sw-replay.js',
  '/manifest.webmanifest',
]);

const PREFIX_ALLOW = [
  '/m/',
  '/api/mobile/',
  '/api/lta-inspections/',
  '/uploads/',
  '/api/media/',
  '/_next/',
  '/favicon',
];

/**
 * Denied even though it sits under an allowed prefix: the archived Kotlin app's
 * password endpoint (mobile_users.password_hash). The web console never calls
 * it, so on the internet it is only a second credential-guessing surface.
 */
const DENY_UNDER_ALLOWED_PREFIX = new Set(['/api/mobile/auth/login']);

export function parsePublicHosts(raw: string | undefined): Set<string> {
  return new Set(
    (raw ?? '')
      .split(',')
      .map((h) => h.trim().toLowerCase())
      .filter(Boolean),
  );
}

/** Hostname the client asked for: first X-Forwarded-Host hop, else Host; port stripped, lowercased. */
export function requestHost(headers: Headers): string {
  const forwarded = headers.get('x-forwarded-host');
  const raw = (forwarded ? forwarded.split(',')[0] : headers.get('host')) ?? '';
  return raw.trim().toLowerCase().replace(/:\d+$/, '');
}

export function isPublicMobileHost(headers: Headers, publicHosts: Set<string>): boolean {
  if (publicHosts.size === 0) return false;
  return publicHosts.has(requestHost(headers));
}

export function publicHostDecision(pathname: string): PublicHostDecision {
  if (pathname === '/') return 'redirect-to-m';
  if (DENY_UNDER_ALLOWED_PREFIX.has(pathname)) return 'deny';
  if (pathname === '/m') return 'allow';
  if (EXACT_ALLOW.has(pathname)) return 'allow';
  if (PREFIX_ALLOW.some((prefix) => pathname.startsWith(prefix))) return 'allow';
  if (STATIC_EXT.test(pathname) || MEDIA_EXT.test(pathname)) return 'allow';
  return 'deny';
}
```

- [ ] **Step 4: Run policy tests**

Run: `npx vitest run src/lib/public-host.test.ts`
Expected: PASS (all `it.each` cases green).

- [ ] **Step 5: Write the failing proxy integration test**

`src/proxy.test.ts`:
```ts
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { NextRequest } from 'next/server';

// The proxy only needs verifyToken; keep mssql / db out of this test.
vi.mock('@/lib/auth', () => ({ verifyToken: vi.fn(async () => null) }));

import { proxy } from './proxy';

const PUBLIC_HOST = 'fleetops-m.goldbell.com.sg';

function get(path: string, headers: Record<string, string> = {}) {
  return new NextRequest(`http://10.88.0.69:4010${path}`, { headers });
}
const viaProxy = { 'x-forwarded-host': PUBLIC_HOST, 'x-forwarded-proto': 'https' };

describe('proxy — public mobile host gating', () => {
  beforeEach(() => {
    process.env.MOBILE_PUBLIC_HOSTS = PUBLIC_HOST;
  });
  afterEach(() => {
    delete process.env.MOBILE_PUBLIC_HOSTS;
  });

  it('404s dashboard pages on the public host', async () => {
    const res = await proxy(get('/settings', viaProxy));
    expect(res.status).toBe(404);
  });

  it('404s with the JSON envelope for non-mobile APIs on the public host', async () => {
    const res = await proxy(get('/api/settings/users', viaProxy));
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ success: false, error: 'Not found' });
  });

  it('404s the legacy mobile password endpoint on the public host', async () => {
    const res = await proxy(get('/api/mobile/auth/login', viaProxy));
    expect(res.status).toBe(404);
  });

  it('lets the mobile console and its APIs through on the public host', async () => {
    expect((await proxy(get('/m/assignments', viaProxy))).status).toBe(200);
    expect((await proxy(get('/api/mobile/reports', viaProxy))).status).toBe(200);
    expect((await proxy(get('/api/auth/login', viaProxy))).status).toBe(200);
  });

  it('redirects / to https://<public-host>/m', async () => {
    const res = await proxy(get('/', viaProxy));
    expect(res.status).toBe(307);
    expect(res.headers.get('location')).toBe(`https://${PUBLIC_HOST}/m`);
  });

  it('still emits security headers on a public-host 404', async () => {
    const res = await proxy(get('/settings', viaProxy));
    expect(res.headers.get('X-Frame-Options')).toBe('DENY');
  });

  it('leaves LAN hosts alone (dashboard still bounces to /login)', async () => {
    const res = await proxy(get('/settings', { 'x-forwarded-host': '10.88.0.69:4010' }));
    expect(res.status).toBe(307);
    expect(new URL(res.headers.get('location')!).pathname).toBe('/login');
  });

  it('is inert when MOBILE_PUBLIC_HOSTS is unset', async () => {
    delete process.env.MOBILE_PUBLIC_HOSTS;
    const res = await proxy(get('/settings', viaProxy));
    expect(res.status).toBe(307);
    expect(new URL(res.headers.get('location')!).pathname).toBe('/login');
  });
});
```

- [ ] **Step 6: Run proxy test to verify it fails**

Run: `npx vitest run src/proxy.test.ts`
Expected: FAIL — public-host cases get 307 to `/login` (or 200) instead of 404 / `/m` redirect.

- [ ] **Step 7: Wire the gate into `src/proxy.ts`**

Add import after the existing `rolesOf` import:
```ts
import {
  isPublicMobileHost,
  parsePublicHosts,
  publicHostDecision,
  requestHost,
} from '@/lib/public-host';
```

Replace the first lines of `proxy()`:
```ts
export async function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;

  if (isPublicPath(pathname)) {
```
with:
```ts
export async function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;

  // Public mobile edge (Entra Application Proxy / DMZ): the public hostname
  // serves only the mobile console + its APIs. Everything else is 404 here,
  // before any cookie logic runs. LAN hostnames skip this block entirely.
  const publicHosts = parsePublicHosts(process.env.MOBILE_PUBLIC_HOSTS);
  if (isPublicMobileHost(request.headers, publicHosts)) {
    const decision = publicHostDecision(pathname);
    if (decision === 'redirect-to-m') {
      // Absolute URL built from the public hostname, not request.url — behind
      // Application Proxy request.url may carry the internal host.
      const response = NextResponse.redirect(`https://${requestHost(request.headers)}/m`);
      addSecurityHeaders(response);
      return response;
    }
    if (decision === 'deny') {
      const response = pathname.startsWith('/api/')
        ? NextResponse.json({ success: false, error: 'Not found' }, { status: 404 })
        : new NextResponse(null, { status: 404 });
      addSecurityHeaders(response);
      return response;
    }
  }

  if (isPublicPath(pathname)) {
```

- [ ] **Step 8: Run both tests**

Run: `npx vitest run src/proxy.test.ts src/lib/public-host.test.ts`
Expected: PASS.

- [ ] **Step 9: Document the env var**

In `.env.example`, after the `PORTAL_PUBLIC_URL=` line, add:
```bash

# Public mobile edge (Entra Application Proxy passthrough / DMZ proxy).
# Comma-separated hostnames, no scheme or port. On these hosts the app serves
# ONLY /m, /api/mobile/** (minus the legacy /api/mobile/auth/login), the auth
# endpoints the console uses, /uploads and statics; everything else is 404.
# Matched against X-Forwarded-Host first, then Host — if App Proxy translates
# the Host header to the internal URL, list that internal hostname as well.
# Leave blank on LAN / dev. See docs/deploy/entra-app-proxy.md.
# e.g. fleetops-m.goldbell.com.sg,fleetops-mobile.internal
MOBILE_PUBLIC_HOSTS=
```

- [ ] **Step 10: Lint + typecheck + commit**

Run: `npm run lint && npx tsc --noEmit`
Expected: clean.

```bash
git add src/lib/public-host.ts src/lib/public-host.test.ts src/proxy.ts src/proxy.test.ts .env.example
git commit -m "feat(security): host allow-list — public mobile hostname serves only /m and its APIs"
```

---

### Task 3: JWT secret isolation + token-type guard + fail-fast startup

**Files:**
- Create: `src/lib/jwt-secrets.ts`
- Create: `src/lib/jwt-secrets.test.ts`
- Create: `src/lib/token-isolation.test.ts`
- Create: `src/instrumentation.ts`
- Modify: `src/lib/auth.ts:8-14, 38-47`
- Modify: `src/lib/mobile-auth.ts:27-36, 62-71`
- Modify: `.env.example` (`MOBILE_JWT_SECRET` comment)

- [ ] **Step 1: Write the failing secret-policy test**

`src/lib/jwt-secrets.test.ts`:
```ts
import { describe, it, expect } from 'vitest';
import {
  getWebJwtSecret,
  getMobileJwtSecret,
  jwtSecretProblems,
  assertJwtSecretIsolation,
} from './jwt-secrets';

const WEB = 'w'.repeat(32);
const MOBILE = 'm'.repeat(32);

describe('getWebJwtSecret / getMobileJwtSecret', () => {
  it('encodes JWT_SECRET', () => {
    expect(getWebJwtSecret({ JWT_SECRET: WEB })).toEqual(new TextEncoder().encode(WEB));
  });
  it('throws on a short or missing JWT_SECRET', () => {
    expect(() => getWebJwtSecret({})).toThrow(/JWT_SECRET/);
    expect(() => getWebJwtSecret({ JWT_SECRET: 'short' })).toThrow(/32/);
  });
  it('mobile prefers MOBILE_JWT_SECRET and falls back to JWT_SECRET', () => {
    expect(getMobileJwtSecret({ JWT_SECRET: WEB, MOBILE_JWT_SECRET: MOBILE })).toEqual(new TextEncoder().encode(MOBILE));
    expect(getMobileJwtSecret({ JWT_SECRET: WEB })).toEqual(new TextEncoder().encode(WEB));
  });
});

describe('jwtSecretProblems', () => {
  it('is empty when both secrets are long and different', () => {
    expect(jwtSecretProblems({ JWT_SECRET: WEB, MOBILE_JWT_SECRET: MOBILE })).toEqual([]);
  });
  it('flags a missing mobile secret', () => {
    expect(jwtSecretProblems({ JWT_SECRET: WEB })).toEqual(['MOBILE_JWT_SECRET missing or shorter than 32 characters']);
  });
  it('flags identical secrets', () => {
    expect(jwtSecretProblems({ JWT_SECRET: WEB, MOBILE_JWT_SECRET: WEB })).toEqual(['MOBILE_JWT_SECRET must differ from JWT_SECRET']);
  });
});

describe('assertJwtSecretIsolation', () => {
  it('is a no-op outside production', () => {
    expect(() => assertJwtSecretIsolation({ NODE_ENV: 'development', JWT_SECRET: WEB })).not.toThrow();
    expect(() => assertJwtSecretIsolation({ NODE_ENV: 'test' })).not.toThrow();
  });
  it('throws in production when secrets are shared or missing', () => {
    expect(() => assertJwtSecretIsolation({ NODE_ENV: 'production', JWT_SECRET: WEB })).toThrow(/refusing to start/);
    expect(() => assertJwtSecretIsolation({ NODE_ENV: 'production', JWT_SECRET: WEB, MOBILE_JWT_SECRET: WEB })).toThrow(/differ/);
  });
  it('passes in production when isolated', () => {
    expect(() => assertJwtSecretIsolation({ NODE_ENV: 'production', JWT_SECRET: WEB, MOBILE_JWT_SECRET: MOBILE })).not.toThrow();
  });
});
```

- [ ] **Step 2: Run to verify it fails**

Run: `npx vitest run src/lib/jwt-secrets.test.ts`
Expected: FAIL — module not found.

- [ ] **Step 3: Write the secrets module**

`src/lib/jwt-secrets.ts`:
```ts
/**
 * JWT secret resolution + production isolation check.
 *
 * Web (fleetops_token cookie, 8h) and mobile (bearer, 30d) tokens are both
 * HS256. If they share a secret, a 30-day mobile token pasted into the web
 * cookie verifies as a dashboard session. Dev may fall back to JWT_SECRET for
 * both; production must not — src/instrumentation.ts calls
 * assertJwtSecretIsolation() at server start and refuses to boot otherwise.
 */

const MIN_SECRET_LENGTH = 32;

type Env = Record<string, string | undefined>;

export function getWebJwtSecret(env: Env = process.env): Uint8Array {
  const raw = env.JWT_SECRET;
  if (!raw || raw.length < MIN_SECRET_LENGTH) {
    throw new Error('JWT_SECRET must be set and at least 32 characters');
  }
  return new TextEncoder().encode(raw);
}

export function getMobileJwtSecret(env: Env = process.env): Uint8Array {
  const raw = env.MOBILE_JWT_SECRET || env.JWT_SECRET;
  if (!raw || raw.length < MIN_SECRET_LENGTH) {
    throw new Error(
      'MOBILE_JWT_SECRET (or JWT_SECRET fallback) must be set and at least 32 characters',
    );
  }
  return new TextEncoder().encode(raw);
}

/** Problems with the secret configuration; empty when production-safe. */
export function jwtSecretProblems(env: Env = process.env): string[] {
  const problems: string[] = [];
  const web = env.JWT_SECRET ?? '';
  const mobile = env.MOBILE_JWT_SECRET ?? '';
  if (web.length < MIN_SECRET_LENGTH) problems.push('JWT_SECRET missing or shorter than 32 characters');
  if (mobile.length < MIN_SECRET_LENGTH) problems.push('MOBILE_JWT_SECRET missing or shorter than 32 characters');
  if (web && mobile && web === mobile) problems.push('MOBILE_JWT_SECRET must differ from JWT_SECRET');
  return problems;
}

/** Throws in production when web and mobile tokens are not cryptographically isolated. */
export function assertJwtSecretIsolation(env: Env = process.env): void {
  if (env.NODE_ENV !== 'production') return;
  const problems = jwtSecretProblems(env);
  if (problems.length > 0) {
    throw new Error(`[jwt] refusing to start: ${problems.join('; ')}`);
  }
}
```

- [ ] **Step 4: Run to verify it passes**

Run: `npx vitest run src/lib/jwt-secrets.test.ts`
Expected: PASS.

- [ ] **Step 5: Write the failing cross-type token test**

`src/lib/token-isolation.test.ts`:
```ts
import { describe, it, expect, vi, beforeAll } from 'vitest';
import type { MobileUser } from '@prisma/client';

// Keep mssql / Prisma out of this test — only the jose paths matter here.
vi.mock('@/lib/db', () => ({ getPool: vi.fn(), sql: {} }));
vi.mock('@/server/db', () => ({ db: {} }));

import { signToken, verifyToken } from './auth';
import { signMobileToken, verifyMobileToken } from './mobile-auth';

const mobileUser = { id: 'mu_1', email: 'ccr@goldbell.com.sg', role: 'FIELD_OFFICER' } as unknown as MobileUser;
const webUser = { userId: 1, email: 'a@b.com', role: 'manager' as const, branchId: null };

beforeAll(() => {
  process.env.JWT_SECRET = 'web-secret-web-secret-web-secret-web-secret';
  // Worst case: dev fallback where both sides share one secret.
  delete process.env.MOBILE_JWT_SECRET;
});

describe('web ↔ mobile token isolation', () => {
  it('web verify rejects a mobile token even when the secret is shared', async () => {
    const token = await signMobileToken(mobileUser);
    expect(await verifyToken(token)).toBeNull();
  });

  it('mobile verify rejects a web token', async () => {
    const token = await signToken(webUser);
    expect(await verifyMobileToken(token)).toBeNull();
  });

  it('web verify still accepts a web token', async () => {
    const token = await signToken(webUser);
    expect((await verifyToken(token))?.userId).toBe(1);
  });

  it('mobile verify still accepts a mobile token', async () => {
    const token = await signMobileToken(mobileUser);
    expect((await verifyMobileToken(token))?.sub).toBe('mu_1');
  });

  it('rejects an alg=none token on both sides', async () => {
    const header = Buffer.from(JSON.stringify({ alg: 'none', typ: 'JWT' })).toString('base64url');
    const body = Buffer.from(JSON.stringify({ userId: 1, email: 'a@b.com', role: 'super_admin', type: 'mobile', sub: 'mu_1' })).toString('base64url');
    const forged = `${header}.${body}.`;
    expect(await verifyToken(forged)).toBeNull();
    expect(await verifyMobileToken(forged)).toBeNull();
  });
});
```

- [ ] **Step 6: Run to verify the first case fails**

Run: `npx vitest run src/lib/token-isolation.test.ts`
Expected: FAIL on "web verify rejects a mobile token" (currently returns the payload).

- [ ] **Step 7: Switch `src/lib/auth.ts` to the shared secret + type guard**

Replace lines 8-14:
```ts
function getJwtSecret(): Uint8Array {
  const raw = process.env.JWT_SECRET;
  if (!raw || raw.length < 32) {
    throw new Error('JWT_SECRET must be set and at least 32 characters');
  }
  return new TextEncoder().encode(raw);
}
```
with:
```ts
import { getWebJwtSecret } from '@/lib/jwt-secrets';
```
(place it with the other imports at the top of the file).

In `signToken`, change `.sign(getJwtSecret())` to `.sign(getWebJwtSecret())`.

Replace `verifyToken`:
```ts
export async function verifyToken(
  token: string,
): Promise<AuthUser | null> {
  try {
    const { payload } = await jwtVerify(token, getJwtSecret());
    return payload as unknown as AuthUser;
  } catch {
    return null;
  }
}
```
with:
```ts
export async function verifyToken(
  token: string,
): Promise<AuthUser | null> {
  try {
    const { payload } = await jwtVerify(token, getWebJwtSecret(), { algorithms: ['HS256'] });
    // A mobile bearer token (30-day, `type: 'mobile'`) is never a web session,
    // even in dev where both sides may share one secret.
    if ((payload as { type?: string }).type === 'mobile') return null;
    return payload as unknown as AuthUser;
  } catch {
    return null;
  }
}
```

- [ ] **Step 8: Switch `src/lib/mobile-auth.ts` to the shared secret + alg pin**

Delete the local `getMobileJwtSecret` function (lines 27-36) and add `import { getMobileJwtSecret } from '@/lib/jwt-secrets';` with the other imports. Update the header comment's "JWT secret strategy" bullet to: `JWT secret: src/lib/jwt-secrets.ts (MOBILE_JWT_SECRET, dev fallback JWT_SECRET; production refuses to start unless isolated).`

In `verifyMobileToken`, change:
```ts
    const { payload } = await jwtVerify(token, getMobileJwtSecret());
```
to:
```ts
    const { payload } = await jwtVerify(token, getMobileJwtSecret(), { algorithms: ['HS256'] });
```

- [ ] **Step 9: Run the isolation test**

Run: `npx vitest run src/lib/token-isolation.test.ts src/lib/mobile`
Expected: PASS (existing `src/lib/mobile/auth.test.tsx` unaffected).

- [ ] **Step 10: Add the startup assertion**

Read `node_modules/next/dist/docs/01-app/02-guides/instrumentation.md` (convention: `src/instrumentation.ts` exporting `register`, runs once per server start, must complete before requests are served).

`src/instrumentation.ts`:
```ts
/**
 * Next.js instrumentation hook — runs once when a server instance starts.
 *
 * Fails fast in production when web and mobile JWT secrets are missing or
 * identical: a service that refuses to start beats one that silently accepts
 * 30-day mobile tokens as dashboard sessions. No-op in dev/test.
 */
export async function register() {
  if (process.env.NEXT_RUNTIME !== 'nodejs') return;
  const { assertJwtSecretIsolation } = await import('@/lib/jwt-secrets');
  assertJwtSecretIsolation();
}
```

- [ ] **Step 11: Update `.env.example`**

Replace:
```bash
# Mobile app
MOBILE_JWT_SECRET=
```
with:
```bash
# Mobile app — signs the 30-day /api/mobile bearer JWT.
# REQUIRED in production, >= 32 chars, and MUST differ from JWT_SECRET
# (the server refuses to start otherwise — src/instrumentation.ts). Dev may
# leave it blank to fall back to JWT_SECRET.
MOBILE_JWT_SECRET=
```

- [ ] **Step 12: Full test + typecheck + commit**

Run: `npx vitest run src/lib && npx tsc --noEmit && npm run lint`
Expected: PASS / clean.

```bash
git add src/lib/jwt-secrets.ts src/lib/jwt-secrets.test.ts src/lib/token-isolation.test.ts src/lib/auth.ts src/lib/mobile-auth.ts src/instrumentation.ts .env.example
git commit -m "feat(security): isolate web/mobile JWT secrets, reject cross-type tokens, fail fast at startup"
```

---

### Task 4: Brute-force lockout with escalating backoff on `users`

**Files:**
- Create: `scripts/add-users-lockout.ts`
- Create: `src/lib/login-lockout.ts`
- Create: `src/lib/login-lockout.test.ts`
- Modify: `src/app/api/auth/login/route.ts` (SELECT, locked branch, bad-password branch, success branch)
- Modify: `src/app/api/auth/login/route.test.ts` (fixture + 3 new cases)

- [ ] **Step 1: Write the migration script**

`scripts/add-users-lockout.ts`:
```ts
/**
 * Idempotent migration: brute-force lockout columns on users.
 *
 *   failed_login_count INT NOT NULL DEFAULT 0 — consecutive bad passwords
 *   locked_until       DATETIME2 NULL         — login refused while GETDATE() < locked_until
 *
 * Both reset on a successful login or an admin unlock
 * (POST /api/settings/users/[id]/unlock). Backoff table: src/lib/login-lockout.ts.
 * Comparisons happen in SQL against GETDATE() (SGT wall time, project convention).
 *
 * Run: npx tsx scripts/add-users-lockout.ts
 */
import dotenv from 'dotenv';
dotenv.config({ path: '.env.local' });
import { getPool } from '../src/lib/db';

async function main() {
  const pool = await getPool();
  await pool.request().query(`
    IF NOT EXISTS (
      SELECT 1 FROM sys.columns
      WHERE object_id = OBJECT_ID('users') AND name = 'failed_login_count'
    )
    BEGIN
      ALTER TABLE users ADD failed_login_count INT NOT NULL
        CONSTRAINT DF_users_failed_login_count DEFAULT 0;
    END
  `);
  await pool.request().query(`
    IF NOT EXISTS (
      SELECT 1 FROM sys.columns
      WHERE object_id = OBJECT_ID('users') AND name = 'locked_until'
    )
    BEGIN
      ALTER TABLE users ADD locked_until DATETIME2 NULL;
    END
  `);
  console.log('✓ users.failed_login_count + users.locked_until ready.');
  process.exit(0);
}

main().catch((e) => {
  console.error('migration failed:', e);
  process.exit(1);
});
```

Run it against **dev only** (GBWH03V, shared with UAT — see memory `fleetops-dev-setup`):
```bash
npx tsx scripts/add-users-lockout.ts
```
Expected: `✓ users.failed_login_count + users.locked_until ready.` Do **not** run against CRMDB01V (PROD) without explicit sign-off.

- [ ] **Step 2: Write the failing policy test**

`src/lib/login-lockout.test.ts`:
```ts
import { describe, it, expect } from 'vitest';
import { lockoutAfterFailure, lockState } from './login-lockout';

describe('lockoutAfterFailure', () => {
  it.each([
    [0, 1, 0, false],
    [3, 4, 0, false],
    [4, 5, 60, false],
    [6, 7, 60, false],
    [7, 8, 300, false],
    [8, 9, 300, false],
    [9, 10, 1800, false],
    [13, 14, 1800, false],
    [14, 15, 0, true],
    [40, 41, 0, true],
  ])('after %i prior failures → count %i, lock %is, permanent=%s', (prev, count, seconds, permanent) => {
    expect(lockoutAfterFailure(prev)).toEqual({ failedCount: count, lockSeconds: seconds, permanent });
  });

  it('treats negative / NaN counters as zero', () => {
    expect(lockoutAfterFailure(-3).failedCount).toBe(1);
    expect(lockoutAfterFailure(Number.NaN).failedCount).toBe(1);
  });
});

describe('lockState', () => {
  const now = new Date('2026-09-08T10:00:00+08:00');
  it('none when null or in the past', () => {
    expect(lockState(null, now)).toBe('none');
    expect(lockState('2026-09-08T09:59:00+08:00', now)).toBe('none');
  });
  it('temporary when in the future', () => {
    expect(lockState('2026-09-08T10:05:00+08:00', now)).toBe('temporary');
    expect(lockState(new Date('2026-09-08T10:05:00+08:00'), now)).toBe('temporary');
  });
  it('permanent for the 9999 sentinel', () => {
    expect(lockState('9999-12-31T00:00:00', now)).toBe('permanent');
  });
});
```

- [ ] **Step 3: Run to verify it fails**

Run: `npx vitest run src/lib/login-lockout.test.ts`
Expected: FAIL — module not found.

- [ ] **Step 4: Write the policy module**

`src/lib/login-lockout.ts`:
```ts
/**
 * Brute-force lockout policy for password logins (users table).
 *
 * Consecutive failures → temporary lock with escalating backoff, then a
 * permanent lock only an admin can clear. Pure; the login route persists
 * users.failed_login_count / users.locked_until and compares in SQL against
 * GETDATE() so the app never reasons about SQL Server wall time.
 *
 *   failures 1–4   no lock
 *   failures 5–7   1 minute
 *   failures 8–9   5 minutes
 *   failures 10–14 30 minutes
 *   failures 15+   permanent (locked_until = 9999-12-31, see PERMANENT_LOCK_SQL)
 */

/** Literal the login route writes for a permanent lock. Year 9999 is the sentinel. */
export const PERMANENT_LOCK_SQL = '9999-12-31';
const PERMANENT_LOCK_YEAR = 9999;
const PERMANENT_AFTER = 15;

export interface LockoutStep {
  failedCount: number;
  /** Temporary lock length in seconds; 0 when no new lock applies. */
  lockSeconds: number;
  permanent: boolean;
}

export function lockoutAfterFailure(previousFailedCount: number): LockoutStep {
  const prior = Number.isFinite(previousFailedCount) ? Math.max(0, previousFailedCount) : 0;
  const failedCount = prior + 1;
  if (failedCount >= PERMANENT_AFTER) return { failedCount, lockSeconds: 0, permanent: true };
  const lockSeconds =
    failedCount >= 10 ? 30 * 60 : failedCount >= 8 ? 5 * 60 : failedCount >= 5 ? 60 : 0;
  return { failedCount, lockSeconds, permanent: false };
}

export type LockState = 'none' | 'temporary' | 'permanent';

/** Display-side classification of users.locked_until (server is the enforcer). */
export function lockState(lockedUntil: Date | string | null | undefined, now: Date = new Date()): LockState {
  if (!lockedUntil) return 'none';
  const until = lockedUntil instanceof Date ? lockedUntil : new Date(lockedUntil);
  if (Number.isNaN(until.getTime())) return 'none';
  if (until.getFullYear() >= PERMANENT_LOCK_YEAR) return 'permanent';
  return until.getTime() > now.getTime() ? 'temporary' : 'none';
}
```

- [ ] **Step 5: Run to verify it passes**

Run: `npx vitest run src/lib/login-lockout.test.ts`
Expected: PASS.

- [ ] **Step 6: Write the failing route tests**

In `src/app/api/auth/login/route.test.ts`, add a shared fixture directly after the `postReq` helper:
```ts
const activeRow = {
  id: 1, email: 'a@b.com', password_hash: 'h', status: 'active', role: 'manager', branch_id: 1,
  full_name: 'A', must_change_password: false,
  failed_login_count: 0, locked_until: null, is_locked: 0,
};

/** Text of every UPDATE the route issued, in order. */
function updatesOf(pool: ReturnType<typeof makePool>): string[] {
  return pool.request().query.mock.calls.map((c) => String(c[0]).replace(/\s+/g, ' ').trim()).filter((q) => q.startsWith('UPDATE'));
}
```
and append these cases inside the `describe('POST /api/auth/login')` block:
```ts
  it('locked account → 401 generic body, timing compare still runs, no counter write', async () => {
    const pool = makePool([{ ...activeRow, failed_login_count: 5, locked_until: '2026-09-08T10:05:00', is_locked: 1 }]);
    mocks.getPool.mockResolvedValue(pool);
    const res = await POST(postReq({ email: 'a@b.com', password: 'pw' }));
    expect(res.status).toBe(401);
    expect((await res.json()).error).toBe('Invalid email or password');
    expect(mocks.comparePassword).toHaveBeenCalled();
    expect(updatesOf(pool)).toHaveLength(0);
  });

  it('bad password increments failed_login_count and applies the backoff lock', async () => {
    const pool = makePool([{ ...activeRow, failed_login_count: 4 }]);
    mocks.getPool.mockResolvedValue(pool);
    mocks.comparePassword.mockResolvedValueOnce(false);
    const res = await POST(postReq({ email: 'a@b.com', password: 'wrong' }));
    expect(res.status).toBe(401);
    expect(updatesOf(pool)[0]).toContain('failed_login_count = @count');
    const inputs = pool.request().input.mock.calls.map((c) => [c[0], c[2]]);
    expect(inputs).toContainEqual(['count', 5]);
    expect(inputs).toContainEqual(['lockSeconds', 60]);
    expect(inputs).toContainEqual(['permanent', 0]);
  });

  it('15th failure writes the permanent lock', async () => {
    const pool = makePool([{ ...activeRow, failed_login_count: 14 }]);
    mocks.getPool.mockResolvedValue(pool);
    mocks.comparePassword.mockResolvedValueOnce(false);
    await POST(postReq({ email: 'a@b.com', password: 'wrong' }));
    const inputs = pool.request().input.mock.calls.map((c) => [c[0], c[2]]);
    expect(inputs).toContainEqual(['permanent', 1]);
  });

  it('successful login resets failed_login_count and locked_until', async () => {
    const pool = makePool([{ ...activeRow, failed_login_count: 3 }]);
    mocks.getPool.mockResolvedValue(pool);
    const res = await POST(postReq({ email: 'a@b.com', password: 'pw' }));
    expect(res.status).toBe(200);
    expect(updatesOf(pool)[0]).toContain('failed_login_count = 0, locked_until = NULL');
  });
```

- [ ] **Step 7: Run to verify the new cases fail**

Run: `npx vitest run src/app/api/auth/login/route.test.ts`
Expected: the four new cases FAIL (no lock branch, no counter UPDATE yet); existing cases still pass.

- [ ] **Step 8: Wire lockout into the web login route**

In `src/app/api/auth/login/route.ts`:

Add import:
```ts
import { lockoutAfterFailure, PERMANENT_LOCK_SQL } from '@/lib/login-lockout';
```

Replace the SELECT:
```ts
        `SELECT id, email, password_hash, full_name, role, roles, branch_id, status, must_change_password
         FROM users
         WHERE LOWER(email) = @email`,
```
with:
```ts
        `SELECT id, email, password_hash, full_name, role, roles, branch_id, status, must_change_password,
                failed_login_count, locked_until,
                CASE WHEN locked_until IS NOT NULL AND locked_until > GETDATE() THEN 1 ELSE 0 END AS is_locked
         FROM users
         WHERE LOWER(email) = @email`,
```

Directly after the `if (user.status !== 'active') { ... }` block, insert:
```ts
    if (user.is_locked) {
      // Same body and timing as a bad password — never reveal lock state.
      await comparePassword(password, DUMMY_HASH);
      return NextResponse.json(
        { success: false, error: genericError },
        { status: 401 },
      );
    }
```

Replace the bad-password branch:
```ts
    const valid = await comparePassword(password, user.password_hash);
    if (!valid) {
      return NextResponse.json(
        { success: false, error: genericError },
        { status: 401 },
      );
    }
```
with:
```ts
    const valid = await comparePassword(password, user.password_hash);
    if (!valid) {
      const step = lockoutAfterFailure(Number(user.failed_login_count ?? 0));
      await pool
        .request()
        .input('id', sql.Int, user.id)
        .input('count', sql.Int, step.failedCount)
        .input('lockSeconds', sql.Int, step.lockSeconds)
        .input('permanent', sql.Bit, step.permanent ? 1 : 0)
        .input('permanentUntil', sql.VarChar(10), PERMANENT_LOCK_SQL)
        .query(
          `UPDATE users
           SET failed_login_count = @count,
               locked_until = CASE
                 WHEN @permanent = 1 THEN CAST(@permanentUntil AS DATETIME2)
                 WHEN @lockSeconds > 0 THEN DATEADD(second, @lockSeconds, GETDATE())
                 ELSE NULL
               END
           WHERE id = @id`,
        )
        .catch((err) => {
          // Never fail closed on the audit write, but never swallow silently either.
          console.error('[auth login] failed-attempt stamp failed:', err);
        });
      return NextResponse.json(
        { success: false, error: genericError },
        { status: 401 },
      );
    }
```

Replace the success stamp:
```ts
      .query('UPDATE users SET last_login_at = GETDATE() WHERE id = @id')
```
with:
```ts
      .query('UPDATE users SET last_login_at = GETDATE(), failed_login_count = 0, locked_until = NULL WHERE id = @id')
```

- [ ] **Step 9: Run the route tests**

Run: `npx vitest run src/app/api/auth/login/route.test.ts`
Expected: PASS, all cases.

- [ ] **Step 10: Typecheck + commit**

Run: `npx tsc --noEmit && npm run lint`

```bash
git add scripts/add-users-lockout.ts src/lib/login-lockout.ts src/lib/login-lockout.test.ts src/app/api/auth/login/route.ts src/app/api/auth/login/route.test.ts
git commit -m "feat(auth): brute-force lockout with escalating backoff on password login"
```

---

### Task 5: Login audit table (`fc_login_events`)

**Files:**
- Create: `scripts/add-login-events.ts`
- Create: `src/lib/login-events.ts`
- Create: `src/lib/login-events.test.ts`
- Modify: `src/app/api/auth/login/route.ts` (record every outcome)
- Modify: `src/app/api/auth/login/route.test.ts` (mock + outcome assertions)

- [ ] **Step 1: Write the migration script**

`scripts/add-login-events.ts`:
```ts
/**
 * Idempotent migration: fc_login_events — one row per password-login attempt.
 *
 * With Entra Application Proxy in passthrough mode there is no WAF; this
 * table is the detection signal (credential stuffing, lockout storms) and the
 * forensic trail for IT. Written fire-and-forget from src/lib/login-events.ts.
 *
 * Run: npx tsx scripts/add-login-events.ts
 */
import dotenv from 'dotenv';
dotenv.config({ path: '.env.local' });
import { getPool } from '../src/lib/db';

async function main() {
  const pool = await getPool();
  await pool.request().query(`
    IF NOT EXISTS (SELECT 1 FROM sys.tables WHERE name = 'fc_login_events')
    BEGIN
      CREATE TABLE fc_login_events (
        id          BIGINT IDENTITY(1,1) PRIMARY KEY,
        occurred_at DATETIME2 NOT NULL CONSTRAINT DF_fc_login_events_occurred_at DEFAULT GETDATE(),
        surface     VARCHAR(20)   NOT NULL,  -- 'web-password'
        outcome     VARCHAR(30)   NOT NULL,  -- success | bad_password | unknown_user | locked | disabled | rate_limited
        email       NVARCHAR(255) NULL,
        user_id     INT           NULL,
        ip          VARCHAR(64)   NOT NULL,
        host        NVARCHAR(255) NULL,
        user_agent  NVARCHAR(512) NULL
      );
      CREATE INDEX IX_fc_login_events_occurred ON fc_login_events (occurred_at DESC);
      CREATE INDEX IX_fc_login_events_email    ON fc_login_events (email, occurred_at DESC);
      CREATE INDEX IX_fc_login_events_ip       ON fc_login_events (ip, occurred_at DESC);
    END
  `);
  console.log('✓ fc_login_events ready.');
  process.exit(0);
}

main().catch((e) => {
  console.error('migration failed:', e);
  process.exit(1);
});
```

Run against dev only: `npx tsx scripts/add-login-events.ts` → `✓ fc_login_events ready.`

- [ ] **Step 2: Write the failing module test**

`src/lib/login-events.test.ts`:
```ts
import { describe, it, expect, vi, beforeEach } from 'vitest';

const m = vi.hoisted(() => ({
  query: vi.fn(),
  inputs: [] as Array<[string, unknown]>,
  getPool: vi.fn(),
}));

vi.mock('@/lib/db', () => {
  const req = {
    input(name: string, _type: unknown, value: unknown) {
      m.inputs.push([name, value]);
      return req;
    },
    query: m.query,
  };
  return {
    getPool: m.getPool.mockResolvedValue({ request: () => req }),
    sql: { VarChar: (n: number) => ({ n }), NVarChar: (n: number) => ({ n }), Int: 'Int' },
  };
});

import { recordLoginEvent, loginContext } from './login-events';

beforeEach(() => {
  m.inputs.length = 0;
  m.query.mockReset().mockResolvedValue({ rowsAffected: [1] });
});

describe('loginContext', () => {
  it('captures ip (rightmost XFF), host (X-Forwarded-Host first) and a capped user-agent', () => {
    const headers = new Headers({
      'x-forwarded-for': '203.0.113.9, 10.88.0.5',
      'x-forwarded-host': 'fleetops-m.goldbell.com.sg',
      host: 'localhost:4010',
      'user-agent': 'x'.repeat(600),
    });
    const ctx = loginContext({ headers });
    expect(ctx).toEqual({ ip: '10.88.0.5', host: 'fleetops-m.goldbell.com.sg', userAgent: 'x'.repeat(512) });
  });
  it('nulls host and user-agent when absent', () => {
    expect(loginContext({ headers: new Headers() })).toEqual({ ip: 'unknown', host: null, userAgent: null });
  });
});

describe('recordLoginEvent', () => {
  it('inserts one row with every field bound', async () => {
    recordLoginEvent({
      surface: 'web-password', outcome: 'bad_password', email: 'a@b.com', userId: 7,
      ip: '10.88.0.5', host: 'fleetops-m.goldbell.com.sg', userAgent: 'ua',
    });
    await vi.waitFor(() => expect(m.query).toHaveBeenCalledTimes(1));
    expect(String(m.query.mock.calls[0][0])).toContain('INSERT INTO fc_login_events');
    expect(m.inputs).toEqual([
      ['surface', 'web-password'], ['outcome', 'bad_password'], ['email', 'a@b.com'], ['userId', 7],
      ['ip', '10.88.0.5'], ['host', 'fleetops-m.goldbell.com.sg'], ['ua', 'ua'],
    ]);
  });

  it('never throws and logs when the insert fails', async () => {
    const err = vi.spyOn(console, 'error').mockImplementation(() => {});
    m.query.mockRejectedValueOnce(new Error('boom'));
    expect(() =>
      recordLoginEvent({ surface: 'web-password', outcome: 'success', email: null, userId: null, ip: 'unknown', host: null, userAgent: null }),
    ).not.toThrow();
    await vi.waitFor(() => expect(err).toHaveBeenCalledWith('[login-events] insert failed:', expect.any(Error)));
    err.mockRestore();
  });
});
```

- [ ] **Step 3: Run to verify it fails**

Run: `npx vitest run src/lib/login-events.test.ts`
Expected: FAIL — module not found.

- [ ] **Step 4: Write the module**

`src/lib/login-events.ts`:
```ts
import type { NextRequest } from 'next/server';
import { getPool, sql } from '@/lib/db';
import { getClientIp } from '@/lib/client-ip';
import { requestHost } from '@/lib/public-host';

export type LoginSurface = 'web-password';
export type LoginOutcome =
  | 'success'
  | 'bad_password'
  | 'unknown_user'
  | 'locked'
  | 'disabled'
  | 'rate_limited';

export interface LoginEvent {
  surface: LoginSurface;
  outcome: LoginOutcome;
  email: string | null;
  userId: number | null;
  ip: string;
  host: string | null;
  userAgent: string | null;
}

const UA_MAX = 512;
const IP_MAX = 64;

/** Request-derived fields, captured once per login attempt. */
export function loginContext(
  request: Pick<NextRequest, 'headers'>,
): Pick<LoginEvent, 'ip' | 'host' | 'userAgent'> {
  return {
    ip: getClientIp(request),
    host: requestHost(request.headers) || null,
    userAgent: request.headers.get('user-agent')?.slice(0, UA_MAX) ?? null,
  };
}

/**
 * Fire-and-forget audit row in fc_login_events (scripts/add-login-events.ts).
 * Never awaited on the login hot path, never throws; failures are logged
 * (repo rule: no silently swallowed errors). Write pool — this is a mutation.
 */
export function recordLoginEvent(event: LoginEvent): void {
  void (async () => {
    try {
      const pool = await getPool();
      await pool
        .request()
        .input('surface', sql.VarChar(20), event.surface)
        .input('outcome', sql.VarChar(30), event.outcome)
        .input('email', sql.NVarChar(255), event.email)
        .input('userId', sql.Int, event.userId)
        .input('ip', sql.VarChar(IP_MAX), event.ip.slice(0, IP_MAX))
        .input('host', sql.NVarChar(255), event.host)
        .input('ua', sql.NVarChar(UA_MAX), event.userAgent)
        .query(
          `INSERT INTO fc_login_events (surface, outcome, email, user_id, ip, host, user_agent)
           VALUES (@surface, @outcome, @email, @userId, @ip, @host, @ua)`,
        );
    } catch (error) {
      console.error('[login-events] insert failed:', error);
    }
  })();
}
```

- [ ] **Step 5: Run to verify it passes**

Run: `npx vitest run src/lib/login-events.test.ts`
Expected: PASS.

- [ ] **Step 6: Add the mock + outcome assertions to the route test**

In `src/app/api/auth/login/route.test.ts`:

Add to the `vi.hoisted` object: `recordLoginEvent: vi.fn(),`

Add after the other `vi.mock` calls:
```ts
vi.mock('@/lib/login-events', () => ({
  recordLoginEvent: mocks.recordLoginEvent,
  loginContext: () => ({ ip: '10.88.0.5', host: 'fleetops-m.goldbell.com.sg', userAgent: 'ua' }),
}));
```

Add a helper after `updatesOf`:
```ts
function lastOutcome() {
  const call = mocks.recordLoginEvent.mock.calls.at(-1)?.[0];
  return call ? { outcome: call.outcome, email: call.email, userId: call.userId, ip: call.ip } : null;
}
```

Append these assertions to the existing cases (one line each, right after the `expect(res.status)` line):
- `'429 when IP rate limit blocks (no DB call)'` → `expect(lastOutcome()).toEqual({ outcome: 'rate_limited', email: null, userId: null, ip: '10.88.0.5' });`
- `'429 when email rate limit blocks (after IP passes)'` → `expect(lastOutcome()?.outcome).toBe('rate_limited'); expect(lastOutcome()?.email).toBe('a@b.com');`
- `'401 when user not found …'` → `expect(lastOutcome()).toEqual({ outcome: 'unknown_user', email: 'a@b.com', userId: null, ip: '10.88.0.5' });`
- `'403 when account status is not active'` → `expect(lastOutcome()?.outcome).toBe('disabled');`
- `'401 when password mismatch'` → `expect(lastOutcome()).toEqual({ outcome: 'bad_password', email: 'a@b.com', userId: 1, ip: '10.88.0.5' });`
- `'locked account → 401 …'` → `expect(lastOutcome()?.outcome).toBe('locked');`
- `'200 happy path …'` → `expect(lastOutcome()).toEqual({ outcome: 'success', email: 'a@b.com', userId: 7, ip: '10.88.0.5' });`

Add three new cases:
```ts
  it('counter UPDATE failure still returns 401 (fail-open on the counter, closed on auth)', async () => {
    const pool = makePool([{ ...activeRow, failed_login_count: 1 }]);
    pool.request().query
      .mockResolvedValueOnce({ recordset: [{ ...activeRow, failed_login_count: 1 }] })
      .mockRejectedValueOnce(new Error('db down'));
    mocks.getPool.mockResolvedValue(pool);
    mocks.comparePassword.mockResolvedValueOnce(false);
    const err = vi.spyOn(console, 'error').mockImplementation(() => {});
    const res = await POST(postReq({ email: 'a@b.com', password: 'wrong' }));
    expect(res.status).toBe(401);
    expect(err).toHaveBeenCalledWith('[auth login] failed-attempt stamp failed:', expect.any(Error));
    err.mockRestore();
  });

  it('a stale locked_until with is_locked 0 proceeds as a normal login', async () => {
    const pool = makePool([{ ...activeRow, failed_login_count: 6, locked_until: '2026-09-01T00:00:00', is_locked: 0 }]);
    mocks.getPool.mockResolvedValue(pool);
    const res = await POST(postReq({ email: 'a@b.com', password: 'pw' }));
    expect(res.status).toBe(200);
    expect(updatesOf(pool)[0]).toContain('failed_login_count = 0, locked_until = NULL');
  });

  it('400 validation failures record no login event', async () => {
    await POST(postReq({ email: 'not-email', password: 'pw' }));
    expect(mocks.recordLoginEvent).not.toHaveBeenCalled();
  });
```

Note: the fixture rows in the 403 / 401 / 200 cases must include `failed_login_count: 0, locked_until: null, is_locked: 0` — switch them to spread `activeRow` (e.g. `{ ...activeRow, status: 'disabled' }`, `{ ...activeRow, id: 7, branch_id: 2, full_name: 'A B' }`).

- [ ] **Step 7: Run to verify the new assertions fail**

Run: `npx vitest run src/app/api/auth/login/route.test.ts`
Expected: FAIL — `recordLoginEvent` never called.

- [ ] **Step 8: Record every outcome in the route**

In `src/app/api/auth/login/route.ts`:

Add import:
```ts
import { loginContext, recordLoginEvent } from '@/lib/login-events';
```

As the first statement inside `try {`:
```ts
    const ctx = loginContext(request);
    const surface = 'web-password' as const;
```

Before each early `return`, add one call:

- IP rate limit (`if (!ipLimit.allowed)`):
  `recordLoginEvent({ surface, outcome: 'rate_limited', email: null, userId: null, ...ctx });`
- Email rate limit (`if (!emailLimit.allowed)`):
  `recordLoginEvent({ surface, outcome: 'rate_limited', email: normalizedEmail, userId: null, ...ctx });`
- Unknown user (`if (result.recordset.length === 0)`), after the dummy compare:
  `recordLoginEvent({ surface, outcome: 'unknown_user', email: normalizedEmail, userId: null, ...ctx });`
- Disabled (`if (user.status !== 'active')`):
  `recordLoginEvent({ surface, outcome: 'disabled', email: normalizedEmail, userId: user.id, ...ctx });`
- Locked (`if (user.is_locked)`), after the dummy compare:
  `recordLoginEvent({ surface, outcome: 'locked', email: normalizedEmail, userId: user.id, ...ctx });`
- Bad password (`if (!valid)`), after the counter UPDATE:
  `recordLoginEvent({ surface, outcome: 'bad_password', email: normalizedEmail, userId: user.id, ...ctx });`
- Success, right before `const token = await signToken({`:
  `recordLoginEvent({ surface, outcome: 'success', email: normalizedEmail, userId: user.id, ...ctx });`

The 400 branches (bad JSON, zod) record nothing — they carry no credential attempt.

- [ ] **Step 9: Run tests**

Run: `npx vitest run src/app/api/auth/login/route.test.ts src/lib/login-events.test.ts`
Expected: PASS.

- [ ] **Step 10: Typecheck + commit**

Run: `npx tsc --noEmit && npm run lint`

```bash
git add scripts/add-login-events.ts src/lib/login-events.ts src/lib/login-events.test.ts src/app/api/auth/login/route.ts src/app/api/auth/login/route.test.ts
git commit -m "feat(auth): fc_login_events audit row for every password-login outcome"
```

---

### Task 6: Admin unlock (API + Settings → Users detail)

**Files:**
- Create: `src/app/api/settings/users/[id]/unlock/route.ts`
- Create: `src/app/api/settings/users/[id]/unlock/route.test.ts`
- Modify: `src/app/api/settings/users/route.ts:19-20` (SELECT)
- Modify: `src/app/(dashboard)/settings/_lib/types.ts` (`UserRow`)
- Modify: `src/app/(dashboard)/settings/users/[id]/_components/useUserMutations.ts`
- Modify: `src/app/(dashboard)/settings/users/[id]/_components/AccountInfoCard.tsx`
- Modify: `src/app/(dashboard)/settings/users/[id]/page.tsx`

- [ ] **Step 1: Write the failing route test**

`src/app/api/settings/users/[id]/unlock/route.test.ts`:
```ts
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';

const m = vi.hoisted(() => ({
  requireRole: vi.fn(),
  query: vi.fn(),
  inputs: [] as Array<[string, unknown]>,
  logActionAudit: vi.fn(async () => undefined),
}));

class AuthError extends Error {
  status: number;
  constructor(message: string, status: number) { super(message); this.status = status; }
}

vi.mock('@/lib/auth', () => ({ requireRole: m.requireRole, AuthError }));
vi.mock('@/server/audit', () => ({ logActionAudit: m.logActionAudit }));
vi.mock('@/lib/db', () => {
  const req = {
    input(name: string, _t: unknown, value: unknown) { m.inputs.push([name, value]); return req; },
    query: m.query,
  };
  return { getPool: vi.fn(async () => ({ request: () => req })), sql: { Int: 'Int' } };
});

import { POST } from './route';

const actor = { userId: 99, email: 'admin@goldbell.com.sg', role: 'super_admin', branchId: null };
const call = (id: string) =>
  POST(new NextRequest(`http://localhost/api/settings/users/${id}/unlock`, { method: 'POST' }), { params: Promise.resolve({ id }) });

beforeEach(() => {
  m.inputs.length = 0;
  m.requireRole.mockResolvedValue(actor);
  m.query.mockReset().mockResolvedValue({ rowsAffected: [1] });
  m.logActionAudit.mockClear();
});

describe('POST /api/settings/users/[id]/unlock', () => {
  it('403 when not super_admin', async () => {
    m.requireRole.mockRejectedValueOnce(new AuthError('Insufficient permissions', 403));
    expect((await call('5')).status).toBe(403);
    expect(m.query).not.toHaveBeenCalled();
  });

  it('400 on a non-numeric id', async () => {
    expect((await call('abc')).status).toBe(400);
  });

  it('404 when no row matched', async () => {
    m.query.mockResolvedValueOnce({ rowsAffected: [0] });
    expect((await call('5')).status).toBe(404);
  });

  it('200 clears counter + lock and writes an audit entry', async () => {
    const res = await call('5');
    expect(res.status).toBe(200);
    expect(String(m.query.mock.calls[0][0])).toContain('failed_login_count = 0, locked_until = NULL');
    expect(m.inputs).toEqual([['id', 5]]);
    expect(m.logActionAudit).toHaveBeenCalledWith(actor, expect.objectContaining({ recordId: '5', fieldName: 'locked_until' }));
  });
});
```

- [ ] **Step 2: Run to verify it fails**

Run: `npx vitest run "src/app/api/settings/users/\[id\]/unlock"`
Expected: FAIL — module not found.

- [ ] **Step 3: Write the route**

`src/app/api/settings/users/[id]/unlock/route.ts`:
```ts
import { NextRequest, NextResponse } from 'next/server';
import { requireRole, AuthError } from '@/lib/auth';
import { getPool, sql } from '@/lib/db';
import { logActionAudit } from '@/server/audit';

/**
 * POST /api/settings/users/[id]/unlock
 *
 * Super-admin clears a brute-force lockout: failed_login_count → 0,
 * locked_until → NULL. Temporary locks expire on their own; the permanent
 * lock (15+ consecutive failures, src/lib/login-lockout.ts) needs this.
 */
export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const actor = await requireRole(request, ['super_admin']);

    const { id } = await params;
    const userId = parseInt(id, 10);
    if (Number.isNaN(userId)) {
      return NextResponse.json({ success: false, error: 'Invalid user ID' }, { status: 400 });
    }

    const pool = await getPool();
    const result = await pool
      .request()
      .input('id', sql.Int, userId)
      .query(
        `UPDATE users
         SET failed_login_count = 0, locked_until = NULL, updated_at = GETDATE()
         WHERE id = @id`,
      );

    if (result.rowsAffected[0] === 0) {
      return NextResponse.json({ success: false, error: 'User not found' }, { status: 404 });
    }

    logActionAudit(actor, {
      action: 'UPDATE', module: 'settings', recordTable: 'users', recordId: String(userId),
      fieldName: 'locked_until',
      summary: `Cleared sign-in lockout for user ${userId}`,
    }).catch((e) => console.error('[settings/users unlock] audit failed:', e));

    return NextResponse.json({ success: true });
  } catch (error) {
    if (error instanceof AuthError) {
      return NextResponse.json({ success: false, error: error.message }, { status: error.status });
    }
    console.error('[settings/users unlock] Error:', error);
    return NextResponse.json({ success: false, error: 'Failed to unlock user' }, { status: 500 });
  }
}
```

- [ ] **Step 4: Run to verify it passes**

Run: `npx vitest run "src/app/api/settings/users/\[id\]/unlock"`
Expected: PASS.

- [ ] **Step 4b: Admin password reset also clears the lock**

In `src/app/api/settings/users/[id]/reset-password/route.ts` change the UPDATE to:
```ts
        `UPDATE users
         SET password_hash = @hash, must_change_password = @mcp,
             failed_login_count = 0, locked_until = NULL, updated_at = GETDATE()
         WHERE id = @id`,
```
(a driver who was locked and then had their password reset must be able to sign in with the new password). Add `reset-password` to the commit pathspec in Step 10. If a `reset-password/route.test.ts` exists, add an assertion that the UPDATE text contains `failed_login_count = 0, locked_until = NULL`; otherwise cover it in `unlock/route.test.ts`'s sibling style with a minimal new test file `reset-password/route.test.ts` (mock `@/lib/auth` requireRole + hashPassword, `@/lib/db`, `@/server/audit`; one 200 case asserting the SQL text).

- [ ] **Step 5: Expose lock fields in the users list**

In `src/app/api/settings/users/route.ts` change the SELECT to:
```ts
      SELECT id, email, full_name, first_name, last_name, phone, role, roles, branch_id, status,
             must_change_password, last_login_at, created_at, failed_login_count, locked_until
      FROM users ORDER BY id
```

In `src/app/(dashboard)/settings/_lib/types.ts`, add to `UserRow` after `created_at: string;`:
```ts
  /** Consecutive bad passwords since the last successful login (brute-force lockout). */
  failed_login_count: number;
  /** ISO timestamp while a sign-in lock is active; year 9999 = permanent. */
  locked_until: string | null;
```

Find every literal `UserRow` fixture and add the two fields:
```bash
grep -rln "must_change_password:" "src/app/(dashboard)/settings" src/components 2>/dev/null
```
For each hit that builds a `UserRow` object (tests, stories, draft helpers), add `failed_login_count: 0, locked_until: null,`. Run `npx tsc --noEmit` to confirm none are missed.

- [ ] **Step 6: Add the `unlock` mutation**

In `src/app/(dashboard)/settings/users/[id]/_components/useUserMutations.ts`, before `return { update, resetPassword };` add:
```ts
  const unlock = useMutation({
    mutationFn: async () => {
      const res = await fetch(`/api/settings/users/${userId}/unlock`, { method: 'POST' });
      if (!res.ok) throw await errorOf(res);
      return res.json();
    },
    onSuccess: () => { void invalidate(); },
  });
```
and change the return to `return { update, resetPassword, unlock };`. Update the JSDoc line to: `/** PATCH profile, POST password reset, POST lockout clear for one user; all invalidate the users list. */`

- [ ] **Step 7: Show lock state + Unlock button in `AccountInfoCard`**

In `src/app/(dashboard)/settings/users/[id]/_components/AccountInfoCard.tsx`:

Add import: `import { lockState } from '@/lib/login-lockout';`

Extend the props:
```tsx
  onResetPassword: () => void;
  onUnlock: () => void;
  unlockPending: boolean;
}) {
  const lock = lockState(target.locked_until);
  return (
```

Insert a new row after the `Created` row and before the `Password` row:
```tsx
        {/* react-doctor-disable-next-line react-doctor/rendering-hydration-mismatch-time -- lock state compares a server ISO string with the client clock */}
        <div className={metaRow} suppressHydrationWarning>
          <span className="text-neutral-500">Sign-in lock</span>
          <span className="flex items-center gap-2">
            {lock === 'none' && <span className="font-medium text-charcoal">None</span>}
            {lock === 'temporary' && (
              <StatusBadge tone="warning" size="sm">
                Locked until {formatLastLogin(target.locked_until)}
              </StatusBadge>
            )}
            {lock === 'permanent' && (
              <StatusBadge tone="danger" size="sm">Locked — admin unlock required</StatusBadge>
            )}
            {lock !== 'none' && (
              <Button variant="command" size="sm" onClick={onUnlock} disabled={unlockPending}>
                {unlockPending ? 'Unlocking…' : 'Unlock'}
              </Button>
            )}
          </span>
        </div>
```

- [ ] **Step 8: Wire the page**

In `src/app/(dashboard)/settings/users/[id]/page.tsx`:

Change `const { update, resetPassword } = useUserMutations(userId, {` to `const { update, resetPassword, unlock } = useUserMutations(userId, {`.

Extend the `<AccountInfoCard … />` call:
```tsx
          <AccountInfoCard
            target={target}
            draft={effective}
            set={set}
            selfEdit={selfEdit}
            onResetPassword={openReset}
            onUnlock={() => unlock.mutate()}
            unlockPending={unlock.isPending}
          />
```

After the existing `{update.isError && (...)}` block add:
```tsx
      {unlock.isError && (
        <p className="text-xs text-[var(--color-danger)]">{unlock.error?.message}</p>
      )}
```

- [ ] **Step 9: Verify — types, lint, react-doctor, browser**

Run: `npx tsc --noEmit && npm run lint && npm test`
Expected: clean, all green.

Run react-doctor via the `react-doctor` skill; score must remain **100/100**.

Browser check on dev (`pm2 status` → fleetops-web-4010 online): log in as super_admin, open Settings → Users → any user. "Sign-in lock: None" shows. In SSMS/dev DB: `UPDATE users SET locked_until = '9999-12-31', failed_login_count = 15 WHERE id = <test user>` → reload → red "Locked — admin unlock required" + Unlock button → click → row returns to None and `fc_login_events` untouched. Revert nothing else.

- [ ] **Step 10: Commit**

```bash
git add "src/app/api/settings/users/[id]/unlock/route.ts" "src/app/api/settings/users/[id]/unlock/route.test.ts" src/app/api/settings/users/route.ts "src/app/(dashboard)/settings/_lib/types.ts" "src/app/(dashboard)/settings/users/[id]/_components/useUserMutations.ts" "src/app/(dashboard)/settings/users/[id]/_components/AccountInfoCard.tsx" "src/app/(dashboard)/settings/users/[id]/page.tsx"
git commit -m "feat(settings): show sign-in lock state and admin unlock on user detail"
```
(Also `git add` any fixture files touched in Step 5.)

---

### Task 7: Deployment runbook

**Files:**
- Create: `docs/deploy/entra-app-proxy.md`

- [ ] **Step 1: Write the runbook**

`docs/deploy/entra-app-proxy.md`:
```markdown
# Publishing `/m` through Microsoft Entra Application Proxy (passthrough)

Field staff (CCR / SRT) sign in with username + password — they hold no Entra
accounts — so Application Proxy runs in **passthrough** pre-authentication.
That means: no inbound firewall ports and no direct path to 10.88.x / CRMDB01V,
but also **no Entra login and no WAF in front of the app**. The app code is the
only guard. This runbook lists what must be true before the first publish.

## 1. App-side prerequisites (Phase A, this repo)

| Control | Where | Verify |
|---|---|---|
| Host allow-list — public hostname serves only `/m`, `/api/mobile/**`, auth endpoints, uploads, statics | `src/proxy.ts` + `src/lib/public-host.ts`, env `MOBILE_PUBLIC_HOSTS` | `curl -sI https://<public-host>/settings` → 404; `/m` → 200; `/api/mobile/auth/login` → 404 |
| Web / mobile JWT isolation, `alg` pinned, cross-type tokens rejected | `src/lib/jwt-secrets.ts`, `src/lib/auth.ts`, `src/lib/mobile-auth.ts` | server refuses to start when `MOBILE_JWT_SECRET` missing or equal to `JWT_SECRET` |
| Brute-force lockout (5→1 min, 8→5 min, 10→30 min, 15→admin unlock) | `src/lib/login-lockout.ts`, `POST /api/auth/login` | 5 wrong passwords → 6th correct one still 401 for 60 s |
| Login audit trail | `fc_login_events` | `SELECT TOP 20 * FROM fc_login_events ORDER BY occurred_at DESC` |
| Admin unlock | Settings → Users → user → "Sign-in lock" → Unlock | clears `failed_login_count`, `locked_until` |
| Rate-limit keys use the rightmost `X-Forwarded-For` hop | `src/lib/client-ip.ts` | see §4 |
| HSTS, CSP, frame/nosniff headers | `src/proxy.ts` `addSecurityHeaders` (already in place) | `curl -sI https://<public-host>/m \| grep -i strict` |

## 2. Database migrations (idempotent; run BEFORE deploying the build)

    npx tsx scripts/add-users-lockout.ts    # users.failed_login_count, users.locked_until
    npx tsx scripts/add-login-events.ts     # fc_login_events

Run on UAT (GBWH03V / GBCR_Platform) first, then PROD (CRMDB01V) **only with
explicit sign-off** (AGENTS.md). Both scripts read `.env.local` and issue DDL
through `getPool()` — on PROD, where WriteUser holds only DML grants (below),
run them with a DBA login in `.env.local` for that one invocation, or hand the
DBA the T-SQL bodies to execute directly.

**Retention (PDPA):** `fc_login_events` holds email, IP and user-agent and is
insert-only. Schedule a SQL Agent job (daily, off-peak) that loops
`DELETE TOP (5000) FROM fc_login_events WHERE occurred_at < DATEADD(day, -90, GETDATE())`
until it affects 0 rows; `IX_fc_login_events_occurred` supports it. 90 days is
the proposed window — confirm with IT.

**Detection query for IT (run ad hoc or wire to the SIEM):**

    SELECT ip, COUNT(*) AS attempts, MIN(occurred_at) AS first_seen, MAX(occurred_at) AS last_seen
    FROM fc_login_events
    WHERE occurred_at > DATEADD(minute, -15, GETDATE())
      AND outcome IN ('bad_password', 'unknown_user', 'rate_limited')
    GROUP BY ip HAVING COUNT(*) > 20
    ORDER BY attempts DESC;

`rate_limited` rows are written once per key per 15-minute window (first trip
only), so they mark *when* a limiter fired, not how many requests it absorbed.

Least privilege (DBA, T-SQL on CRMDB01V): `WriteUser` = `db_datareader` +
`db_datawriter` on `GBCR_Platform` only; `ReadUser` = `db_datareader` only; the
Prisma `DATABASE_URL` login follows the WriteUser rule. No `db_owner`, no
server roles, no `EXECUTE` on `xp_*`. PROD must **not** reuse ReadUser for both
`DB_USER` and `PLATFORM_USER` the way dev `.env.local` does.

## 3. Environment (`.env.local` on the app server)

    MOBILE_PUBLIC_HOSTS=fleetops-m.goldbell.com.sg,fleetops-mobile.internal
    MOBILE_JWT_SECRET=<>=32 random chars, different from JWT_SECRET>
    PUBLIC_APP_URL=https://<internal LAN url>            # unchanged
    AZURE_AD_REDIRECT_URI=<unchanged>

Setting `MOBILE_JWT_SECRET` where it was previously blank invalidates every
existing mobile token: drivers sign in once more; queued offline items that
receive a 401 are re-queued on the next login (existing `/m` behaviour).

## 4. Application Proxy configuration (Entra admin centre)

1. **Connector** — install the Private Network Connector on the FleetOps app
   server itself (outbound 443 only). Put it in its own connector group.
2. **Internal URL** — `http://fleetops-mobile.internal:4010` (add a hosts-file /
   internal DNS alias for 127.0.0.1) or `https://…` if the app has a cert.
   **This alias is the real key.** App Proxy does not send `X-Forwarded-Host`
   (it adds `X-Forwarded-For` only and passes client headers through), so the
   gate fires on `Host`. The alias must be DEDICATED — never used by LAN
   browsers — and listed in `MOBILE_PUBLIC_HOSTS` alongside the public name.
   Reusing the UAT/PROD LAN hostname would either never gate public traffic
   (Host translation on) or lock the LAN dashboard (translation off).
3. **External URL** — custom domain `https://fleetops-m.goldbell.com.sg`
   (upload the TLS cert; add the CNAME to `*.msappproxy.net`).
4. **Pre-authentication** — *Passthrough*.
5. **Translate URLs in headers** — *No* preferred (original `Host` reaches the
   app). If IT insists on *Yes*, step 2's alias covers it.
6. **Translate URLs in application body** — *No*.
7. **Backend application timeout** — *Long* (photo/video uploads up to
   `VIDEO_MAX_BYTES`).
8. Do **not** publish a second application for the dashboard.

## 5. Pilot verification (do all, record results)

    # allow-list
    curl -sI https://fleetops-m.goldbell.com.sg/            # 307 → /m
    curl -sI https://fleetops-m.goldbell.com.sg/m           # 200
    curl -sI https://fleetops-m.goldbell.com.sg/login       # 404
    curl -sI https://fleetops-m.goldbell.com.sg/settings    # 404
    curl -s  https://fleetops-m.goldbell.com.sg/api/settings/users   # {"success":false,"error":"Not found"}
    curl -sI https://fleetops-m.goldbell.com.sg/api/mobile/auth/login   # 404
    curl -sI https://fleetops-m.goldbell.com.sg/sw.js       # 200
    # spoofed forwarded host must NOT loosen the gate (any candidate match = public edge)
    curl -sI -H 'X-Forwarded-Host: 10.88.0.69' https://fleetops-m.goldbell.com.sg/settings          # 404
    curl -sI -H 'X-Forwarded-Host: not-listed.example' https://fleetops-m.goldbell.com.sg/settings  # 404
    curl -sI https://fleetops-m.goldbell.com.sg/api/settings/users/5.png                            # 404
    # LAN unaffected
    curl -sI https://fleetopsuat.goldbell.com.sg:4010/settings   # 307 → /login (cookie gate as before)

Client IP: after one login from a phone on mobile data, check
`SELECT TOP 1 ip, host FROM fc_login_events ORDER BY occurred_at DESC`. `ip`
must be the phone's public IP, **not** 127.0.0.1 / the connector. If it is the
connector, App Proxy is not forwarding `X-Forwarded-For` on this tenant —
stop the pilot; per-IP rate limiting would then throttle all drivers as one.
Also capture one raw header sample (`console.log` the `x-forwarded-for` value
in a temporary debug build, or tcpdump on the connector host) and record it
here: if BOTH App Proxy and a DMZ proxy append hops, the rightmost hop becomes
the App Proxy egress, not the driver, and `getClientIp` must be taught how
many trusted hops to skip before lockout/rate limits can be relied on.

Lockout: 5 wrong passwords on a test account → correct password still 401 →
wait 60 s → succeeds. Settings → Users shows the lock while active.

Cookie: `fleetops_token` must carry `Secure` on the public host
(`x-forwarded-proto: https` from App Proxy). If missing, set the internal URL
to https.

## 6. Known limitations (Phase B backlog)

- Microsoft SSO from the public hostname redirects to the internal URL
  (`AZURE_AD_REDIRECT_URI` is single-valued). CCR/SRT do not use SSO.
- No device binding / token versioning yet: a stolen 30-day mobile token stays
  valid until the user is deactivated or the secret rotates.
- Lockout is keyed on the account: anyone who knows a driver's email can lock
  it for up to 30 min, and permanently after 15 failures. The per-IP limiter
  (5 / 15 min, keyed on the forwarded client IP) is the only brake. Temporary
  locks clear themselves; only the permanent state needs the admin Unlock.
- Microsoft SSO sign-in does not consult `locked_until` (SSO is strong auth
  and is LAN-only in Phase A), so a locked dashboard user can still enter via
  Entra on the LAN. Intentional; revisit if SSO is ever published.
- Rate limiter is per-process in-memory unless `REDIS_URL` is set (single app
  server today, so this is fine).
- The mobile SSO OAuth-code flow (`/api/mobile/auth/sso/start`, `/callback`)
  and the photo/location endpoints have no rate limiting beyond auth;
  `POST /api/mobile/auth/sso` (native id_token exchange) already has an
  IP-based limiter.
- SSO `state` JWTs (web + mobile start/callback, four `getStateSecret` copies)
  are signed with raw `JWT_SECRET`, carry no purpose claim, and are handed to
  unauthenticated callers. `verifyToken` now requires a real session shape so
  they cannot act as a cookie, but bind them properly in Phase B: add
  `purpose: 'sso-state'`, verify it positively in both callbacks, derive the key
  (HKDF over the web secret, info `sso-state`) via `jwt-secrets.ts`, pin
  `algorithms`, and collapse the four copies into one helper.
- Fourteen routes outside Phase A still parse `X-Forwarded-For` inline, most
  taking the LEFTMOST (client-controlled) hop: five under
  `src/app/api/runner/[token]/*`, `src/app/api/mobile/assignments/[id]/check-in`,
  the public `src/app/api/quotations/portal/[token]/submit` rate limit, and
  seven under `src/app/api/inspections/**` (store the raw header). Migrate them
  to `getClientIp` in Phase B so audit rows and limiter keys are consistent.
```

- [ ] **Step 2: Commit**

```bash
git add docs/deploy/entra-app-proxy.md
git commit -m "docs(deploy): Entra Application Proxy passthrough runbook for /m"
```

---

### Task 8: Full verification gate

**Files:** none

- [ ] **Step 1: Lint, typecheck, unit tests**

Run: `npm run lint && npx tsc --noEmit && npm test`
Expected: all clean / green.

- [ ] **Step 2: Production build (inside the worktree only)**

This branch lives in the worktree `../fleetops-hardening-a`, which has its own `.next`, so the pm2 dev server (shared tree, 4010) keeps running and must NOT be stopped. Another session builds and runs `next start -p 4012` from the shared tree — never build there, never use 4012.

```bash
cd "/Users/eliyazar/Documents/MX Project/fleetops-hardening-a" && npm run build
```
Expected: build succeeds; no warnings about `src/instrumentation.ts`.

- [ ] **Step 3: Startup fail-fast smoke on a prod build**

```bash
set -a; source .env.local; set +a
NODE_ENV=production MOBILE_JWT_SECRET="$JWT_SECRET" npx next start -p 4013 -H 127.0.0.1
```
Expected: process exits with `[jwt] refusing to start: MOBILE_JWT_SECRET must differ from JWT_SECRET`. Then:
```bash
NODE_ENV=production MOBILE_JWT_SECRET="$(openssl rand -hex 32)" MOBILE_PUBLIC_HOSTS=fleetops-m.test npx next start -p 4013 -H 127.0.0.1 &
sleep 5
curl -sI -H 'X-Forwarded-Host: fleetops-m.test' http://127.0.0.1:4013/settings | head -1   # HTTP/1.1 404
curl -sI -H 'X-Forwarded-Host: fleetops-m.test' http://127.0.0.1:4013/m | head -1          # HTTP/1.1 200
curl -sI http://127.0.0.1:4013/settings | head -1                                           # HTTP/1.1 307
kill %1
```

- [ ] **Step 4: react-doctor**

Run the `react-doctor` skill. Expected: 100/100.

- [ ] **Step 5: Commit the plan with execution notes**

Append a short "Execution deviations" section to this file (what differed from the plan and why), then:
```bash
git add docs/superpowers/plans/2026-09-08-public-mobile-hardening-phase-a.md
git commit -m "docs: Phase A public-mobile hardening plan with execution notes"
```

- [ ] **Step 6: Hand-off**

Report: branch name, commit list (`git log --oneline main..HEAD`), the three deploy caveats from the header, and that PROD migrations + `MOBILE_JWT_SECRET` need the user's sign-off before merge/deploy. Do not merge or push unless asked.

---

## Self-review

**Spec coverage** (Phase A list agreed 2026-09-08): Host allow-list → Task 2. XFF rate-limit key → Task 1 (centralised; behaviour verified in runbook §5). Token-type / alg pin / `MOBILE_JWT_SECRET` enforcement → Task 3. HSTS → already present, noted in header. Lockout + backoff → Task 4. Login audit table → Task 5. Admin unlock (implied by "then admin unlock") → Task 6. Runbook incl. DBA least-privilege → Task 7. `/api/mobile/auth/from-web` stays reachable (earlier advice to block it was wrong — `/m` depends on it); the unused `/api/mobile/auth/login` is what gets denied.

**Type consistency:** `lockoutAfterFailure` returns `{ failedCount, lockSeconds, permanent }` in Task 4 module, test and route. `lockState` returns `'none' | 'temporary' | 'permanent'` in module, test and `AccountInfoCard`. `recordLoginEvent(event: LoginEvent)` / `loginContext(request)` names match across module, test and route. `useUserMutations` returns `{ update, resetPassword, unlock }`, consumed in `page.tsx`. `requestHost` exported from `public-host.ts` and used in `proxy.ts` + `login-events.ts`.

**Placeholders:** none — every code step carries the code; every run step carries the command and expected result.

---

## Execution notes (2026-09-08)

Executed with one implementer subagent per task plus a spec review and a code-quality review after each. Branch `feat/public-mobile-hardening-a`, developed in a separate git worktree (`../fleetops-hardening-a`) because another session was committing in the main checkout at the same time.

**Findings that changed the work mid-flight (each caught by review, each fixed on the branch):**

1. **Host gate was fail-open.** `requestHost` let a present `X-Forwarded-Host` *replace* `Host`, and Entra Application Proxy passes client headers through. `Host: <public> + X-Forwarded-Host: anything-unlisted` made the request look like LAN traffic and served the whole dashboard. Replaced with `matchedPublicHost`, a union over every host candidate, so spoofing can only tighten the gate. The redirect now uses the matched configured host.
2. **Extension allow-list reached into `/api/**`.** `/api/settings/users/5.png` was allowed as a "static asset" and reached the real route handler. Now excluded.
3. **`verifyToken` accepted any `JWT_SECRET`-signed token without `type: 'mobile'`.** `/api/auth/sso` hands an unauthenticated caller a 10-minute state JWT signed with that secret; pasted into the cookie it was a session, and `/api/fleet/vehicle-lookup` (public-host allowed) only checks truthiness. `verifyToken` now requires a real session shape (numeric `userId`, string `email`, string `role`).
4. **Audit write amplification.** Every rate-limited request wrote a row on the shared write pool. `checkRateLimit` now returns `justTripped`; `rate_limited` is recorded once per key per window. The insert-failure log is throttled (an unthrottled `console.error` on a piped stdout can block the event loop — same hazard documented in `rate-limit.ts`).
5. **Audit `host` was attacker-chosen and unclamped.** Now the matched public host, else the raw `Host`, capped at 255.
6. **`manifest.webmanifest` 307'd to `/login`** (missing from `isPublicPath`'s extension list), so the PWA manifest was a dead end on the public host where `/login` is 404. Fixed.
7. **Admin password reset did not clear a lockout** — added, so a reset actually restores access.

**Deviations from the plan as written:** Task 5's `loginContext` uses `matchedPublicHost` rather than `requestHost` (which was removed as dead code). Task 4's route test needed typed pool mocks. Task 7's runbook gained retention, DBA-credential, detection-query and spoofed-host checks that the plan did not originally list.

**Verification at the gate:**

| Check | Result |
|---|---|
| `npm run lint` | clean |
| `npx tsc --noEmit` | clean |
| `npx vitest run` | 2633 passed, 4 pre-existing failures in `src/lib/runtimeRoots.test.ts` (Windows-path assertions, fail on `main` too) |
| react-doctor | 100 / 100 |
| Allow-list end-to-end (dev server, `MOBILE_PUBLIC_HOSTS=fleetops-m.test`) | every row of the runbook §5 table confirmed, including both spoofed-host cases |

**`npm run build` could not be completed in the worktree.** Turbopack fails prerendering `/design-preview/mobile/android` (and, with that page removed, `/_global-error` and others) with `TypeError: Cannot read properties of null (reading 'useContext')`. A pristine `main` worktree, same `node_modules`, fails identically, and another session's builds in the main checkout succeed — so this is a worktree-environment problem, not a branch regression. A `--webpack` build additionally fails on `src/app/api/mobile/fleet-plates/route.ts` exporting `FLEET_PLATES_CAP` (an invalid route export, pre-existing on `main`). **Run `npm run build` in the main checkout before merging.**
