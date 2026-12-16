<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

---

# FleetOps — Agent Instructions

Standing orders for any AI agent working on FleetOps. Re-read before each task.

## What This Is

FleetOps is GBCR's in-house after-sales operations hub (Next.js 16 App Router + React 19).
It replaces Google Sheets / Jotform / WhatsApp / Pitstop with one system of record:
intake → recovery/breakdown → workshop → traffic/driver → mobile field capture → claims,
billing, incentives. See `ARCHITECTURE.md` and `docs/SYSTEM-OVERVIEW.md` for the full map.

## Execution Order (every task)

1. **Understand** — read the relevant code before editing. Verify any recalled fact (file,
   flag, table) still exists. Map the workflow end-to-end (`docs/SYSTEM-OVERVIEW.md`).
2. **Plan** — smallest change that solves it. Match surrounding code's idioms.
3. **Implement** — surgical edits. No drive-by refactors mixed into a feature.
4. **Verify** — `npm run lint`, `npx tsc --noEmit`, `npm test`, and `npm run build` for
   route/build-affecting changes. CI runs all four; green locally first.
5. **Commit** — scoped, conventional commits. Never bundle unrelated prior-session work.

## Design System (critical)

Tokens live in `src/app/globals.css` as CSS variables. See `DESIGN_SYSTEM.md`. Never hardcode
hex; use the tokens.

| Token | Value | Use |
|-------|-------|-----|
| `--color-primary` | `#F5A623` (gold) | brand, primary action, active nav |
| `--color-charcoal` | `#1C1C1E` | headings, sidebar, dark bands |
| `--color-cream` / `--color-surface` | `#F5F0EB` | page background |
| `--color-warm-border` | `#E8E0D8` | borders, dividers |
| `--color-success/warning/danger` | `#15803D` / `#92400E` / `#DC2626` | status |
| `--tracking-eyebrow` / `--tracking-label` | `0.25em` / `0.08em` | eyebrow tags / labels |

Use `StatusBadge` (tone prop) for statuses, the `.card` shell for panels, `.interactive` for
hover/focus affordances. Don't ship default-template UI (see `DESIGN_SYSTEM.md` §"What NOT to do").

## Protected — do not change without approval

- **Dual vehicle master**: `fc_fleet_listing` (legacy) AND `Vehicle` + `vehicle_statuses`
  (Prisma). Writes that change a vehicle's status must cascade to both via
  `changeVehicleStatus()`. See `docs/fleet-cascade-map.md`.
- **Workflow engine** (`src/server/workflow/`): object-agnostic, projector-based, transactional.
  Don't mutate domain tables outside a projector for approval-bearing entities.
- **Money convention**: every amount is `DECIMAL(12,2)` SGD — never cents.
- **Read vs write pools**: reads via `getReadPool()` (ReadUser), mutations via `getPool()`
  (WriteUser). Auth/user writes only on the write pool.
- **Offline idempotency**: mobile writes dedupe on `clientReportId` / `(mobileUserId,clientClaimId)`.

## Data Rules

- Validate all input at the boundary with `zod`. Parameterise every SQL value; never
  interpolate user input. Identifiers/bucket fragments come from constants only.
- Stored file URLs must match `^/uploads/` (XSS guard).
- RBAC is **deny-by-default** (`fc_field_permissions`, `role::module::field`); `super_admin` bypasses.

## Commands

```bash
npm run dev:all        # web (4010) + socket server
npm run lint           # eslint
npx tsc --noEmit       # typecheck
npm test               # vitest
npm run build          # production build (CI gate)
npm run prisma:generate
```

## Migrations

Schema changes to raw `fc_*` tables go through an idempotent script in `scripts/`
(guard with `IF NOT EXISTS`). Never run a migration against the live DB without explicit
sign-off; it is an outward, hard-to-reverse action.

## Absolute do-not

- Don't commit/push unless asked. If on `main`, prefer a scoped commit; never smuggle
  unrelated uncommitted prior work into a focused commit.
- Don't add form fields just because a DB column exists.
- Don't swallow errors silently — fire-and-forget side effects must still `console.error`.
- Don't break the dual-master cascade or the money convention.

## Dashboard visual checks (fixtures only)

Use a checkout without Next development env files, with Playwright Chromium installed.
Run from the repo root. Set `VISUAL_OUTPUT` to a persistent directory outside Git
for shared evidence (default OS temp). `VISUAL_WORKERS` controls parallel browser
contexts per screen (1–8, default 4). Each run prints its own output directory.

```bash
npm run visual -- start
npm run visual -- drive --theme teal-slate --mode dark --report-only
npm run visual -- capture --screen command-center,picker,job-form,empty,error --theme paper-gold --mode light,dark --width 320,1440 --report-only
npm run visual -- compare BEFORE_DIR AFTER_DIR --threshold 0
npm run visual -- stop
```

Start binds free loopback ports (override with `VISUAL_PORT` and `VISUAL_SOCKET_PORT`).
Stop before building. The development-only Pre-Open QC layout fixture skips its schema
probe. API responses, preference storage, map tiles and Socket.IO are local fakes.
Use a real account separately for login, persistence and live events.

Omit capture filters for every sidebar fixture and extra state × registered palettes ×
light/dark × 320,375,768,1024,1440,1920. Use the same machine, Chromium and filters
for both runs. Keep source files still during a run. Check `index.md` and per-shot JSON
for overflow, axe (including contrast and incomplete checks), console errors and fallback
routes. Findings fail by default. `--report-only` records them while still failing broken
captures. Compare counts exact changed pixels per image, writes magenta diffs and fails
above the threshold (default zero) or on missing, incomplete or mismatched captures.
