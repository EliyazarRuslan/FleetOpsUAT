# M3 — Vendor portal UI (`/v`)

Read first: spec §9, §16; `DESIGN_SYSTEM.md`; `src/app/globals.css` tokens; the /m shell (`src/app/m/(app)/layout.tsx`, `src/app/m/(app)/assignments/**`) for mobile-first patterns; `src/lib/mobile/statusLanguage.ts` style of plain wording; `src/components/ui/StatusBadge.tsx`, `ConfirmDialog.tsx`, `Toast.tsx`. Use **frontend-design** skill for the visual pass. Fonts: `next/font/local` only (never `next/font/google`).

Design direction: "workshop ledger" — warm cream surface, charcoal type, gold primary actions, generous numerals (tabular figures) for money, one strong status band per job. Phone-first (320–430 px), scales to desktop two-column (list + detail). Every interactive element has designed hover/focus/active; respects `prefers-reduced-motion`.

Data layer: TanStack Query via a small `vendorApi` client (`src/lib/vendorPortal/client.ts`): `fetch` with `credentials: 'same-origin'`, JSON, `Idempotency-Key: crypto.randomUUID()` on every mutation (the key is created once per user intent and reused on retry), 401 → redirect `/v/login`, 403 "Password change required" → `/v/password`. Query keys `['vendor', …]`. No localStorage of anything except a UI preference (selected bucket).

---

### Task 3.1: API client + session hook
**Files:** `src/lib/vendorPortal/client.ts`, `src/app/v/_lib/useVendorSession.ts` (+ tests)
- `vendorApi.get<T>(path)`, `vendorApi.send<T>(method, path, body, idempotencyKey)`; typed errors `{ status, message }`.
- `useVendorSession()` → `{ status: 'loading'|'anonymous'|'must-change'|'ready', me }` from `/api/vendor/auth/me`.
- Tests: idempotency header present on mutations and reused on retry; 401 handling.
- Commit `feat(vendor-portal): client and session hook`.

### Task 3.2: Login + forced password change
**Files:** `src/app/v/login/page.tsx`, `src/app/v/password/page.tsx`, `src/app/v/layout.tsx` (+ tests)
- Login: email + password, show/hide toggle, submit disabled while pending, generic error text from server, 423 shows unlock time, 429 shows "Too many attempts — wait N min". `autocomplete="username"` / `current-password`.
- Password page: current + new + confirm, live checklist from `passwordProblems` (imported pure fn), success → `/v`.
- Layout: `<main>` landmark, skip link, vendor name + Sign out in header once signed in; metadata `robots: noindex`.
- Tests (Testing Library): errors render, checklist updates, redirect on success.
- Commit.

### Task 3.3: Home — KPIs + job buckets
**Files:** `src/app/v/page.tsx`, `src/app/v/_components/{KpiStrip,JobBuckets,JobCard}.tsx` (+ tests)
- KPI strip: Quote needed · Waiting approval · Authorised · Avg approval time (hours, 1 dp).
- Buckets as tabs (ACTION / PENDING / AUTHORISED / HISTORY) with counts; URL search param `?bucket=` (URL-as-state); paged 50.
- JobCard: plate (large), model, status band via `StatusBadge` + `vendorStatusLabel`, released time (SGT, `src/lib/sgTime`), primary CTA ("Write quote", "View", "Ready to Return").
- Empty states with one helpful line each. Skeleton loading (no layout shift).
- Commit.

### Task 3.4: Job page — vehicle context + timeline
**Files:** `src/app/v/jobs/[id]/page.tsx`, `_components/{VehiclePanel,CcrNotes,PhotoStrip,Timeline}.tsx` (+ tests)
- Vehicle: plate, model, job ref, CCR scope + remarks (read-only), photo strip (lazy, explicit width/height, tap to enlarge in a dialog with focus trap).
- Timeline (spec §16): vertical list from `timeline[]` — Released, Quoted r1, Amended r2, Approved by <name>, Authorised, Ready to Return — SGT times; current step highlighted.
- 404 view for jobs not visible to the vendor (same copy as not found).
- Commit.

### Task 3.5: Quote editor — lines, autosave, templates
**Files:** `src/app/v/jobs/[id]/_components/{QuoteEditor,LineRow,TotalsBar,TemplatePicker}.tsx`, `_lib/useQuoteDraft.ts` (+ tests)
- Lines: type (Part / Labour / Service / Other segmented control, stored material/labor/service/other), description (combobox with the vendor's last 20 descriptions), qty, unit price (numeric keypad `inputMode="decimal"`), computed line total; add/remove/reorder (buttons, keyboard accessible — no drag-only).
- TotalsBar sticky at bottom on phone: subtotal, GST 9%, total — computed client-side with `priceLines` for display only (server recomputes).
- Autosave: debounce 1.5 s → PATCH `action:'draft'` with `expectedRevision`; status pill "Saved · 10:42"; on 409 show "This quote changed elsewhere — reload" banner and stop autosave.
- Submit/Amend: review sheet listing lines + totals + "Over $1,000 goes to the Manager for approval" hint when subtotal > 1000 (informational; routing is server-side); confirm → PATCH submit/amend; success toast + timeline refresh.
- Withdraw: `ConfirmDialog` with optional reason.
- Validation mirrors server (2 dp, qty > 0, ≤ 50 lines) with inline messages; Enter never submits accidentally.
- Tests: totals, 2-dp guard, autosave debounce + 409 banner, amend shows only when PENDING, editing disabled when APPROVED.
- Commit.

### Task 3.6: Authorised view, supplementary, Ready to Return
**Files:** `_components/{AuthorisedBanner,SupplementaryButton,ReadyReturnSheet}.tsx` (+ tests)
- Authorised banner: "Authorised — you may proceed" + optional estimated ready date (date picker → PATCH; spec Q5).
- Supplementary: opens the editor in SUPPLEMENTARY mode; shows cumulative approved amount.
- Ready to Return: sheet with checklist ("Work completed", "Vehicle ready for collection"), optional note, confirm; disabled with reason while a supplementary is pending.
- Commit.

### Task 3.7: Polling + offline-safe UX
- Job page refetches every 30 s while a quote is PENDING (`refetchInterval` conditional), on window focus always.
- Network error on mutation: keep the form, show retry with the **same** idempotency key.
- Commit.

### M3 gate
- [ ] Lint, tsc, tests green; react-doctor ≥ 100 (no new warnings).
- [ ] Playwright screenshots at 320 / 375 / 768 / 1024 / 1440 for login, home, job (quote needed / pending / authorised) — light theme (FleetOps is light-only unless DESIGN_SYSTEM says otherwise); axe check zero serious violations; keyboard-only walkthrough of submit.
- [ ] `design:design-critique` pass on screenshots; fix anything that reads as template UI.
