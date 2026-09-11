# UI audit fixes implementation plan

**Goal:** Apply the approved audit recommendations in independently verified batches, retaining the brand and operational rules.
**Architecture:** Reuse existing list APIs and shared controls. No data migration, status-write change, commit or deployment. Preserve all prior uncommitted work.
**Tech stack:** Next.js 16, React 19, TanStack Query, Vitest.

## Batch 1 — trustworthy operational lists

- [ ] Test Workshop page requests pagination, shows server total, and allows older pages; reset page on filters. Modify workshop/page.tsx and use an accessible Previous/Next nav.
- [ ] Test Workshop mutation feedback. Add pending locking, visible failure with retry preserving payload, saved confirmation and summary invalidation. Retain existing server permissions/cascade.
- [ ] Test quotation summary helper for uppercase APPROVED/PENDING plus draft/sent; label all summaries as current-page scope and add missing Previous/Next navigation using existing pagination metadata. Preserve exact existing actionable statuses because the API rejects other statuses.
- [ ] Test shared export disclosure semantics and explicit Export all label. No change to download data scope.

## Batch 2 — responsive hierarchy and visual consistency

- [ ] Test collapsed replacement phone cards include Ready to Return date.
- [ ] Move Workshop search/list before optional summary on phones; keep summary available via labelled disclosure. Traffic assignment summary/queue precedes map on phones.
- [ ] Standardise export styling to tokenised radius/focus treatment. Distinguish overdue wording from upcoming readiness without changing stored dates.

## Verification

For each behaviour: add regression test, observe expected failure, implement, rerun tests. Run npm run lint, npx tsc --noEmit, npm test, npm run build and React Doctor. Browser-check actual local screens without submitting operational changes.

## Separate follow-up boundaries

Timestamp source audit must establish timezone semantics before any fix. Whole-system header/table redesign needs a representative visual review before broad rollout. Neither is silently counted as completed by this batch.
