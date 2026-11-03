# Vendor Portal & Workshop Quotation v2 — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Workshop vendors log in to `/v`, quote itemised repairs on jobs released to them, amend/withdraw, get authorised by amount-routed approval (CCE ≤ $1,000 / Manager > $1,000), and press Ready to Return; staff apply per-line ×1.3/×1.5 markup and print three PDFs.

**Spec:** `docs/superpowers/specs/2026-10-19-vendor-quotation-portal-design.md` (read §15 Security before any task).

**Architecture:** Pure domain modules in `src/lib/vendorPortal/` (state machine, totals, routing, markup, DTO mappers — no I/O, 100% unit tested). Server modules in `src/server/vendorPortal/` (schema guard, auth/session, repository with mandatory `vendorId` scoping, lifecycle services that sequence workflow-engine calls). Routes under `src/app/api/vendor/*` (vendor JWT cookie) and staff routes under `src/app/api/workshop/quotations/*`. UI: `/v` (vendor, mobile-first) and the existing Workshop page (staff).

**Tech stack:** Next.js 16 App Router (read `node_modules/next/dist/docs/` before route/proxy work), React 19, MSSQL raw SQL via `getPool()` / `getReadPool()` (`src/lib/db`), zod, jose, bcryptjs, pdf-lib, nodemailer, TanStack Query, vitest + Testing Library, Playwright.

## Conventions (every task)

- Money: `DECIMAL(12,2)` SGD, never cents; round with `round2` from `src/server/claims/projectRunnerClaim.ts` or `src/server/money.ts` helpers. GST via `computeTotals`.
- SQL: parameterise every value; identifiers only from constants. Mutations on `getPool()`, reads on `getReadPool()`.
- Validation: zod at every route boundary. Stored file URLs must match `^/uploads/`.
- Side effects (email, socket, audit) after commit, fire-and-forget with `.catch((err) => console.error('[vendor-portal] …', err))`.
- Feature no-ops until migration: `hasVendorPortalSchema()` (cache true only).
- Files ≤ 400 lines, functions ≤ 50 lines, no mutation of inputs.
- Per task: `npx vitest run <files>`; per milestone: `npm run lint`, `npx tsc --noEmit`, `npm test`, `npx react-doctor` (score must stay ≥ baseline 100).
- Commit per task in the worktree `../fleetops-vendor-portal` (branch `feat/vendor-portal`) with explicit pathspecs. Never commit in the shared main checkout. Never push without the user's say-so.
- Never combine `git commit` with `sed -n`/`grep -n` in one shell call (the block-no-verify hook reads `-n`).

## Milestones

| File | Milestone | Ships |
|---|---|---|
| `01-foundation.md` | M1 Foundation | schema, vendor auth/session, password policy, login/logout/change-password, proxy + headers, Admin vendor users, permissions |
| `02-lifecycle.md` | M2 Quotation lifecycle | domain state machine, totals, routing, repository, release (auto-create), engine `cancelForObject`, submit/amend/withdraw/supplementary, idempotency, Ready to Return, notifications |
| `03-vendor-ui.md` | M3 Vendor portal UI | `/v/login`, home KPIs, job page, quote editor (autosave, templates), timeline, Ready to Return |
| `04-staff-side.md` | M4 Staff side | approver context card, revision diff, markup editor, 3 PDFs, email PDF, Traffic toast, `/q` proxy fix + legacy toggle |
| `05-hardening.md` | M5 Hardening & rollout | cross-vendor contract tests, leak tests, Playwright E2E, security review, react-doctor, rollout runbook |

Milestones are sequential; tasks inside M3 and M4 may run in parallel once M2 is merged into the branch.

## File map

```
scripts/add-vendor-portal.ts                         M1 idempotent DDL (dev/UAT); SSMS mirror documented
scripts/seed-quotation-manager-workflow.ts           M2 GB_QUOTA_MGR (enabled=1, active=0)
scripts/seed-vendor-portal-permissions.ts            M1 catalog grants
src/lib/vendorPortal/password.ts                     M1 policy (pure)
src/lib/vendorPortal/quotationState.ts               M2 state machine (pure)
src/lib/vendorPortal/routing.ts                      M2 threshold → processKey (pure)
src/lib/vendorPortal/totals.ts                       M2 server-side line maths (pure)
src/lib/vendorPortal/markup.ts                       M4 factor whitelist + customer prices (pure)
src/lib/vendorPortal/dto.ts                          M2 allow-list mappers (pure)
src/lib/vendorPortal/revisionDiff.ts                 M4 line diff (pure)
src/server/vendorPortal/schema.ts                    M1 VENDOR_PORTAL_DDL + hasVendorPortalSchema
src/server/vendorPortal/session.ts                   M1 sign/verify vendor JWT, cookie helpers, requireVendor()
src/server/vendorPortal/users.ts                     M1 vendor user CRUD + lockout
src/server/vendorPortal/repository.ts                M2 vendor-scoped reads/writes
src/server/vendorPortal/release.ts                   M2 release job to vendor (auto-create)
src/server/vendorPortal/lifecycle.ts                 M2 submit / amend / withdraw / supplementary
src/server/vendorPortal/readyReturn.ts               M2 Ready to Return
src/server/vendorPortal/notify.ts                    M2 email + socket after commit
src/server/vendorPortal/pdf.ts                       M4 three PDF variants
src/server/workflow/engine.ts (+ index.ts)           M2 additive cancelForObject (USER APPROVAL REQUIRED)
src/app/api/vendor/**                                M1–M2 vendor API
src/app/api/settings/vendors/[id]/users/**           M1 admin API
src/app/api/workshop/quotations/[qid]/{markup,pdf,send}/route.ts   M4
src/app/v/**                                         M3 vendor UI
src/app/(dashboard)/settings/_components/VendorUsersPanel.tsx      M1
src/app/(dashboard)/workshop/_components/quotation-review/**       M4
src/proxy.ts                                         M1 public paths + vendor cookie isolation
src/lib/mailer.ts                                    M4 attachments
```
