# Desktop editorial UI release — 23 October 2026

Target: origin/main, adapted against that target's existing head. The original local preview was behind both remotes, so this release applies the approved presentation to the current shared StatStrip/StatCard components instead of replacing newer planner/workflow code.

## Changes

- White editorial summary groups, warm dividers, charcoal figures, restrained gold accents, light utility header and consistent page-header treatment.
- Total/completed/CCE headline metrics with native completion progress; visible and accessible Excl. cancelled qualifier. Existing live lane capacities, booked counts, URL-driven filters, semantic/zero/loading colors, and zero-strip behavior retained.
- Desktop field labels use semibold neutral-600 through explicit hooks and canonical labels. Values/placeholders/disabled states retain their roles.
- Date controls wrap on narrow screens to resolve the overflow observed at 320px.
- No API, server, workflow, database, dependency, CCR /m or public-runner source changes. Unrelated security work from the original workspace is excluded.

## Verification

- Lint and TypeScript passed.
- Full suite: 5,742 tests passed, 1 skipped.
- Final focused summary/status/zero-value/header contract checks: 27 tests passed.
- Final production build passed with existing dynamic filesystem tracing warnings.
- Cached React Doctor changed-file scan found no issues; online numeric score not used.
- Read-only review found no unresolved actionable issue.
- Synthetic browser checks passed for Command Center and Analytics at desktop and 320/768/1024px. Expanded-job field-label color and weight verified; screenshots inspected. Native completion remained 11% for 3/27. API writes blocked; no page errors or write attempts.
- No remote service restart, environment change, migration or live end-to-end acceptance is claimed by this Git release.
