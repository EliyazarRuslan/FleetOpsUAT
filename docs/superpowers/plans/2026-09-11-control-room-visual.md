# Control Room visual implementation plan

> **For agentic workers:** Use superpowers:subagent-driven-development for implementation and independent review. No commits or pushes: project instructions override skill defaults.

**Goal:** Apply approved direction B to the dashboard, preserving existing operational behaviour.

**Architecture:** Dashboard-scoped tokens and semantic classes supply the charcoal shell, light tables and gold accents. Existing components retain their props, data and handlers. Portal-rendered navigation carries its own explicit theme class instead of assuming inherited dashboard styles.

**Tech Stack:** Next.js 16, React 19, Tailwind/CSS tokens, Vitest.

**Spec:** `docs/superpowers/specs/2026-09-11-control-room-visual-design.md` (user confirmed).

**Workspace:** Continue in the existing feature checkout to preserve the user's uncommitted, already-previewed changes. Do not reset, stash or commit them to create isolation. Limit edits to this plan's visual scope.

## Task 1 — cohesive presentation implementation

- [x] Read `DESIGN_SYSTEM.md`, the dashboard layout and affected component code; read the installed Next.js use-client guide before changing TSX.
- [x] Add a failing theme contract test in `src/components/layout/control-room.test.ts` for dashboard scoping, charcoal shell/band token mapping and neutral table header mapping. Use file reads with Vitest to assert the scoped CSS contract; existing interaction tests remain the behaviour guard. Run `npx vitest run src/components/layout/control-room.test.ts` and record expected failures.
- [x] Add `dashboard-theme` to the authenticated wrapper in `src/app/(dashboard)/layout.tsx`. Define overrides in `src/app/globals.css`, using existing token references: table header background `var(--color-muted-bg)`, text `var(--color-neutral-600)`, border `var(--color-warm-border)`; band background `var(--color-charcoal)`, foreground `var(--color-surface-raised)`, muted foreground `var(--color-neutral-300)`. Do not alter global login/mobile/public defaults.
- [x] Style `src/components/layout/{Sidebar,Header,NavItems,MobileNav}.tsx` with explicit shell/nav classes and token colours: charcoal frame, pale text, gold active marker, quiet hover, clear focus. Preserve search, RBAC, collapsed state, links and all handlers. Account popover stays a light surface. Give the portal mobile drawer an explicit theme class and verify close button contrast.
- [x] Harmonise existing `src/components/ui/{PageHeader,Button,Input,Select,TablePager}.tsx` only where necessary; avoid global consumer regressions by scoped CSS or opt-in classes. Operational headings use sans; ordinary card/control radii remain 16/12px. Do not introduce new component APIs unless a scoped variant is needed.
- [x] Inspect Command Center, Fleet, Replacements, Vehicle History, Recoveries, Workshop, Traffic and Quotations page/components. Adopt shared band tokens where already used; add explicit queue-heading classes only to existing primary queue headers where needed. Keep nested cards light and all existing labels/counts/actions. Avoid broad heading selectors or field-level business logic edits. Keep Ready to Return dates, queue-first layouts, Export all, save/retry and history warnings.
- [x] Update `DESIGN_SYSTEM.md` with dashboard-only Control Room rules and operational sans typography. Run theme and existing navigation/workshop/replacement/history/traffic/quotation tests. Self-review diff for nonvisual changes.

## Task 2 — independent reviews

- [x] Spec reviewer inspects actual changed code against approved scope; fix any gaps.
- [x] Code reviewer checks CSS cascade, portal isolation, contrast, maintainability and prior-behaviour preservation; fix material issues.

## Task 3 — verification and handoff

- [x] Use the logged-in local browser read-only: inspect all eight named routes at desktop, representative views at 375/768px and shell at 1440px, 320px overflow spot-check. Inspect actual screenshots, not DOM alone.
- [x] Check active/collapsed sidebar, mobile drawer, account menu, table filters/paging and details. Do not submit operational writes.
- [x] Run `npm run lint`, `npx tsc --noEmit`, `npm test`, `npm run build`, `npx -y react-doctor@latest . --verbose --diff`. Record exit status and test totals; report any blockers honestly.
- [x] Record coverage/limitations below and hand off without committing or deploying.

## Verification record

Completed 11 September 2026. Spec and independent code-quality reviews approved.

- Final full checks: lint exit 0; TypeScript exit 0; 223 test files, 2,863 passed / 1 skipped; production build exit 0; React Doctor 100/100; git diff --check exit 0.
- Logs: /private/tmp/fleetops-control-{lint,tsc,tests,build,doctor}-final.log.
- Existing Turbopack NFT tracing warning through vehicleVoucherForms/pdf.ts remains; not introduced or addressed by this presentation pass.
- Desktop screenshots reviewed: Command Center, Fleet dashboard and listing, Replacements, Recoveries, Vehicle History populated timeline, Workshop, Traffic empty assignment board, Quotations. Also inspected Roster and Reports after correcting inherited band foregrounds.
- Mobile: Workshop and navigation drawer at 375px; pager at 320px with keyboard focus and next/page-one actions; Replacements at 375/320px. Main content widths stayed within containers after pager wrapping. Tablet: Quotations at 768px. Desktop shell at 1440px.
- Interactions checked read-only: sidebar collapse/expand, drawer open/close, account open/Escape, quotation status filter, history search/event expansion, Workshop pagination. Ready to Return remains represented in mobile cards; existing component tests cover dates and warning/error states.
- QA identified and corrected light-icon inheritance on planner buttons, mobile pager clipping, quotation reference contrast, roster/report dark-band text and backlog badge foregrounds.
- Remaining limits: restricted-role/live-save/offline flows were not manually exercised; portaled operational dialogs and less-used route-specific layouts retain some legacy visual details. This is not an exhaustive accessibility certification.
- No commit, push, deploy or operational data mutations. Existing user changes preserved.
