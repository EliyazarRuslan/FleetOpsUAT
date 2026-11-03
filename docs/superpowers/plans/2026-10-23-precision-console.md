# Precision Console Implementation Plan

**Goal:** Apply the approved Option 2 direction to FleetOps' desktop shell and Command Center, with consistent Inter Tight typography on mobile web.

**Architecture:** Keep existing queries, permissions, navigation, job actions and data models. Change presentation in the shared theme and planner components; reuse the existing attention categorisation and filters. Preserve the fixed app shell and its main scroll container.

**Tech Stack:** Next.js 16, React 19, Tailwind 4, Vitest, Playwright.

The user approved implementation on 23 October 2026 after selecting Option 2 and shared sans typography. Work in the existing checkout to preserve substantial uncommitted changes; do not commit, push, deploy or touch business logic.

Existing tracked changes were captured in `/tmp/fleetops-precision-existing.patch` and the status inventory in `/tmp/fleetops-precision-existing-status.txt` before application edits. Apply surgical patches rather than resetting files. Review added the requirements to omit empty rails, disable sticky positioning below 600px viewport height, and verify 320px, 768px, 1440px and short desktop layouts. The rail uses the existing main scroll container and never creates its own scroll region.

## Tasks

- [x] Record the pre-change React Doctor result and inspect existing theme/scroll behaviour.
- [x] Standardise the display font alias on Inter Tight, retaining tabular numerals and the existing mono utility for technical values.
- [x] Flatten the app header decoration; retain charcoal navigation and its gold active marker.
- [x] Give the planner a plain page title and compact charcoal toolbar, preserving date, PIC, create permissions and all view switches on mobile.
- [x] Consolidate KPI cards into one responsive surface using existing labels, counts and callbacks.
- [x] Reuse real attention counts in a content-height sticky desktop rail and native collapsible mobile panel; preserve toggle and clear filter behaviour. Verify overlapping categories are labelled as attention items, not unique jobs.
- [x] Quiet the slot headers and retain all operational tables, responsive cards, empty/error states and row actions.
- [x] Run lint, typecheck, Vitest, production build and React Doctor; visually verify desktop/mobile and scroll behaviour using synthetic intercepted responses only.
- [x] Update the design guide and report verification limits. Leave all changes uncommitted.
