# M5 — Hardening, E2E, rollout

### Task 5.1: Cross-vendor contract tests
**Files:** `src/app/api/vendor/__contract__/scoping.test.ts`
- Table of every `/api/vendor/**` route × method. For each: request as vendor A for vendor B's job/quotation → **404** (never 403, never data). Missing cookie → 401. Foreign Origin on mutations → 403. Disabled portal → 503.
- A test that walks `src/app/api/vendor/**/route.ts` with `fs` and fails if a route file is not listed in the table (no unguarded new route can slip in).
- Commit.

### Task 5.2: Leak tests
- Every vendor route's JSON response (happy path fixtures with markup set) → `JSON.stringify` must not match `FORBIDDEN_VENDOR_KEYS`; error responses must not contain stack traces or SQL (`/at \w+ \(|SELECT|INSERT/`).
- Commit.

### Task 5.3: Concurrency tests (integration, mocked pool with real ordering)
- Amend vs approve race: approve resolves first → amend returns 409 and no lines changed; amend cancels first → approve gets "already cancelled".
- Double-submit with the same idempotency key → one revision row, same response.
- Ready to Return twice → second is a no-op 200.
- Commit.

### Task 5.4: Playwright E2E (UAT-shaped, local `next start -p 4012` from the worktree)
**Files:** `e2e/vendor-portal.spec.ts`
- Seed (script under `e2e/fixtures/`): vendor "E2E Motor", vendor user, workshop job released to it.
- Flow: vendor login (forced password change) → write quote $1,240 (3 lines) → submit → staff CCE sees it is routed to Manager → manager approves → staff sets markup per line → download CUSTOMER PDF → vendor sees Authorised → Ready to Return → Command Center lane shows the vehicle.
- Negative: second vendor cannot open the job URL (404 page); lockout after 5 bad passwords.
- Screenshots at 320/768/1440 attached to the run.
- Commit.

### Task 5.5: Security review + react-doctor
- Run `security-review` skill on the full branch diff and `everything-claude-code:security-reviewer`; fix every CRITICAL/HIGH; record MEDIUM decisions in the PR notes.
- `npx react-doctor` ≥ 100; fix regressions.
- `npm run build` (stop PM2 4010 first if building in the shared tree — build in the worktree with its own `npm ci` per memory notes).

### Task 5.6: Rollout runbook
**Files:** `docs/ops/vendor-portal-rollout.md`
1. Env per server: `TZ=Asia/Singapore` (the app reads SGT wall-time DATETIMEs with `useUTC:false`; vendor timestamps shift 8 h if the process runs UTC — verify with `node -e "console.log(new Date().getTimezoneOffset())"` = -480), `VENDOR_PORTAL_ENABLED=1`, `VENDOR_PORTAL_SYSTEM_USER_ID` (user decision 2026-10-19: Eliyazar's own staff login — look up `SELECT id FROM users WHERE email = 'eliyazar@goldbellcorp.com'` per env; it is the fallback approval initiator), `VENDOR_JWT_SECRET` (≥ 32 chars, distinct from web/mobile; `openssl rand -base64 48`), `PORTAL_PUBLIC_URL`.
2. DB: `npx tsx scripts/add-vendor-portal.ts` (dev/UAT); PROD via SSMS using the printed T-SQL; verify with the `hasVendorPortalSchema` query.
3. Seeds (with sign-off): `scripts/seed-quotation-manager-workflow.ts --apply`, `scripts/seed-vendor-portal-permissions.ts --apply`; confirm Ben's login holds `manager`.
4. Edge: expose `/v` and `/api/vendor/*` on the same public route as `/m` (IT); confirm TLS, that the proxy **overwrites** `X-Forwarded-Host` and **appends** the client IP to `X-Forwarded-For` (CSRF Origin check and the per-IP login limiter depend on both — if every request resolves to IP `unknown`, all vendors share one rate-limit bucket).
5. Push order: `uat main` → UAT rebuild → E2E on UAT → `origin` (check ancestry first) → PROD rebuild.
6. Admin creates vendor users; legacy `/q` links keep working; switch the legacy toggle off once all vendors are onboarded.
7. Rollback: set `VENDOR_PORTAL_ENABLED=0` (all vendor routes 503, staff side unaffected); schema is additive.
- Commit.
