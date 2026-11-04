# FleetOps-wide Signature UI Implementation Plan

**Goal:** Apply the approved charcoal/gold visual direction throughout the authenticated desktop application, preserving CCR /m, public flows and operational behavior.

**Architecture:** Use scoped dashboard presentation hooks in shared PageHeader, StatCard, StatChipGrid and StatTile. Explicitly mark summary groups and bespoke summary bodies in Fleet, Traffic, Workshop, Rentals, Replacements, Availability, Incentives, Reports and Management. Maintain labels, semantic statuses, callbacks, loading, permissions and API contracts. Keep tables/forms light with consistent titles, borders, focus and panel rhythm; do not make every card dark.

**Tech Stack:** Next.js 16, React 19, token-based CSS, Vitest, synthetic Playwright.

- [x] Inventory all 41 dashboard routes and summary variants; read current guidance and capture mobile fingerprints.
- [x] Add shared summary hooks/group surface, unified title treatment, and scoped panel/table/control refinements.
- [x] Apply hooks to custom summary components and existing StatCard groups; retain their data and interactions.
- [x] Verify representative financial, fleet, operational, reporting and settings layouts with synthetic browser fixtures; no live API writes.
- [x] Run lint, TypeScript, full tests, build and cached React Doctor; review diff and /m hashes.
- [x] Restart local server on 4010 for user login. No commit, push, migration or deployment.
