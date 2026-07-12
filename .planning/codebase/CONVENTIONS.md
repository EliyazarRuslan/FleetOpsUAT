# Coding Conventions

**Analysis Date:** 2026-07-12

## Naming Patterns

**Files:**
- Route handlers: `src/app/api/**/route.ts` (Next.js App Router convention), colocated `route.test.ts` sibling.
- Server modules: camelCase (`src/server/customerBills.ts`, `src/lib/fieldPermissions.ts`, `src/server/workflow/assignment.ts`).
- React components: PascalCase file + export (`src/components/ui/StatusBadge.tsx`, `src/components/ui/ConfirmDialog.tsx`). A minority of low-level/shadcn-style primitives use lowercase-kebab filenames (`src/components/ui/badge.tsx`, `src/components/ui/card.tsx`, `src/components/ui/data-table.tsx`) — this is a legacy split, not a rule to imitate for new components. New components should use PascalCase filenames matching the exported component name.
- Hooks: `use` prefix, camelCase (`src/hooks/useFreshJobs.ts`, `src/hooks/useJobMutation.ts`, `src/hooks/useSocketEvents.ts`).
- Types-only files: `src/types/*.ts` (e.g. `src/types/auth.ts`).

**Functions:**
- camelCase throughout (`getActiveProcessByObject`, `canActOnInstance`, `startInstance`).
- Boolean-returning predicates read as questions/assertions: `canTransition`, `canActOnInstance`, `canEditField`, `isStateGuardError`, `isUniqueViolation`.
- Private/module-local helpers are unexported `function` declarations at file scope (e.g. `stepAssignee`, `firstWorkStep` in `src/server/workflow/engine.ts`); public API is `export async function`/`export function`.

**Variables:**
- camelCase for locals and object fields. Domain identifiers that map to DB snake_case columns are always converted to camelCase at the repository boundary (see Module Design below) — snake_case never leaks past a repository file.
- Constants that are fixed sets of allowed values are UPPER_SNAKE_CASE arrays/records at module scope (`BILL_ROLES` in `src/app/api/customer-bills/[id]/route.ts`, `TONE_ALIAS`, `TONE_KEYWORDS`, `LABEL_OVERRIDES` in `src/components/ui/StatusBadge.tsx`).

**Types:**
- PascalCase for `interface` and `type` alias names (`WorkflowInstance`, `WorkflowStep`, `ApiResponse<T>`, `ProjectionContext`).
- String literal unions for closed enums instead of TS `enum` (`WorkflowStatus = 'pending' | 'approved' | 'rejected' | 'cancelled'`, `WorkflowStepType = 'START' | 'APPROVAL' | 'TERMINAL'`) — see `src/server/workflow/types.ts`.
- Generic envelope type `ApiResponse<T>` (`{ success, data?, error? }`) is the standard return shape for service/engine functions (not just HTTP responses) — see `src/server/workflow/types.ts` and its use throughout `src/server/workflow/engine.ts`.

## Code Style

**Formatting:**
- No `.prettierrc` present; formatting is not enforced by a dedicated formatter config. Consistent 2-space indentation and single quotes are followed by convention across the codebase (observed, not configured).

**Linting:**
- `eslint.config.mjs` — flat config, extends `eslint-config-next/core-web-vitals` and `eslint-config-next/typescript`. Ignores `.next/**`, `out/**`, `build/**`, `next-env.d.ts`.
- `npm run lint` runs `eslint` with no extra args (relies on flat-config auto-discovery).
- TypeScript strict mode is on (`tsconfig.json`: `"strict": true`), and `npx tsc --noEmit` is a required CI/local gate per `AGENTS.md`.
- Inline `/* eslint-disable @typescript-eslint/no-explicit-any */ ... /* eslint-enable */` blocks are used narrowly around raw SQL row-mapping helpers where `any` is unavoidable (e.g. `src/server/workflow/repository.ts` lines 25/119, wrapping only the `mapProcess`/`mapStep`/`mapInstance`/etc. functions) — never left un-scoped across a whole file.

## Import Organization

**Order:**
Observed convention (not enforced by an import-sort plugin):
1. Framework/runtime imports (`next/server`, `mssql`)
2. Third-party libraries (`zod`, `vitest`)
3. Path-aliased internal imports (`@/lib/...`, `@/server/...`, `@/types/...`)
4. Relative imports within the same module folder (`./repository`, `./types`, `../types`)

**Path Aliases:**
- `@/*` → `./src/*`, configured in both `tsconfig.json` (`compilerOptions.paths`) and `vitest.config.ts` (`resolve.alias`). Always import via `@/...` from outside a module's own folder; use relative imports (`./`, `../`) only for siblings within the same feature folder (e.g. `src/server/workflow/*` importing `./repository`, `./types`, `../types`).

## Error Handling

**Patterns:**
- **Service/engine layer** (`src/server/workflow/engine.ts`, `src/server/customerBills.ts`, etc.): every exported async function wraps its body in `try { ... } catch (error) { console.error(...); return fail(...) }` and returns the `ApiResponse<T>` envelope (`{ success: false, error: string }`) rather than throwing to the caller. Errors are never swallowed silently — always at least `console.error`'d with a context-prefixed message (e.g. `'startInstance failed:'`, `` `${decision.toLowerCase()} failed:` ``).
- **Nested transaction try/catch:** functions that open a `sql.Transaction` use a nested `try { ...; await tx.commit(); } catch (error) { await tx.rollback().catch(() => {}); throw error; }` inside the outer try/catch — the inner catch always rethrows after rollback so the outer catch can log + convert to the failure envelope. Rollback itself is defensively `.catch(() => {})`'d so a rollback failure never masks the original error. See every mutating function in `src/server/workflow/engine.ts` (`startInstance`, `decide`, `cancel`, `reassign`).
- **API route layer** (`src/app/api/**/route.ts`): every handler wraps in `try { ... } catch (error) { if (error instanceof AuthError) return 401/403 with error.status; console.error('[route-tag]', error); return NextResponse.json({ success:false, error:'...' }, { status:500 }); }`. Domain "state guard" errors (e.g. wrong lifecycle status) are distinguished from generic errors via message-sniffing helper predicates like `isStateGuardError` (`src/app/api/customer-bills/[id]/route.ts`) and mapped to `409 Conflict`; everything else falls through to `500`.
- **Validation errors:** `zod` `safeParse` results are checked explicitly (`if (!parsed.success)`) and the first issue's message is surfaced as the `400` error string (`parsed.error.issues[0].message`) — never a raw zod error object returned to the client.
- **Known/expected races:** distinguished from generic failures by predicate, not by catching a specific error class — e.g. `isUniqueViolation()` in `src/server/workflow/engine.ts` inspects SQL Server error `number` (2601/2627) or message text to detect a concurrent-insert race and recover idempotently instead of failing.
- **Fire-and-forget side effects:** per `AGENTS.md`, must still `console.error` on failure — never a bare `.catch(() => {})` with no logging (the one exception is `tx.rollback().catch(() => {})`, which is intentional because the original error is about to be logged/rethrown by the surrounding catch anyway).

## Logging

**Framework:** `console.error` / `console.log` (no structured logging library in `dependencies`).

**Patterns:**
- `console.error` is the standard for caught errors, always prefixed with a bracketed or colon-suffixed context tag identifying the function/route (`'[customer-bills/:id PATCH]'`, `'startInstance failed:'`, `'CUSTOMER_BILL projector onApprove failed'`).
- `console.log` is reserved for lifecycle/diagnostic notices, not errors — used sparingly (8 call sites in `src/server/` and `src/app/api/` outside tests as of this analysis): socket connect/disconnect (`src/server/socket.ts`), long-running sync/import progress (`src/server/fabric/sync.ts`, `src/server/imports/fleetListingImport.ts`), and "expected no-op" notices (`src/app/api/vehicle-availability/assign-replacement/route.ts`, `src/app/api/fleet/replacements/route.ts`). Do not add `console.log` for new error paths — use `console.error`.

## Comments

**When to Comment:**
- Module-level doc comments (`/** ... */` block at the top of the file) are used pervasively on non-trivial server modules to explain *why*, not *what* — e.g. `src/server/workflow/engine.ts` opens with a paragraph on the projector pattern and transaction locking; `src/server/workflow/repository.ts` explains the UPDLOCK/request-passing convention; `src/server/workflow/projections/customerBill.ts` explains why this projector runs on `onApprove`/`onReject` rather than `onComplete` (its domain helper owns its own connection, unlike the quotation projector).
- Inline comments call out non-obvious invariants and regression-guards, e.g. `// Regression: the broken count query hardcoded 'u1' here...` in `src/app/api/audit/buildWhere.test.ts`, and `// Concurrent start: a parallel call won the race...` in `engine.ts`.

**JSDoc/TSDoc:**
- Every exported function in `src/server/workflow/*` and most `src/server/*` service modules has a one-to-three-line `/** ... */` doc comment describing purpose, side effects, and transaction/locking behavior — not parameter-by-parameter `@param` tags. Follow this style (prose summary, not verbose JSDoc tags) for new exported functions in server/service code.

## Function Design

**Size:** Small, single-purpose. Engine functions like `startInstance`/`decide`/`cancel` in `src/server/workflow/engine.ts` run 30-70 lines including full transaction handling; helpers like `stepAssignee`, `firstWorkStep`, `isUniqueViolation` are 3-10 lines.

**Parameters:** Exported functions taking more than 2-3 fields take a single typed input object (`StartInstanceInput`, `DecideInput`, `ReassignInput`, `SetDelegateInput` in `src/server/workflow/engine.ts`) rather than positional parameters. Repository-layer CRUD helpers accept a `New*`/`*Update` DTO interface (`NewInstance`, `NewAction`, `StepUpdate` in `src/server/workflow/repository.ts`) plus an optional trailing `sql.Request` for transaction participation.

**Return Values:** Service/engine functions return `Promise<ApiResponse<T>>` (`{ success, data?, error? }`); pure query/repository functions return `Promise<T | null>` for single-row lookups and `Promise<T[]>` for lists — never `undefined` for "not found" (always explicit `null`).

## Module Design

**Exports:** Named exports throughout server/lib code (`export async function ...`, `export interface ...`); React components use a `default export` for the component itself alongside named exports for its prop types (`export interface StatusBadgeProps`, `export default function StatusBadge(...)`).

**Barrel Files:** Used narrowly and intentionally, not as a blanket pattern — `src/server/workflow/projections/index.ts` is a real barrel that both (a) defines the shared `Projector`/`ProjectionContext` types and (b) resolves the `WorkflowObjectType → Projector` registry (`getProjection()`), so every new projector must be registered in the `PROJECTORS` record here. Do not scatter ad-hoc `index.ts` re-export files elsewhere without a similar registry/aggregation reason.

**Row-mapping boundary:** Any file that talks to SQL Server directly (`src/server/workflow/repository.ts`, and other `src/server/*` data-access modules) owns a private `map*(row: any)` function per row shape, converts snake_case columns to the camelCase domain type at that single point, and is the only place `any` typing is tolerated (scoped with eslint-disable/enable comments). Consumers above the repository layer never see raw rows.

---

*Convention analysis: 2026-07-12*
