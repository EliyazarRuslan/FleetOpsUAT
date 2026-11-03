# M1 — Foundation: schema, vendor auth, admin users

Read first: spec §5, §9, §15; `src/lib/jwt-secrets.ts`; `src/lib/mobile-auth.ts`; `src/app/api/mobile/auth/login/route.ts`; `src/proxy.ts`; `src/server/claims/earlyJobStore.ts` (schema-guard pattern); `scripts/create-vendors-table.ts`.

---

### Task 1.1: Schema DDL + guard

**Files:**
- Create: `src/server/vendorPortal/schema.ts`
- Create: `scripts/add-vendor-portal.ts`
- Test: `src/server/vendorPortal/schema.test.ts`

- [ ] **Step 1: Write the failing test** — `schema.test.ts`

```ts
import { describe, it, expect, vi, beforeEach } from 'vitest';
vi.mock('@/lib/db', () => ({ sql: {} }));
import { VENDOR_PORTAL_DDL, hasVendorPortalSchema, resetVendorPortalSchemaCache } from './schema';

const exec = (ready: number) => {
  const query = vi.fn().mockResolvedValue({ recordset: [{ ready }] });
  return { exec: { request: () => ({ query }) }, query };
};

describe('VENDOR_PORTAL_DDL', () => {
  it('is idempotent: every statement is guarded', () => {
    for (const stmt of VENDOR_PORTAL_DDL) expect(stmt).toMatch(/IF (NOT )?EXISTS|COL_LENGTH|IS NULL/);
  });
  it('creates the vendor user table with lockout + credential version', () => {
    const all = VENDOR_PORTAL_DDL.join('\n');
    for (const col of ['fc_vendor_users', 'credential_version', 'failed_logins', 'locked_until', 'must_change_password'])
      expect(all).toContain(col);
  });
  it('adds vendor links, revision + idempotency columns', () => {
    const all = VENDOR_PORTAL_DDL.join('\n');
    for (const col of ['vendor_id', 'revision', 'quotation_revisions', 'idempotency_key', 'markup_factor', 'released_by'])
      expect(all).toContain(col);
  });
});

describe('hasVendorPortalSchema', () => {
  beforeEach(() => resetVendorPortalSchemaCache());
  it('caches only true', async () => {
    const off = exec(0);
    expect(await hasVendorPortalSchema(off.exec as never)).toBe(false);
    expect(await hasVendorPortalSchema(off.exec as never)).toBe(false);
    expect(off.query).toHaveBeenCalledTimes(2);
    const on = exec(1);
    expect(await hasVendorPortalSchema(on.exec as never)).toBe(true);
    expect(await hasVendorPortalSchema(on.exec as never)).toBe(true);
    expect(on.query).toHaveBeenCalledTimes(1);
  });
});
```

- [ ] **Step 2: Run** `npx vitest run src/server/vendorPortal/schema.test.ts` — Expected: FAIL (module not found).

- [ ] **Step 3: Implement** `schema.ts`

```ts
// Vendor portal storage (spec 2026-10-19 §5). The app never runs this DDL;
// scripts/add-vendor-portal.ts does. Every vendor-portal path no-ops until
// hasVendorPortalSchema() is true (cached true-only, like the Early Job guard).
import type { sql } from '@/lib/db';

type Executor = { request: () => sql.Request };

export const VENDOR_PORTAL_DDL: readonly string[] = [
  `IF NOT EXISTS (SELECT 1 FROM sys.tables WHERE name = 'fc_vendor_users')
   CREATE TABLE fc_vendor_users (
     id NVARCHAR(100) NOT NULL PRIMARY KEY,
     vendor_id NVARCHAR(100) NOT NULL,
     username NVARCHAR(150) NOT NULL,
     display_name NVARCHAR(200) NOT NULL,
     email NVARCHAR(255) NULL,
     password_hash NVARCHAR(200) NOT NULL,
     credential_version INT NOT NULL CONSTRAINT DF_fc_vendor_users_cv DEFAULT 1,
     must_change_password BIT NOT NULL CONSTRAINT DF_fc_vendor_users_mcp DEFAULT 1,
     failed_logins INT NOT NULL CONSTRAINT DF_fc_vendor_users_fl DEFAULT 0,
     locked_until DATETIME2 NULL,
     active BIT NOT NULL CONSTRAINT DF_fc_vendor_users_active DEFAULT 1,
     last_login_at DATETIME2 NULL,
     created_by INT NULL,
     created_at DATETIME2 NOT NULL CONSTRAINT DF_fc_vendor_users_created DEFAULT GETDATE(),
     updated_at DATETIME2 NOT NULL CONSTRAINT DF_fc_vendor_users_updated DEFAULT GETDATE(),
     CONSTRAINT FK_fc_vendor_users_vendor FOREIGN KEY (vendor_id) REFERENCES fc_vendors(id)
   )`,
  `IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'UX_fc_vendor_users_username')
   CREATE UNIQUE INDEX UX_fc_vendor_users_username ON fc_vendor_users (username)`,
  `IF COL_LENGTH('workshop_jobs', 'vendor_id') IS NULL
   ALTER TABLE workshop_jobs ADD vendor_id NVARCHAR(100) NULL`,
  `IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_workshop_jobs_vendor')
   CREATE INDEX IX_workshop_jobs_vendor ON workshop_jobs (vendor_id, status)`,
  `IF COL_LENGTH('quotations', 'vendor_id') IS NULL ALTER TABLE quotations ADD vendor_id NVARCHAR(100) NULL`,
  `IF COL_LENGTH('quotations', 'kind') IS NULL ALTER TABLE quotations ADD kind VARCHAR(16) NOT NULL CONSTRAINT DF_quotations_kind DEFAULT 'ORIGINAL'`,
  `IF COL_LENGTH('quotations', 'revision') IS NULL ALTER TABLE quotations ADD revision INT NOT NULL CONSTRAINT DF_quotations_revision DEFAULT 1`,
  `IF COL_LENGTH('quotations', 'released_by') IS NULL ALTER TABLE quotations ADD released_by INT NULL`,
  `IF COL_LENGTH('quotations', 'released_at') IS NULL ALTER TABLE quotations ADD released_at DATETIME2 NULL`,
  `IF COL_LENGTH('quotations', 'submitted_at') IS NULL ALTER TABLE quotations ADD submitted_at DATETIME2 NULL`,
  `IF COL_LENGTH('quotations', 'withdrawn_at') IS NULL ALTER TABLE quotations ADD withdrawn_at DATETIME2 NULL`,
  `IF COL_LENGTH('quotations', 'authorised_at') IS NULL ALTER TABLE quotations ADD authorised_at DATETIME2 NULL`,
  `IF COL_LENGTH('quotations', 'estimated_ready_at') IS NULL ALTER TABLE quotations ADD estimated_ready_at DATETIME2 NULL`,
  `IF COL_LENGTH('quotations', 'draft_json') IS NULL ALTER TABLE quotations ADD draft_json NVARCHAR(MAX) NULL`,
  `IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_quotations_vendor')
   CREATE INDEX IX_quotations_vendor ON quotations (vendor_id, status)`,
  `IF COL_LENGTH('quotation_items', 'markup_factor') IS NULL ALTER TABLE quotation_items ADD markup_factor DECIMAL(4,2) NULL`,
  `IF COL_LENGTH('quotation_items', 'customer_unit_price') IS NULL ALTER TABLE quotation_items ADD customer_unit_price DECIMAL(12,2) NULL`,
  `IF COL_LENGTH('quotation_items', 'customer_total') IS NULL ALTER TABLE quotation_items ADD customer_total DECIMAL(12,2) NULL`,
  `IF NOT EXISTS (SELECT 1 FROM sys.tables WHERE name = 'quotation_revisions')
   CREATE TABLE quotation_revisions (
     id INT IDENTITY(1,1) NOT NULL PRIMARY KEY,
     quotation_id INT NOT NULL,
     revision INT NOT NULL,
     action VARCHAR(16) NOT NULL,
     snapshot_json NVARCHAR(MAX) NOT NULL,
     vendor_user_id NVARCHAR(100) NULL,
     staff_user_id INT NULL,
     idempotency_key VARCHAR(64) NULL,
     created_at DATETIME2 NOT NULL CONSTRAINT DF_quotation_revisions_created DEFAULT GETDATE()
   )`,
  `IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'UX_quotation_revisions_idem')
   CREATE UNIQUE INDEX UX_quotation_revisions_idem ON quotation_revisions (quotation_id, idempotency_key)
   WHERE idempotency_key IS NOT NULL`,
  `IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_quotation_revisions_q')
   CREATE INDEX IX_quotation_revisions_q ON quotation_revisions (quotation_id, revision)`,
];

let schemaReady = false;
let warned = false;

export function resetVendorPortalSchemaCache(): void {
  schemaReady = false;
  warned = false;
}

export async function hasVendorPortalSchema(executor: Executor): Promise<boolean> {
  if (schemaReady) return true;
  const r = await executor.request().query<{ ready: number }>(`
    SELECT CASE
      WHEN OBJECT_ID('fc_vendor_users') IS NOT NULL
       AND OBJECT_ID('quotation_revisions') IS NOT NULL
       AND COL_LENGTH('workshop_jobs', 'vendor_id') IS NOT NULL
       AND COL_LENGTH('quotation_items', 'markup_factor') IS NOT NULL
      THEN 1 ELSE 0 END AS ready`);
  schemaReady = Number(r.recordset[0]?.ready ?? 0) === 1;
  if (!schemaReady && !warned) {
    warned = true;
    console.error('[vendor-portal] schema missing — run npx tsx scripts/add-vendor-portal.ts');
  }
  return schemaReady;
}
```

- [ ] **Step 4: Implement** `scripts/add-vendor-portal.ts` — mirror `scripts/add-early-start-decisions.ts`: load `.env.local`, `getPool()`, run each `VENDOR_PORTAL_DDL` statement in order in its own `request().query`, log `✓ <first 60 chars>`, exit 1 on error. Also print a final block: `-- PROD (SSMS): run the same statements in order` followed by every statement separated by `GO` so the user can paste into SSMS.

- [ ] **Step 5: Run** `npx vitest run src/server/vendorPortal/schema.test.ts` — Expected: PASS.

- [ ] **Step 6: Commit**
```bash
git add src/server/vendorPortal/schema.ts src/server/vendorPortal/schema.test.ts scripts/add-vendor-portal.ts
git commit -m "feat(vendor-portal): schema DDL and readiness guard"
```

---

### Task 1.2: Password policy (pure)

**Files:** Create `src/lib/vendorPortal/password.ts`, Test `src/lib/vendorPortal/password.test.ts`

- [ ] **Step 1: Test**

```ts
import { describe, it, expect } from 'vitest';
import { passwordProblems, MIN_PASSWORD_LENGTH } from './password';

describe('passwordProblems', () => {
  it('accepts a long passphrase', () => {
    expect(passwordProblems('Tyre-Shop-Ubi-2026!', 'ahmad@abc.sg')).toEqual([]);
  });
  it('rejects short, username-based and common passwords', () => {
    expect(passwordProblems('short1!', 'a@b.sg')).toContain(`At least ${MIN_PASSWORD_LENGTH} characters`);
    expect(passwordProblems('ahmad@abc.sg-123', 'ahmad@abc.sg')).toContain('Must not contain your username');
    expect(passwordProblems('password1234', 'x@y.sg')).toContain('Too common — choose another');
  });
});
```

- [ ] **Step 2: Run** → FAIL. **Step 3: Implement**

```ts
// Vendor password policy (spec §15). Pure; used by admin create/reset and change-password.
export const MIN_PASSWORD_LENGTH = 12;

const COMMON = new Set([
  'password1234', '123456789012', 'qwertyuiop12', 'goldbell1234', 'welcome12345',
  'password@123', 'admin1234567', 'p@ssw0rd1234', 'iloveyou1234', 'abcdefgh1234',
]);

export function passwordProblems(password: string, username: string): string[] {
  const problems: string[] = [];
  const pw = password.trim();
  if (pw.length < MIN_PASSWORD_LENGTH) problems.push(`At least ${MIN_PASSWORD_LENGTH} characters`);
  const user = username.trim().toLowerCase();
  const local = user.split('@')[0] ?? '';
  const lower = pw.toLowerCase();
  if (user && (lower.includes(user) || (local.length >= 4 && lower.includes(local)))) {
    problems.push('Must not contain your username');
  }
  if (COMMON.has(lower)) problems.push('Too common — choose another');
  return problems;
}
```

- [ ] **Step 4: Run** → PASS. **Step 5: Commit** `feat(vendor-portal): password policy`.

---

### Task 1.3: Vendor JWT + session (`requireVendor`)

**Files:**
- Modify: `src/lib/jwt-secrets.ts` (add `getVendorJwtSecret`, include vendor in `jwtSecretProblems` **only when** `VENDOR_PORTAL_ENABLED=1`)
- Create: `src/server/vendorPortal/session.ts`
- Test: `src/server/vendorPortal/session.test.ts`, extend `src/lib/jwt-secrets.test.ts`

- [ ] **Step 1: Tests**

`jwt-secrets.test.ts` additions:
```ts
it('vendor secret is required and isolated only when the portal is enabled', () => {
  const base = { JWT_SECRET: 'w'.repeat(32), MOBILE_JWT_SECRET: 'm'.repeat(32) };
  expect(jwtSecretProblems(base)).toEqual([]);
  expect(jwtSecretProblems({ ...base, VENDOR_PORTAL_ENABLED: '1' }))
    .toContain('VENDOR_JWT_SECRET missing or shorter than 32 characters');
  expect(jwtSecretProblems({ ...base, VENDOR_PORTAL_ENABLED: '1', VENDOR_JWT_SECRET: 'w'.repeat(32) }))
    .toContain('VENDOR_JWT_SECRET must differ from JWT_SECRET and MOBILE_JWT_SECRET');
});
```

`session.test.ts`:
```ts
import { describe, it, expect, vi, beforeEach } from 'vitest';
const m = vi.hoisted(() => ({ findUser: vi.fn() }));
vi.mock('./users', () => ({ findVendorUserForSession: m.findUser }));
vi.mock('./schema', () => ({ hasVendorPortalSchema: vi.fn().mockResolvedValue(true) }));
vi.mock('@/lib/db', () => ({ getReadPool: vi.fn().mockResolvedValue({}), sql: {} }));
import { signVendorToken, verifyVendorRequest, VENDOR_COOKIE } from './session';

process.env.VENDOR_JWT_SECRET = 'v'.repeat(40);
process.env.VENDOR_PORTAL_ENABLED = '1';
const USER = { id: 'vu1', vendorId: 'V1', username: 'a@b.sg', displayName: 'A', credentialVersion: 3, active: true, mustChangePassword: false };
const req = (cookie?: string, origin = 'https://fleet.example') => ({
  cookies: { get: (n: string) => (n === VENDOR_COOKIE && cookie ? { value: cookie } : undefined) },
  headers: new Headers({ origin, host: 'fleet.example' }),
  method: 'GET',
});

describe('vendor session', () => {
  beforeEach(() => m.findUser.mockReset());
  it('round-trips a valid token against the live user row', async () => {
    m.findUser.mockResolvedValue(USER);
    const token = await signVendorToken(USER);
    expect((await verifyVendorRequest(req(token) as never))?.vendorId).toBe('V1');
  });
  it('rejects after credential_version bump or deactivation', async () => {
    const token = await signVendorToken(USER);
    m.findUser.mockResolvedValue({ ...USER, credentialVersion: 4 });
    expect(await verifyVendorRequest(req(token) as never)).toBeNull();
    m.findUser.mockResolvedValue({ ...USER, active: false });
    expect(await verifyVendorRequest(req(token) as never)).toBeNull();
  });
  it('rejects a web or mobile token pasted into the vendor cookie', async () => {
    const { SignJWT } = await import('jose');
    const forged = await new SignJWT({ type: 'mobile', sub: 'vu1' }).setProtectedHeader({ alg: 'HS256' })
      .setExpirationTime('1h').sign(new TextEncoder().encode(process.env.VENDOR_JWT_SECRET));
    m.findUser.mockResolvedValue(USER);
    expect(await verifyVendorRequest(req(forged) as never)).toBeNull();
  });
});
```

- [ ] **Step 2: Run** → FAIL.

- [ ] **Step 3: Implement** `jwt-secrets.ts` additions

```ts
export function getVendorJwtSecret(env: Env = process.env): Uint8Array {
  const raw = env.VENDOR_JWT_SECRET ?? '';
  if (raw.length < MIN_SECRET_LENGTH) {
    throw new Error(`VENDOR_JWT_SECRET must be set and at least ${MIN_SECRET_LENGTH} characters`);
  }
  return new TextEncoder().encode(raw);
}
```
In `jwtSecretProblems`, after the mobile checks:
```ts
  if (env.VENDOR_PORTAL_ENABLED === '1') {
    const vendor = env.VENDOR_JWT_SECRET ?? '';
    if (vendor.length < MIN_SECRET_LENGTH) problems.push(`VENDOR_JWT_SECRET missing or shorter than ${MIN_SECRET_LENGTH} characters`);
    else if (vendor === web || vendor === mobile) problems.push('VENDOR_JWT_SECRET must differ from JWT_SECRET and MOBILE_JWT_SECRET');
  }
```

`session.ts`:
```ts
// Vendor portal session (spec §9, §15): HS256 JWT type 'vendor' in an httpOnly,
// Secure, SameSite=Strict cookie. Every request re-reads the user row so a
// password reset (credential_version bump) or deactivation revokes instantly.
import { SignJWT, jwtVerify } from 'jose';
import type { NextRequest, NextResponse } from 'next/server';
import { getReadPool } from '@/lib/db';
import { getVendorJwtSecret } from '@/lib/jwt-secrets';
import { hasVendorPortalSchema } from './schema';
import { findVendorUserForSession, type VendorSessionUser } from './users';

export const VENDOR_COOKIE = 'fleetops_vendor';
const ABSOLUTE_TTL_S = 7 * 24 * 3600;

export interface VendorPrincipal {
  vendorUserId: string;
  vendorId: string;
  username: string;
  displayName: string;
  mustChangePassword: boolean;
}

export const vendorPortalEnabled = (): boolean => process.env.VENDOR_PORTAL_ENABLED === '1';

export async function signVendorToken(u: Pick<VendorSessionUser, 'id' | 'vendorId' | 'credentialVersion'>): Promise<string> {
  return new SignJWT({ type: 'vendor', vid: u.vendorId, cv: u.credentialVersion })
    .setProtectedHeader({ alg: 'HS256' })
    .setSubject(u.id)
    .setIssuedAt()
    .setExpirationTime(`${ABSOLUTE_TTL_S}s`)
    .sign(getVendorJwtSecret());
}

type Claims = { type?: unknown; vid?: unknown; cv?: unknown; sub?: string };

async function readClaims(token: string): Promise<Claims | null> {
  try {
    const { payload } = await jwtVerify(token, getVendorJwtSecret(), { algorithms: ['HS256'] });
    return payload as Claims;
  } catch {
    return null;
  }
}

/** The live vendor principal for this request, or null (no/invalid/revoked session). */
export async function verifyVendorRequest(
  req: Pick<NextRequest, 'cookies'>,
): Promise<VendorPrincipal | null> {
  if (!vendorPortalEnabled()) return null;
  const token = req.cookies.get(VENDOR_COOKIE)?.value;
  if (!token) return null;
  const claims = await readClaims(token);
  if (!claims || claims.type !== 'vendor' || typeof claims.sub !== 'string') return null;
  const pool = await getReadPool();
  if (!(await hasVendorPortalSchema(pool))) return null;
  const user = await findVendorUserForSession(pool, claims.sub);
  if (!user || !user.active || user.credentialVersion !== claims.cv || user.vendorId !== claims.vid) return null;
  return {
    vendorUserId: user.id, vendorId: user.vendorId, username: user.username,
    displayName: user.displayName, mustChangePassword: user.mustChangePassword,
  };
}

export function setVendorCookie(res: NextResponse, token: string): void {
  res.cookies.set(VENDOR_COOKIE, token, {
    httpOnly: true, secure: process.env.NODE_ENV === 'production', sameSite: 'strict', path: '/', maxAge: ABSOLUTE_TTL_S,
  });
}

export function clearVendorCookie(res: NextResponse): void {
  res.cookies.set(VENDOR_COOKIE, '', { httpOnly: true, sameSite: 'strict', path: '/', maxAge: 0 });
}
```

- [ ] **Step 4: Run** → PASS (session test needs Task 1.4's `users.ts` type export; create a stub `findVendorUserForSession` signature first if running out of order). **Step 5: Commit** `feat(vendor-portal): vendor JWT session with live revocation`.

---

### Task 1.4: Vendor users store + lockout

**Files:** Create `src/server/vendorPortal/users.ts`, Test `users.test.ts`

Exports (all SQL parameterised; writes on `getPool()`):

```ts
export interface VendorSessionUser {
  id: string; vendorId: string; username: string; displayName: string;
  credentialVersion: number; active: boolean; mustChangePassword: boolean;
}
export const LOCK_AFTER_FAILS = 5;
export const LOCK_MINUTES = 15;
export function normaliseUsername(raw: string): string; // trim + lowercase
export async function findVendorUserForSession(executor, id: string): Promise<VendorSessionUser | null>;
export async function findVendorUserForLogin(executor, username: string): Promise<(VendorSessionUser & { passwordHash: string; lockedUntil: Date | null }) | null>;
export async function recordLoginFailure(executor, id: string): Promise<void>;
// UPDATE … SET failed_logins = failed_logins + 1,
//   locked_until = CASE WHEN failed_logins + 1 >= @limit THEN DATEADD(MINUTE, @mins, GETDATE()) ELSE locked_until END
export async function recordLoginSuccess(executor, id: string): Promise<void>; // failed_logins = 0, locked_until = NULL, last_login_at = GETDATE()
export async function createVendorUser(input: { vendorId: string; username: string; displayName: string; email: string | null; tempPassword: string; createdBy: number }): Promise<{ id: string }>;
export async function resetVendorPassword(id: string, tempPassword: string): Promise<void>; // new hash, must_change_password = 1, credential_version += 1, failed_logins = 0, locked_until = NULL
export async function changeOwnPassword(id: string, newPassword: string): Promise<void>; // must_change_password = 0, credential_version += 1
export async function setVendorUserActive(id: string, active: boolean): Promise<void>; // credential_version += 1 on deactivate
export async function listVendorUsers(vendorId: string): Promise<Array<Omit<VendorSessionUser, 'credentialVersion'> & { email: string | null; lastLoginAt: string | null; lockedUntil: string | null }>>;
export const DUMMY_HASH: string; // bcrypt hash of a random string, compared when the username is unknown
```

- [ ] **Step 1: Tests** (mock `@/lib/db` with a recording executor, same style as `src/server/claims/earlyJobStore.test.ts`):
  - `normaliseUsername('  Ahmad@ABC.sg ')` → `'ahmad@abc.sg'`.
  - `recordLoginFailure` SQL contains `failed_logins + 1` and binds `@limit` = 5, `@mins` = 15.
  - `resetVendorPassword` SQL bumps `credential_version` and sets `must_change_password = 1`; the bound hash is a bcrypt hash (`/^\$2[aby]\$/`) not the plain text.
  - `createVendorUser` rejects (throws `VendorUserError` 400) when `passwordProblems` is non-empty, and 409 when the username exists (`SELECT 1 … WHERE username = @u`).
- [ ] **Step 2–4:** implement with `bcrypt.hash(pw, 12)`; ids via `randomUUID()`; `VendorUserError(message, status)` class. Run → PASS.
- [ ] **Step 5: Commit** `feat(vendor-portal): vendor user store with lockout`.

---

### Task 1.5: Auth routes — login, logout, me, change-password

**Files:**
- Create: `src/app/api/vendor/auth/login/route.ts`, `logout/route.ts`, `me/route.ts`, `password/route.ts`
- Create: `src/server/vendorPortal/guard.ts` (`requireVendor`, `assertSameOrigin`)
- Tests: one `route.test.ts` per route + `guard.test.ts`

`guard.ts`:
```ts
import { NextResponse, type NextRequest } from 'next/server';
import { verifyVendorRequest, vendorPortalEnabled, type VendorPrincipal } from './session';

const MUTATING = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

/** CSRF defence for cookie auth (spec §15): Origin must match Host on mutations. */
export function assertSameOrigin(req: Pick<NextRequest, 'method' | 'headers'>): NextResponse | null {
  if (!MUTATING.has(req.method)) return null;
  const origin = req.headers.get('origin');
  const host = req.headers.get('x-forwarded-host') ?? req.headers.get('host');
  if (!origin || !host) return NextResponse.json({ success: false, error: 'Forbidden' }, { status: 403 });
  try {
    if (new URL(origin).host !== host) return NextResponse.json({ success: false, error: 'Forbidden' }, { status: 403 });
  } catch {
    return NextResponse.json({ success: false, error: 'Forbidden' }, { status: 403 });
  }
  return null;
}

export type VendorGuard = { principal: VendorPrincipal } | { response: NextResponse };

/** Portal enabled + same-origin mutation + live session; `allowPasswordChange` lets a must-change user reach only /password + /me. */
export async function requireVendor(req: NextRequest, opts: { allowPasswordChange?: boolean } = {}): Promise<VendorGuard> {
  if (!vendorPortalEnabled()) return { response: NextResponse.json({ success: false, error: 'Vendor portal is not enabled' }, { status: 503 }) };
  const csrf = assertSameOrigin(req);
  if (csrf) return { response: csrf };
  const principal = await verifyVendorRequest(req);
  if (!principal) return { response: NextResponse.json({ success: false, error: 'Not signed in' }, { status: 401 }) };
  if (principal.mustChangePassword && !opts.allowPasswordChange) {
    return { response: NextResponse.json({ success: false, error: 'Password change required' }, { status: 403 }) };
  }
  return { principal };
}
```

Login route behaviour (test each):
1. zod `{ username: string 3..150, password: string 1..200 }`; JSON content-type only.
2. `assertSameOrigin` → 403 on foreign origin.
3. `checkRateLimit('vendor-login:ip:'+getClientIp(req))` and `'vendor-login:user:'+username` → 429 with `Retry-After`.
4. Lookup; if missing → `bcrypt.compare(password, DUMMY_HASH)` then 401 `Invalid username or password` (same message/timing for every failure).
5. If `lockedUntil > now` → 423 `Account locked — try again after HH:mm` (SGT) (no compare).
6. Wrong password → `recordLoginFailure`, audit `VENDOR_LOGIN_FAIL`, 401 generic.
7. OK → `recordLoginSuccess`, sign token, `setVendorCookie`, audit `VENDOR_LOGIN`, return `{ success: true, data: { displayName, mustChangePassword } }`.

`password` route: `requireVendor(req, { allowPasswordChange: true })`; body `{ current, next }`; verify current; `passwordProblems(next, username)` → 400 with list; `changeOwnPassword` (bumps credential_version) then re-issue cookie with the new version; audit.

`logout`: clear cookie, 200 (idempotent). `me`: principal + vendor name.

- [ ] Steps: write the tests (mock `users`, `session`, `rate-limit`, `audit`), run FAIL, implement, run PASS, commit `feat(vendor-portal): login, logout, me and change-password`.

---

### Task 1.6: Proxy + security headers for `/v`

**Files:** Modify `src/proxy.ts`; Test `src/proxy.test.ts` (extend; create if absent following existing tests in the repo for proxy if any).

- [ ] Add to `isPublicPath` (with a comment that each route enforces vendor auth itself):
```ts
  // Vendor portal (spec 2026-10-19): pages guard client-side via /api/vendor/auth/me;
  // /api/vendor/* enforces requireVendor() (vendor cookie, never fleetops_token).
  if (pathname === '/v' || pathname.startsWith('/v/')) return true;
  if (pathname.startsWith('/api/vendor/')) return true;
  // Legacy login-less quotation link (bug fix: previously bounced to /login).
  if (pathname.startsWith('/q/')) return true;
  if (/^\/api\/quotations\/portal\/[^/]+(\/submit)?$/.test(pathname)) return true;
```
  Keep `/api/quotations/portal` (staff mint, no token segment) **not** public — test it.
- [ ] For `/v` and `/api/vendor` responses add headers: `X-Frame-Options: DENY`, `Referrer-Policy: no-referrer`, `Cache-Control: no-store` on `/api/vendor/*`. Reuse `addSecurityHeaders` then set the extras.
- [ ] Tests: `/v/login`, `/api/vendor/jobs`, `/q/abc`, `/api/quotations/portal/abc/submit` public; `/api/quotations/portal` not public; a request to `/api/vendor/jobs` carrying only `fleetops_token` still reaches the route (route returns 401 — covered in M5 contract tests).
- [ ] Commit `fix(proxy): admit vendor portal and the quotation link`.

---

### Task 1.7: Admin — vendor users API + Settings panel

**Files:**
- Create: `src/app/api/settings/vendors/[id]/users/route.ts` (GET list, POST create), `src/app/api/settings/vendors/[id]/users/[userId]/route.ts` (PATCH `{ action: 'reset' | 'deactivate' | 'activate' }`)
- Create: `src/app/(dashboard)/settings/_components/VendorUsersPanel.tsx` (+ `.test.tsx`)
- Modify: `src/app/(dashboard)/settings/_components/VendorsSection.tsx` (row action "Users" opens the panel — only for `vendor_type = 'WORKSHOP'`)
- Modify: `src/lib/accessCatalog/admin.ts` — settings actions `[{ key: 'vendors:manage-users', label: 'Manage vendor portal users', sensitive: true }]`
- Create: `scripts/seed-vendor-portal-permissions.ts`

Behaviour:
- Every route: `requireModuleAction(req, 'settings', 'vendors:manage-users')`; vendor must exist and be `WORKSHOP`; returns 404 otherwise.
- Create: body `{ username (email), displayName, email? }`; server generates a 16-char temp password (`randomBytes(12).toString('base64url')`), returns it **once** in the response for Admin to hand over; `must_change_password = 1`. Audit `VENDOR_USER_CREATE` (never log the password).
- Reset: new temp password returned once, credential_version bump (kills sessions). Deactivate/activate.
- Panel UI: table (name, username, last login, status/locked badge via `StatusBadge`), "Add user" form, per-row Reset / Deactivate with `ConfirmDialog`; temp password shown in a copy-once box with "I've noted it" dismissal. Uses `.card` shell and tokens per `DESIGN_SYSTEM.md`.
- Seed script grants `vendors:manage-users` to `admin_team` (super_admin bypasses). Idempotent, prints what it would insert; requires `--apply` to write.
- Tests: route 403 without the action, 404 for a TOW vendor, create returns password once and stores only the hash, reset bumps version; panel renders list and the copy-once box.
- [ ] Commit `feat(vendor-portal): admin manages vendor portal users`.

---

### M1 gate
- [ ] `npm run lint && npx tsc --noEmit && npm test` green; `npx react-doctor` ≥ 100.
- [ ] Dispatch `everything-claude-code:security-reviewer` on the M1 diff (auth, session, CSRF, lockout). Fix CRITICAL/HIGH before M2.
