# FleetOps — UX/UI Audit Report

Design-system compliance, accessibility, responsive behaviour, and component-quality review of
the FleetOps web consoles (desktop `(dashboard)/*` + mobile `m/*`). Findings cross-referenced
with `react-doctor` (score **67/100**, 2026-06-23: 0 errors, 278 warnings).

**Scope:** desktop console, mobile console, shared UI components (`src/components/*`).
**Date:** 2026-06-23.

---

## 1. Executive Summary

### Top issues

| # | Issue | Sev | Area |
|---|-------|-----|------|
| 1 | 15 custom modals not using a labelled `<dialog>` pattern | High | a11y |
| 2 | `role=` used instead of the native HTML tag ×34 | High | a11y |
| 3 | God components — large, deeply nested (JSX nested too deep ×37, large component ×5) | High | maintainability |
| 4 | 8 form controls missing a programmatic label | High | a11y |
| 5 | Many-related-`useState` clusters ×27 (should be reducer/object) | Medium | maintainability |
| 6 | Handler-only state held in `useState` ×12 (should be `useRef`) | Medium | perf |
| 7 | State initialised from a mount effect ×16 | Medium | bugs/perf |
| 8 | Click handler without keyboard handler ×2; aria-hidden on decorative cells ×3 | Medium | a11y |
| 9 | Static values rebuilt every render (mostly resolved in charts) | Low | perf |
| 10 | Gray-on-colored contrast ×3 | Low | a11y |

### Scores

| Dimension | Score | Why |
|-----------|-------|-----|
| UX maturity | 7.5/10 | Strong end-to-end workflow coverage (intake→billing), live Command Center, offline field capture. Some flows lean on dense tables. |
| UI polish | 7.5/10 | Disciplined warm token system, consistent card/band pattern. Minor drift + a few off-grid values. |
| Accessibility | 5.5/10 | 66 a11y warnings: role-vs-tag, custom modals, missing labels, keyboard gaps. No hard blockers, but screen-reader/keyboard support is uneven. |
| Design-system consistency | 7.5/10 | Tokens (`globals.css`) honoured widely; `StatusBadge`/`.card`/`.interactive` reused. |
| Maintainability | 6/10 | God components + deep JSX + large `useState` clusters raise change-risk. |

---

## 2. User Journey Audit

### Intake → Job → Completion (Command Center)
Call intake → classify → route-to-downstream → detailing slot board → runner dispatch →
completion. Strong: slot cutoffs, capacity limits, replacement Yes/No decision, live toasts.
Friction: the slot board is a large single component; replacement decision lives only on the
detailing surface (good now), but driver/tow assignment is spread across contexts (no unified
"assign" affordance).

### Recovery / Breakdown → Tow
Breakdown → tow-dispatch (REQUESTED→DISPATCHED→ARRIVED→COMPLETED) → mobile recovery team.
Clear lifecycle; COMPLETED requires cost. Mobile capture solid.

### Field staff (mobile + offline)
Login → assignments → capture photos/checklist offline → auto-upload on reconnect. Strong
offline model; **gap:** permanently-failed uploads only show as a banner count (see
`INTEGRATION_AUDIT_REPORT.md` H3) — no "needs attention" recovery affordance.

### Workshop → Customer update
Check-in → quotation (workflow approval) → repair → WhatsApp customer update → complete. The
customer update opens a `wa.me` picker + logs a `VehicleEvent` — works; no direct-to-customer
number (deliberate).

---

## 3. Page / Component Audit

- **Modals/Drawers** — 15 custom modal implementations instead of a shared labelled `<dialog>`.
  Each re-implements overlay/escape/focus; some miss an accessible name. **Fix:** extract one
  `Dialog` primitive (focus trap + `aria-modal` + labelled title) and migrate.
- **Tables** — `ResponsiveTable`/`SlotTablePanel` good (mobile card collapse, skeletons). Some
  decorative mirror/skeleton cells carry `aria-hidden` (correct — react-doctor false positives).
- **Forms** — `Field` wrapper provides a visual label but doesn't always associate it; 8 inputs
  need `aria-label` or `htmlFor`/`id`. (Vendor/email/LTA inputs labelled this pass.)
- **Buttons** — consistent gold primary + `.interactive`; good focus rings.
- **Badges** — `StatusBadge` tone map is the right pattern; keep all status color centralised.
- **Charts** — `recharts` + `chart-tokens`; static grid arrays now hoisted.

## 4. Design-System Consistency

Token adherence is high. Watch for: off-grid spacing (`gap-2.5`, `px-3.5`), one-off font sizes
(`text-[13px]`), and any inline status colors that bypass `StatusBadge`. `role="list"` on `<ul>`
appears intentionally (Safari `list-style:none` resilience) — leave as a deliberate pattern.

## 5. Responsive Audit

- **Desktop ≥1024** — primary surface; dense tables expected, generally good.
- **Tablet 768–1023** — table→card transitions kick in; verify slot board + dashboards.
- **Mobile <768** — dedicated `m/*` console; touch targets ≥36px; `OfflineBanner` present.
  Verify no horizontal page scroll on wide tables/charts (scroll inside container).

## 6. Accessibility Summary

Highest-risk: unlabelled dialogs (announced as just "dialog"), `role=` over native tags
(redundant/incorrect semantics ×34), missing control labels (×8), interactive `<div>` without a
keyboard handler (×2). WCAG areas to target: **1.3.1** (semantics), **2.1.1** (keyboard),
**2.4.6** (labels), **1.4.3** (gray-on-colored contrast ×3). No blocking failures found, but
keyboard-only + screen-reader journeys are uneven.

## 7. Quick Wins

| Fix | Effort | Impact |
|-----|--------|--------|
| `aria-label` on remaining unlabelled controls | 1 line each | High a11y |
| Accessible name on each custom modal | 1 line each | High a11y |
| `useRef` for handler-only state (×12) | small | Medium perf |
| Hoist remaining static values out of render | small | Low perf |
| Replace redundant `role=` with native tags where safe | small | Medium a11y |

## 8. Deep Fixes

| Fix | Effort | Impact |
|-----|--------|--------|
| Extract one `Dialog` primitive; migrate 15 modals | 1–2 days | High a11y + maintainability |
| Split god components (slot board, large pages) | 2–3 days | High maintainability |
| Reduce JSX nesting (×37) via subcomponents | ongoing | Medium |
| Collapse many-`useState` clusters into reducers/objects (×27) | per-component | Medium |
| Unified driver/tow/workshop "assign to job" affordance | 1–2 days | Medium UX |

## 9. Missing / Weak States

| State | Status | Where |
|-------|--------|-------|
| Loading | Strong | `SkeletonRow`, spinners |
| Empty | Mostly present | lists/tables |
| Error | Mixed | some fetches toast, some silent |
| Offline-failed | **Weak** | only a banner count (H3) — needs a recovery list |

## 10. Pixel-Level Polish

- Audit for off-grid spacing (`gap-2.5`, `px-3.5`) and sub-minimum text (`text-[10px]`).
- Keep icon stroke weight consistent (2–2.5) within a view.
- Verify gold-on-light text uses `--color-primary-accessible` for contrast.

*End of audit report. react-doctor `npx react-doctor@latest . --verbose` reproduces the rule
counts cited; re-run after fixes to confirm the score moves (was 67/100).*
