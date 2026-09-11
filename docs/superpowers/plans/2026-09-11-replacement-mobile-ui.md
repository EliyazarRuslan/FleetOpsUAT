# Replacement and Mobile UI Implementation Plan

**Goal:** Compact replacement controls and safely expose unsynced submissions.

**Approved scope:** User approved proceeding and explicitly chose the existing Ready to Return date instead of overdue semantics. No deadline inference, backend writes, new business statuses, commits, or deployments.

**Architecture:** Keep existing queries, permissions, assignment flows and queue replay intact. Use a client-side Ready to Return date-presence filter before sorting and pagination. Group status selection, the date filter and creation with existing toolbar actions; make statistics compact. Replace bulk-clear banner actions with navigation to the existing per-item sync review screen.

**Tech Stack:** Next.js 16, React 19, TanStack Query, Vitest, Tailwind tokens.

## Replacement controls

- [x] Add regression tests in `src/app/(dashboard)/replacements/_components/PoolToolbar.test.tsx` for labeled controls, filter callback, disabled permissions, and reset.
- [x] Add date filter tests in `src/app/(dashboard)/replacements/_lib/readyToReturn.test.ts` for null/invalid/valid past and future dates. Valid recorded dates qualify; no comparison with today and no status mutation.
- [x] Run focused Vitest tests and observe failures.
- [x] Implement `readyToReturn.ts`, toolbar props and compact stats in `PoolStatsCards.tsx`; wire filter before sorting/pagination in `replacements/page.tsx`. Existing status and search combine with the ready-date filter. Reset returns to all status/date results without losing search or assignment context.
- [x] Label the existing displayed Return Date as Ready to Return. Do not guess unexplained business acronyms.
- [x] Ensure view buttons are reachable on mobile and touch targets at least 44px.

## Mobile queue safeguards

- [x] Add `src/components/mobile/offline-banner/bars.test.tsx`: no Clear, Review submissions links to `/m/sync`, offline retry disabled, busy retry disabled, no review link for empty queue.
- [x] Run focused tests and observe failures.
- [x] Update `bars.tsx`, `OfflineBanner.tsx`, and `useBannerActions.ts` to remove bulk-clear wiring; preserve retry and the queue engine unchanged.
- [x] Update banner-state documentation to describe review, not clear.

## Verification

- [x] Run `npm test`, `npm run lint`, `npx tsc --noEmit`, `npm run build`, and `git diff --check`.
- [x] Run `npx -y react-doctor@latest . --verbose --diff`; investigate any regression from the prior 100/100.
- [x] Where available, use the isolated sample-data preview for desktop/mobile visual checks. Never exercise live mutations.
- [x] Report actual results and any unavailable checks. Preserve all first-pass uncommitted edits.
