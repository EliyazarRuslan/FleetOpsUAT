# CRM Polish and Full-Look Themes in FleetOps — Implementation Plan (overview)

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Bring the FleetOps dashboard to the finish GBCR CRM reached on 13 Dec 2026: the cross-cutting polish rules, seven looks in light and dark behind a stay-open picker, the Pixel quest look, and the opt-in Year of the Goat overlay.

**Architecture:** Theme recipes are resolved by a zero-dependency OKLCH engine into generated `--ds-*` tokens; FleetOps's existing `--color-*`, `--status-*`, `--shadow-*` and `--radius-*` names become aliases of them, so components are not rewritten. The default look is pinned to today's exact values, which makes "nothing changed" provable by pixel diff. Polish lands shared kit first, then page sweeps, each rule behind a guard test.

**Tech Stack:** Next 16 (App Router, per-request CSP nonces), React 19, Tailwind 4 (`@theme` in `src/app/globals.css`), zod, vitest 4, tsx, Playwright Chromium (fixture screenshot harness `npm run visual`).

**Spec:** `docs/superpowers/specs/2026-12-15-crm-polish-and-looks-design.md`, with two appendices beside it: `2026-12-15-crm-polish-appendix-rules.md` (the 32 rules and the file-by-file FleetOps offenders, cited below as "Rules R*n*") and `2026-12-15-crm-polish-appendix-theme-system.md` (CRM theme inventory and the token mapping, cited as "Theme §*n*").

## The plan is five files

| File | Stage | Ships |
|---|---|---|
| this file | — | Constraints, review focus, how work is run and proved |
| `2026-12-16-crm-polish-1-token-tier.md` | 1 | Token tier under today's look. No visible change |
| `2026-12-16-crm-polish-2-polish-sweep.md` | 2 | The polish rules, waves 1–7. Changes the default look on purpose |
| `2026-12-16-crm-polish-3-looks-and-picker.md` | 3 | Chrome split, six generated looks, saved-choice migration, runtime, picker |
| `2026-12-16-crm-polish-4-special-looks.md` | 4 | Pixel quest, then Year of the Goat and lanterns |

Stage 0 (the screenshot harness) is already built on the branch and is documented in `AGENTS.md`, section "Dashboard visual checks (fixtures only)". Stages run in order; each one leaves the dashboard working and can go to UAT alone.

## Global Constraints

Every task's requirements include this section.

- **Checkout:** `/Users/eliyazar/Documents/MX Project/FleetOps/fleetops-crm-polish`, branch `feat/crm-ui-polish`, cut from `uat/main` at `925428aa`. One writer at a time.
- **CRM source, read only:** `/Users/eliyazar/.t3/scratch/2026-12-15-access-this-repo-https-github-6ccc5054/CRMAPP01V_DEV` at `607352a8`. Port rules, recipes, assets and behaviour. Never port a component.
- **Scope:** `src/app/(dashboard)` and `src/components`, without `src/components/mobile` and `src/components/runner`. Out of bounds: `src/app/m`, `q`, `r`, `j`, `v`, `(auth)`, `guide`, `public/voucher-print.*`, PDF builders, export builders, `src/server/money.ts`.
- **No visible change outside the dashboard.** The default look is the unattributed `:root`. Other looks are `html[data-theme='<id>']`. The dashboard layout removes theme attributes when it unmounts.
- **Contrast floors, never loosened:** text tiers 7:1; disabled text 4.5:1 and lower contrast than caption text; on-accent 4.5:1; focus ring 3:1 on every surface and on chrome; chrome primary text 7:1, other chrome text 4.5:1; status text on its tint 4.5:1; white on status solids 4.5:1; chart series 3:1 on cards; off-switch track 3:1. No assertion in `tests/design/color-contrast.test.ts` or `tests/design/dark-mode-guards.test.ts` is weakened or deleted; they are extended.
- **Every dark-mode block sits inside `@media screen`.** Print resolves light.
- **Fonts are self-hosted.** No request to Google Fonts. Body stays Inter Tight. A look-only font is declared with `@font-face` so the browser fetches it only while that look paints.
- **CSP:** any inline `<script>` carries the request nonce from `x-nonce`. No inline `style` attribute outside `CspStyleProvider`.
- **No database schema change and no migration script.** Nothing is run against a live database.
- **No new npm dependency.**
- **Money on dashboard screens is `SGD 1,234.56`** (negative `-SGD 1,234.56`, a negative that rounds to zero prints `SGD 0.00`). Printed vouchers, PDFs, exports and `/v` keep `$1,234.56` byte for byte.
- **Motion** animates only `transform`, `opacity`, `clip-path`. Under `prefers-reduced-motion: reduce` nothing animates.
- **Code rules of the repo:** files under 800 lines, functions under 50, no mutation of inputs, errors handled and never swallowed, no `console.log`, tests written first.
- **Implementers do not commit, push, or touch a remote.** Each task ends with the files staged and a report. The lead commits after its own checks (see "Commits").

## Review Focus

Failure modes the spec implies and that would bite a user. Each has its test in the task named.

1. **A stored `ui:theme` that is not valid** — unknown look id, a palette id missing from the map, extra fields, a non-object, broken JSON. Expected: the default look, no crash, and nothing written back to the server. → Stage 3, Task 3.4.
2. **`localStorage` blocked or holding junk** (private mode, quota, hand-edited value). Expected: the pre-paint script and the provider do not throw; the dashboard opens on the server's saved look. → Stage 3, Task 3.5.
3. **Pixel quest saved, then opened on a touch-first device.** Expected: the default look paints, the saved choice is not overwritten, the picker does not list Pixel quest. → Stage 3, Task 3.5 (guard) and Stage 4, Task 4.1 (look).
4. **Festive overlay at its edges** — the window ends at midnight Singapore time with the tab open; the user is in dark mode; the user prints; the administrator switches it off mid-session. Expected: the user's own look and mode return without a reload; print uses their own look in light. → Stage 4, Task 4.3.
5. **Money formatter given what the API really sends** — `null`, `''`, `'abc'`, `NaN`, `-0.001`, `1e12`. Expected: the missing-value dash for non-numbers, `SGD 0.00` for a negative that rounds to zero, no layout break for the large value. → Stage 2, Task 2.15.

## How the work is run

Roles are fixed by the user's team rules.

| Who | Does |
|---|---|
| Lead (Claude Fable 5.2) | Writes each task's brief from this plan, reads what comes back, runs the gates and the harness, makes few-line fixes, commits, reports to the user |
| GPT-6.3 Astra (`delegate_task`, role `implementation`) | Implements one task at a time, tests first, stages its files, reports |
| Gemini 4 Neon, extra high | Second opinion at the end of each stage: findings only, no edits |
| Claude Opus 5.5 | `DESIGN_SYSTEM.md` and `AGENTS.md` text when a stage changes what they describe |

A task's brief carries: the task text from the stage file, this file's Global Constraints, the paths of the spec and appendices, and the report format (files changed, tests added, commands run with their output, anything found and not fixed).

### Gates

Per task, by the implementer: the task's own `npx vitest run <files>`.

Per stage, by the lead, in this order: `npm run visual -- stop` (never build with the fixture server up), `npm run lint`, `npx tsc --noEmit`, `npm test`, `npm run build`. All four must pass with no new warning.

### End-to-end proof

Proof images and logs live outside Git in
`/Users/eliyazar/.t3/scratch/2026-12-15-access-this-repo-https-github-6ccc5054/proof/` (referred to as `$PROOF`). Each capture run gets its own directory, named in the stage file.

```bash
export VISUAL_OUTPUT="$PROOF/<run-name>"
npm run visual -- start
npm run visual -- capture                      # full matrix: every screen × theme × light,dark × 320,375,768,1024,1440,1920
npm run visual -- compare "$PROOF/<before>" "$PROOF/<after>" --threshold 0
npm run visual -- stop
```

- Stage 0 left a 516-image baseline of `925428aa` in `$PROOF` (every screen in the default palette, both modes, six widths; the picker in all 12 palettes). It was repeated by the lead on 16 Dec: 40 pairs, 0 changed pixels. It is a sample, so stage 1 takes its own full-matrix before and after (4,464 images each, about 75 minutes a run).
- The harness commit is `01a7106a`. It adds one product-file change: `src/app/(dashboard)/pre-open/layout.tsx` skips its schema probe only when `NODE_ENV === 'development'` and `FLEETOPS_VISUAL_FIXTURES === '1'`.
- A capture's `index.md` lists, per shot, page overflow in px, axe violations, contrast findings and console errors. A stage is not done while any of those is worse than in its "before" run.
- The harness serves fixtures: API responses, preference storage and Socket.IO are local fakes. Saving a theme to the real server and reading it back after sign-in is checked once per stage that touches it (stages 3 and 4) by the lead with the Playwright e2e fixture in `tests/e2e/fixtures.ts`, which needs `E2E_EMAIL` and `E2E_PASSWORD` from the user. If they are not available, the lead says so in the stage report; it is not silently skipped.

### Commits

One commit per task, made by the lead after the task's tests pass, with the message given in the task. Format `<type>: <description>`, no attribution trailer (the user's git rule). No push, no cherry-pick to `origin`, no rebase onto a moved `uat/main` without the user's word. Before any push the user sees the stage's before/after images.

### PROD

PROD (`origin/main`) is a later, separate port per stage on the user's word. Kit changes cherry-pick; sweeps are re-run on PROD's own tree because its file list differs; the guard tests are hard bans, so PROD's tree must be clean before a stage lands there. Nothing in these files targets `origin`.
