# FleetOps hardening pass — 2026-10-05

Branch `chore/hardening` (worktree `../fleetops-hardening`, cut from `main` at `985be18`).
Goal: close the audit, test-depth and portability gaps found in the 2026-10-05
system valuation so the codebase reads as a sellable product, not only an
internal tool.

## Before / after

| Measure | Before | After |
|---|---|---|
| `npm audit` (all) | 1 critical, 27 high, 19 moderate | 0 critical, 5 high (dev-only, see below), 12 moderate |
| `npm audit --omit=dev` | 1 critical, 27 high | **0 critical, 0 high**, 9 moderate |
| CI gates | lint, tsc, vitest, build | + `npm audit --omit=dev --audit-level=high` |
| Playwright E2E specs | 1 | 17 always-on + 22 credential-gated |
| Unit tests | 3,090 | 3,365 (298 files) |
| react-doctor | 100 | 100 |
| Files naming the operating company | 34 | 1 (`src/lib/tenant.ts`) |
| Maximo `SITEID = 'GBCR'` literals in SQL | 16 across 8 files | 0 (all read `TENANT.code`) |

## What changed

### Dependencies
- `next` 16.2.6 → 16.3.8: middleware/proxy bypass and Server Actions DoS (the one critical).
- `nodemailer` 9 → 10, `sharp` 0.34 → 0.35 (now deduped with Next's copy), Prisma trio aligned at 7.10.0.
- `overrides`: `deepmerge-ts` ^8, `mysql2` ^3.24.5.
- `npm audit fix` for ws, undici, postcss, form-data, js-yaml, socket.io-*, engine.io, nanoid, fast-uri, browserslist, brace-expansion.
- **`xlsx` (SheetJS) removed.** The npm release is abandoned with open prototype-pollution and ReDoS advisories. All spreadsheet I/O now goes through `src/lib/spreadsheet.ts` on top of `exceljs` (already a dependency). The module reproduces the SheetJS behaviours the importers relied on (`header:1` grids, object mode with `__EMPTY`/`_n` keys, `raw:true` serial dates, `raw:false` text mode). Reads are async now; every caller was already in an async path.

### Remaining advisories
- `braces` ≤3.0.3 via `eslint-config-next` → `fast-glob` → `micromatch`: no fixed release exists upstream. Dev-only, never shipped. The CI audit gate uses `--omit=dev` for this reason; revisit when `braces` 3.0.4+ lands.
- 9 moderates in prod deps (`firebase-admin` / `@google-cloud/*` chain, `@anthropic-ai/sdk`, `exceljs`, `uuid`): all transitive, all below the gate threshold, all on the next-major upgrade path.

### Tests
- `src/lib/spreadsheet.test.ts` (9) pins the SheetJS-compat semantics.
- `tests/e2e/*`: auth redirects and form, generic failure + rate-limit path, API 401s, mobile shell on an iPhone profile, public runner PIN gate (phone vs desktop), security headers, no stack leaks. Authenticated flows (core page smoke across 14 modules, xlsx exports, template download, logout) run when `E2E_EMAIL` / `E2E_PASSWORD` are set.

Run locally against a second worktree without touching the PM2 server:

```bash
npx next dev -p 4011 --turbopack            # in the worktree
E2E_BASE_URL=http://localhost:4011 npx playwright test
E2E_BASE_URL=http://localhost:4011 E2E_EMAIL=... E2E_PASSWORD=... npx playwright test   # full suite
```

### Portability
- `src/lib/tenant.ts` holds brand, legal name, code, address, logo paths, staff email domain, currency, timezone. Shells, titles, login copy, public runner/claim/breakdown pages, quotation portal, WhatsApp templates, voucher PDF masthead and legal text, printable voucher HTML and AI prompts read from it. Rendered output for GBCR is unchanged.
- `TENANT.code` feeds the Maximo `SITEID` / `gb_entity` predicates in the AI routes, Fabric sync, customer + fleet imports and the shared fleet filters. Still a constant, never user input.
- Deliberately **not** moved: `SGD` (money convention, `DECIMAL(12,2)`) and `Asia/Singapore` (SGT wall-time convention in SQL). Both are protected conventions; `TENANT.currency` / `TENANT.timezone` exist for new code only.

## Still open (not done in this pass)

| Item | Why it matters | Effort |
|---|---|---|
| Structured logging + request ids | 665 `console.error` sites, no correlation id. Incident playbook assumes a log aggregator with `level` fields. | 2–3 days, touches every route |
| CSP `script-src` still allows `'unsafe-inline' 'unsafe-eval'`; no `frame-ancestors` | XFO `DENY` covers framing; inline/eval is the real gap. Needs nonce plumbing through Next. | 1–2 days |
| Login rate limit is per process when Redis is absent | Fine on one container; multi-replica deploys need the Redis path on. | config |
| Dual vehicle master (`fc_fleet_listing` + `Vehicle`) | Known debt; cascade rule is tribal knowledge. | design doc first |
| `src/app` holds 126k lines | Route handlers carry domain logic. Thin the 20 fattest first. | ongoing |
| Local `next build` on this Mac fails at prerender (`useContext` null on `/_global-error`, `/design-preview`) | Env-specific; CI build is the gate. React copies are deduped, so not that. | investigate separately |
| Load test | `docs/UAT/FleetOps-Load-Test-Report-2026-07-09.pdf` is the last run. `docs/ops/load/k6-smoke.js` added as a repeatable script; not executed in this pass (k6 not installed here). | 1 hour once k6 is available |

## Verification run (this worktree)

```
npm run lint        0 errors, 0 warnings
npx tsc --noEmit    clean
npm test            298 files, 3,365 passed, 1 skipped
playwright          17 passed, 22 skipped (no creds)
react-doctor        100 / 100
npm audit --omit=dev --audit-level=high   exit 0
```

`npm run build` is gated in CI (see "Still open" for the local Mac caveat).

## UAT run (2026-10-06, after the UAT server rebuild)

```
CI (FleetOpsUAT main)   lint, audit, tsc+test, build — green
playwright, unauth      17 passed
playwright, authed      22 passed  (super_admin, --workers=1)
```

Authenticated runs against UAT must use `--workers=1`: the login limiter is
5 POSTs per 15 minutes per client IP, and everyone on the office VPN shares one
egress address. The fixture logs in once per worker through `/api/auth/login`
and reuses the cookie, so a full run costs a single attempt.
