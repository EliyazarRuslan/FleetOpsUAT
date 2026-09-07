# Mobile Offline — Phase 2c (carry-forward backlog) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: superpowers:subagent-driven-development. One implementer per task, disjoint files, spec + quality review per task. Shared working tree: never `git stash/reset/checkout`; stage and commit with explicit pathspecs. react-doctor must stay **100/100** at every commit.

**Goal:** Close the residuals left open by Phase 2b: server-side photo dedupe (the one double-send the claim mechanism cannot close), the online-but-dead-link cache flip in the detailing loader, missing `/m/sync` page tests, and duplicated QueryClient defaults.

**Architecture:** No new subsystems. Photo idempotency comes from a client-minted photo id that the server turns into a deterministic storage key plus guarded DB inserts, so a replayed upload overwrites the same file and never adds a second row. The loader stops using `fetchQuery` on shared keys when any cached data exists and hands the refetch to the list's own query. Query defaults move into one shared base.

**Tech Stack:** Next.js 16 App Router, React 19, TanStack Query 5, IndexedDB queue, Vitest 4 + jsdom + fake-indexeddb, Playwright (prod build only).

---

### Task A: Server-side photo dedupe on a client photo id

**Files:**
- Modify: `src/lib/mobile/photoUpload.ts` (mint `clientPhotoId` per photo BEFORE the live send; send it as a form field on the live path; reuse the queued item `id` as the same id in `photoEnvelope` fields on the queued/pre-failed paths)
- Modify: `src/app/api/mobile/photos/route.ts` (accept optional `clientPhotoId` — `isSafeId`; when present, storage `filename = ${clientPhotoId}.${ext}` instead of `randomUUID()`; guard DB writes so a repeat upload with the same URL is a no-op)
- Modify: `src/server/customerClaims.ts` `attachClaimPhotos` (INSERT … WHERE NOT EXISTS same `claim_id` + `url`), and the unlinked `client_claim_id` insert in the route (same guard)
- Breakdown: `db.breakdownReportPhoto` — `findFirst({ where: { url } })` before `create`
- Tests: `src/lib/mobile/photoUpload.test.ts` (id minted once, same id on live and queued path), `src/app/api/mobile/photos/route.test.ts` (second upload with the same `clientPhotoId` returns the same URL and writes no second row), `src/server/customerClaims` test for the guarded insert

Rules: the URL must still match `^/uploads/`; `clientPhotoId` absent → today's behaviour unchanged. Log at `console.warn` when a repeat is detected (observability for the double-send residual). Update the module docs in `src/lib/offline/queue.ts` and `public/sw-replay.js` that say `/api/mobile/photos` has NO dedupe.

### Task B: `/m/sync` page tests

**Files:**
- Create: `src/app/m/(app)/sync/page.test.tsx`
- Do not modify `page.tsx` unless a test proves a bug; if so, minimal fix + note.

Cover: empty state; pending vs failed grouping/counts; `Retry all` disabled offline and while busy, calls `retryAll` and shows the result message; session-expired prompt when `retryAll` reports auth rejections; `storageError` state renders the storage-error copy and hides the list; a row's Retry/Delete route to `retryItem`/`discardItem` with the right id. Mock `useOfflineQueue` (module mock) and `next/navigation`. jsdom, `@testing-library/react`, local `cleanup()` as `FlashToast.test.tsx` does.

### Task C: Detailing loader — no error flip on a dead link

**Files:**
- Modify: `src/app/m/(app)/assignments/detailing/[id]/_lib/loadDetailingCard.ts` (+ its test)

Behaviour: if `qc.getQueryData(key)` has data (fresh or stale) → return it immediately and, when online and stale, trigger `qc.invalidateQueries({ queryKey: key, refetchType: 'active' })` so the list's own query (with its own retry policy) owns the refetch; only when the cache is EMPTY and online call `fetchQuery` (keep `retry: 0` + comment). Result: a dead link can no longer flip a populated shared key to `error` from this loader. Keep the 401 rethrow and offline branch. Tests: stale cached data + rejecting fetch → returns cached, key status stays `success`, `invalidateQueries` called; empty cache + rejecting fetch → throws/returns reason as today.

### Task E: Shared QueryClient base options

**Files:**
- Create: `src/lib/query/baseQueryOptions.ts` (single `BASE_QUERY_DEFAULTS` = `{ staleTime: 10_000, retry: 1, refetchOnWindowFocus: true }` + doc)
- Modify: `src/components/providers/QueryProvider.tsx` and `src/components/providers/MobileQueryProvider.tsx` (`createMobileQueryClient`) to spread the base and override only what differs (mobile: `networkMode: 'offlineFirst'` for queries, persistence `gcTime`/`maxAge`)
- Test: `src/lib/query/baseQueryOptions.test.ts` asserting both clients share the base and the mobile overrides are exactly the documented ones

### Task F: Verification

- `npm run lint && npx tsc --noEmit && npm test` (4 known `runtimeRoots` failures only); `npx -y react-doctor@latest . --score` → **100**.
- Prod build + Playwright (extend the scratchpad `offline-check-p2b.mjs`): queue a photo offline for a claim, reconnect, assert exactly one `fc_customer_claim_photos` row / one file for that `clientPhotoId` after a forced double replay (page flush + manual `Retry`).

## Execution deviations (2026-09-07)

- **Task A:** review caught that a client-controlled deterministic filename in the SHARED `unlinked/` folders let one user's photo overwrite another's (the `genId()` last-resort fallback is guessable). Filenames are now scoped by the authenticated user (`${user.id}-${clientPhotoId}.${ext}`); the fallback id gained entropy. Dedupe guards are `WHERE NOT EXISTS` / find-then-create and can still both pass under READ COMMITTED — the queue's `claimedUntil` stamp remains the concurrency guard; a unique index on `(client_claim_id, url)` / `(claim_id, url)` / breakdown `url` is the DB-layer follow-up (migration + sign-off). SharePoint: ≤4 MB PUT replaces in place; >4 MB upload sessions use `conflictBehavior: 'rename'`, so a replayed large video leaves an orphaned `name 1.ext` beside the original while the app URL and DB row stay single (MERGE on `app_url`) — documented on `putUpload`, not changed (affects every large upload, wider decision). `attachClaimPhotos` now returns the inserted count. New test file named `customerClaims.photos.test.ts` to avoid claiming the broad name.
- **Task C:** `refetchType: 'active'` deliberately — `'all'` would refetch the unmounted list key under its own policy and could park it in `error` before the list mounts.
- **Task E:** the dashboard factory had to live in `src/lib/query/dashboardQueryClient.ts` — react-doctor `only-export-components` forbids non-component exports from a component file (score dipped to 98 until moved). `BASE_QUERY_DEFAULTS` is frozen; tests assert literals, not the constant.
- **Task B:** no page bug found; module-scope mocks cleared per test after review.
- **Task A (round 3):** owner became its own path segment (`<category>/<claimId|reportId|unlinked>/<ownerSegment>/<clientPhotoId>.<ext>`) so the owner/id split no longer depends on cuid() never emitting `-`. SharePoint's tree is flat, so `putUpload` gained `sharePointFileName` and the route passes the hyphen-joined name for the SharePoint key only (ambiguity confined to that namespace, documented). `putUpload` got its first tests (`src/server/sharepoint/store.test.ts`).

## Verification (2026-09-07, production build of `39402e0`)

- `npm run lint` clean; `npx tsc --noEmit` clean; `npm test` → 2502 passed, 4 failed (known `runtimeRoots.test.ts` only); react-doctor **100/100**.
- `offline-check-p2c.mjs` against `next start -p 4012`: for both the claim (`clientClaimId`) and breakdown (`clientReportId`) paths, two POSTs with the same `clientPhotoId` return the same `/uploads/...` URL, leave exactly one file on disk and exactly one DB row for that URL (`fc_customer_claim_photos` / `breakdown_report_photos`, counted directly); two POSTs without an id still produce two distinct URLs; a traversal-shaped id is rejected with 400. The build first attempt was SIGKILLed during page-data collection while other agents ran vitest (memory pressure) — rebuilt clean once idle.
- `offline-check-p2b.mjs` regression on the same build: all Phase 2b flows still pass (cached detailing/recovery-job forms, PII-free fleet list, offline recovery submit + replay, voucher mirror + queue, `/m/sync`, drain).
- Dev-DB artefacts: unlinked test photos under `public/uploads/{claim,breakdown}-photos/unlinked/mu_…/p2c*`, 3 rows each in the two photo tables keyed `p2c-claim-*` / `p2c-report-*`.
