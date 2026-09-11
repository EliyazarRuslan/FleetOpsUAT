# Dashboard, navigation and filter polish

**Goal:** Continue the approved UI audit improvements without changing access, reporting calculations or domain writes.

**Design:** Enhance existing components rather than replace the dashboard or navigation. Search filters only `useVisibleNav` results, temporarily opening matching groups. Collapsed groups must not leave invisible keyboard links. Zero warning counts use neutral styling. Current-month dashboard defaults to Singapore month-to-date through existing From/To API parameters, with explicit full-month controls; historical months remain whole. Existing separate chart axes get a visible count/rate explanation. Replacement pool status and Ready to Return filters live in the URL and survive search and tab changes, reload and browser Back; no cross-user storage is added.

**Implementation / verification:**

- [x] Add failing tests for navigation search / hidden links, zero counts, default date windows and replacement URL preservation.
- [x] Modify `src/components/layout/NavItems.tsx` only after visibility filtering; preserve nav catalog and permission hooks.
- [x] Modify `src/components/fleet/dashboard/FleetDashboardParts.tsx` zero tones only.
- [x] Modify management `_lib/dashUrl.ts` and `_components/DashFilterBar.tsx` using existing Singapore date utilities; label chart axes in PerformanceOverviewChart. Preserve explicit custom ranges and monthly incentives.
- [x] Extend replacements `_lib/replacementsUrl.ts`, `useUniversalSearch.ts` and page URL filter wiring. Cancel stale debounced navigation when switching tabs/filters. Validate statuses using existing options.
- [x] Run targeted tests, then `npm test`, `npm run lint`, `npx tsc --noEmit`, `npm run build`, React Doctor and `git diff --check`.
- [x] Review responsive component preview where available; distinguish sample-data checks from authenticated end-to-end checks.

No commits, deploys, live-data changes or unrelated refactoring. Continue inline in the existing approved worktree and preserve both prior passes.
