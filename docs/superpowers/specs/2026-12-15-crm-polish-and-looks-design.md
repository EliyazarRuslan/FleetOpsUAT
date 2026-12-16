# CRM polish and full-look themes in FleetOps — Design

_Date: 2026-12-15 · Branch `feat/crm-ui-polish` off `uat/main` (925428aa) · Status: approved by the user on 16 Dec 2026_

## Intent

GBCR CRM received about 100 commits of UI polish between 6 Nov and 13 Dec 2026: cross-cutting
polish rules, seven full-look themes in light and dark, a new theme picker, and two special
looks. FleetOps took CRM's design system v2 in October and stopped there. This programme brings
FleetOps to the same level of finish, so the two Goldbell apps look and behave like siblings.

The two apps share no UI code (CRM is Vite + antd + Tailwind 3, FleetOps is Next 16 +
Tailwind 4 with its own kit). We port rules, recipes, assets and behaviour. We do not port
components.

## Decisions already made by the user (15 Dec 2026)

| Question | Decision |
|---|---|
| Scope | Everything: polish rules, full-look themes, special looks (Pixel quest, Year of the Goat, CNY lanterns) |
| The 12 accent palettes | Replaced by the looks. Each saved palette moves to the nearest look |
| A user who never picked a theme | Sees exactly what they see today |
| Where verification runs | This Mac, in the worktree (no cloud machine is linked) |
| Pixel quest mascot and win moment | Not ported. The look only |
| Year of the Goat | Opt-in: off until a user turns it on in the picker |
| Login page during CNY | Unchanged. Themes never leave the dashboard |
| Money on dashboard screens | `SGD 1,234.56`, as in CRM. Printed vouchers, PDFs and exports unchanged |

## Goals

1. Every dashboard screen follows the CRM polish rules (section "Stage 2").
2. Seven standard looks, each in light and dark, chosen from a stay-open picker with previews.
3. Two special looks: Pixel quest (a look) and Year of the Goat with CNY lanterns (a seasonal overlay).
4. Every look in both modes passes an automated contrast gate before it ships.
5. Each stage is proved end to end with the screenshot harness, not only by unit tests.

## Non-goals

- CRM's custom "Bloom" themes, compact density, and anything antd-specific.
- CRM fixes that belong to one CRM page (Sales Review, AR Ageing, quotes, lease products).
- The field app and public surfaces: `/m`, `/q`, `/r`, `/j`, `/v`, and the login page keep today's look.
- Business logic, permissions, workflows, exports, saved filters and sorts.
- Database schema changes. No migration script is part of this work.

## Anti-goals (a failure even if it works)

- A user on the default look sees a different look (colours, chrome, shape, fonts) before
  opening the picker. The stage 2 polish fixes are the intended exception: they change every
  look, the default included.
- A look ships with text, a focus ring or a disabled control below its contrast floor.
- A theme leaks onto the login page, the field app or a printed voucher.
- Switching look or mode moves layout, flashes, or loses unsaved input.
- Festive decoration covers data or a control, or animates under reduced motion.

## Constraints

- **Stricter contrast than CRM.** `tests/design/color-contrast.test.ts` holds body, caption and
  accent text at 7:1. CRM solves secondary text to 6.5:1, tertiary to 5.5:1 and accent text to
  5.2:1. FleetOps keeps 7:1: the solver targets are raised, so the six ported looks carry
  slightly stronger secondary text than their CRM originals. No existing gate is weakened.
- **Per-request CSP nonces.** Any inline script (the pre-paint script) carries the request nonce.
- **Self-hosted fonts only.** No Google Fonts request. Body stays Inter Tight (FleetOps does
  not host Inter and gains nothing from adding it).
- **Preferences live on the server.** `fc_user_preferences` key `ui:theme` stays the source of
  truth; `localStorage` is only a first-paint cache.
- **Sidebar is assumed dark today.** 192 uses of charcoal and sidebar tokens across 94 files
  mix two meanings: app chrome, and dark surfaces that must stay dark (TV mode, tiles, avatars).
  They have to be separated before a light-chrome look can exist.
- **UAT and PROD are separate, diverged branches** (`uat/main` and `origin/main`; UAT is 339
  commits ahead and 57 behind). Everything here is built and proved on `uat/main`. PROD is a
  later, separate port per stage, on the user's word. Kit changes cherry-pick; the sweeps are
  re-run on PROD's own tree, because its file list differs. Guard tests are hard bans, so
  each tree has to be clean before its stage lands there.
- **Other feature branches are in flight** on the same files. The branch is rebased onto
  `uat/main` before each push, and sweeps land in waves to keep conflicts small.

## Approaches considered

| | Approach | Trade-off |
|---|---|---|
| **A (chosen)** | CRM's own method: theme recipes → generated `--ds-*` tokens → FleetOps's existing `--color-*`, `--status-*`, `--shadow-*`, `--radius-*` names become aliases | Components stay untouched; one contrast gate covers every look; dark mode comes from the same recipe. Costs a generator and an alias layer |
| B | Hand-write each look as a block of today's variables, like `palettes.css` | Less machinery. 8 looks × 2 modes by hand, no contrast guarantee, drifts from CRM |
| C | Rewrite components onto `--ds-*` classes | Cleanest end state. About 1,000 files touched for no user-visible gain over A |

A was shown to the user on 15 Dec with "going with A unless you say otherwise"; no objection.

## Design

### 1. Token tier

- `src/lib/theme/color.ts`: the OKLCH engine (gamut mapping, WCAG contrast, the `reach()` solver).
- `src/lib/theme/recipes.ts`: the recipe model and the looks. Fields as in CRM: accent seed,
  neutral hue and chroma, chrome kind, radius (control / card), elevation, fonts, chart hues,
  row height, `special`, `desktopOnly`. One FleetOps addition: `header: 'chrome' | 'paper'`.
- `scripts/generate-theme-css.ts` writes `src/app/theme/themes.generated.css` and
  `src/lib/theme/previews.generated.ts`. Both are committed; a test fails when they are stale.
- `src/app/theme/aliases.css` points every existing FleetOps token at a `--ds-*` token.
  FleetOps-only tones (caution, violet, indigo, teal) are added to the generator with the same
  solver. Pinned tokens stay pinned: avatar, rank colours, fixed white.
- Scoping: the default look is the unattributed `:root`, as today, so surfaces outside the
  dashboard are untouched. Other looks are `html[data-theme='<id>']`; dark blocks sit inside
  `@media screen` so print always resolves light.

### 2. The looks

| id | Name | Source | Chrome (light mode) | Radius | Display font |
|---|---|---|---|---|---|
| `charcoal` (default) | Goldbell charcoal | **Pinned to today's exact values**, light and dark | Charcoal sidebar, white header | 6 / 8 | Inter Tight |
| `materialist` | Materialist brass | CRM recipe | Warm tinted | 6 / 10 | Fraunces (already hosted) |
| `vault` | Vault green | CRM recipe | Vault green | 8 / 10 | Inter Tight |
| `pink` | Blush pink | CRM recipe | Blush tinted, pill controls | 8 / 14 | Inter Tight |
| `flint` | Flint ink | CRM recipe | Desk with hairline, 40px rows | 3 / 4 | Inter Tight |
| `mineral` | Mineral teal | CRM recipe | Paper | 6 / 8 | Inter Tight |
| `plum` | Dusk plum | CRM recipe | Aubergine | 8 / 12 | Inter Tight |
| `pixel` (special, desktop only) | Pixel quest | CRM recipe | Pale sky with pixel clouds | 0 / 0 | Jersey 20 |

The default look is not generated. Its `--ds-*` values are today's hex values from
`globals.css` and `dark.css`, which is what makes "nothing changes" provable by screenshot
diff. It takes the slot CRM gives its own generated "Goldbell charcoal". It still goes through
the contrast gate.

Per-look signatures beyond tokens, as in CRM: Materialist brass hairlines under the header and
table header; Vault accent waterline under the header; Flint without the sidebar brand glow in
light mode; Pink pill buttons, segments and badges.

### 3. Chrome

Sidebar and top bar read `--ds-chrome-*` (background, four text tiers, border, hover, active
fill, active text, mark, focus). The default look sets `header: 'paper'`, which keeps the
white header beside the charcoal sidebar; every other look uses one chrome for both, as in
CRM. `--color-charcoal` remains a pinned dark surface for TV mode, tiles and avatars. The 192
uses are audited one by one into "chrome" or "stays dark".

### 4. Saved choices

`ui:theme` changes shape from `{ palette, mode }` to `{ theme, mode, festive? }`. The parser
accepts both shapes for good, and maps old ids on read:

| Saved palette | Look |
|---|---|
| paper-gold, graphite, midnight-navy | charcoal |
| copper-sand, sunset-amber | materialist |
| teal-slate, clear-sky | mineral |
| royal-indigo | plum |
| ruby-wine, rose-gold | pink |
| sage-olive, deep-forest | vault |

This follows CRM's own retired-id map. Nothing is rewritten in the database until the user
next changes their theme. An older build that meets the new shape falls back to the default
look, so UAT and PROD can be on different stages and a rollback is harmless.

### 5. Runtime behaviour

- **First paint.** A nonce-carrying inline script in the dashboard layout reads a
  `localStorage` cache and stamps `data-theme`, `data-mode` and `data-chrome` before paint.
  The server preference then confirms or corrects it.
- **Light ↔ dark.** Transitions are frozen for two frames, so text never flips before its surface.
- **Look ↔ look in the same mode.** A 160 ms cross-fade of the main content only; none under
  reduced motion, during keyboard cycling, on boot or on print.
- **Other tabs** follow through the `storage` event on the cache key.
- **Arrow-key cycling** in the picker coalesces to one save when the choice settles or the
  picker closes.
- **Desktop only.** Pixel quest is not offered on touch-first devices; a saved choice falls
  back to the default look there without being overwritten.
- **Print** forces light.

### 6. Theme picker

Replaces the content of today's top-bar popover (`src/components/layout/topbar/ThemePicker.tsx`).

```
┌ Appearance and theme ──────────────────────┐
│ Chinese New Year 2027        [Off] [On]    │  only inside the festive window
│ Appearance              [☀ Light][☾ Dark][▭ System]
│ Theme                                       │
│  ▢ Goldbell   ▢ Materialist ▢ Vault  ▢ Blush │  mini-page tiles generated
│  ▢ Flint      ▢ Mineral     ▢ Dusk          │  from the recipes
│ Special                                     │
│  ▢ Pixel quest                              │
└─────────────────────────────────────────────┘
```

Stay-open, non-modal dialog. Native radios laid invisibly over each tile, one Tab stop for
all looks, arrows move across Standard and Special. Selection is an ink outline and a check,
never the accent. Esc, the trigger, Tab-out or an outside click closes it. The "Reset to
Paper gold" footer goes.

### 7. Special looks

**Pixel quest.** The look only: the recipe, the stylesheet ported onto FleetOps kit selectors
(notched 2px buttons, square 2px inputs with unchanged geometry, hard pixel shadows, cloud
chrome on header and sidebar), and the assets with their licence (Jersey 20, SIL OFL 1.1,
downloaded only while the look is on; the cloud images are CRM's own artwork). Pixel lettering
on headings, buttons, navigation, tabs and labels at 12px and up; table data, inputs, money,
KPI figures and statuses stay in Inter Tight. The Goldie mascot and the win moment are not
ported (user decision), so nothing is wired into job or approval screens.

**Year of the Goat and CNY lanterns.** A seasonal overlay, not a look: it never overwrites the
saved theme. Available from 20 Jan to 20 Feb 2027 Singapore time, and **opt-in** (user
decision): it is off until a user turns it on in the picker, so nobody on dark mode is moved
to light unasked. While a user has it on, it replaces their look with one festive token set
(one more entry in the contrast matrix, not a variant of each look) in light mode; their own
look and mode return when they turn it off or the window ends, and they print in their own
look.

What it dresses, inside the dashboard only: lacquer chrome with lattice, gold hairlines, ruyi
card corners, a lantern pair in the header, a selection lantern on the active sidebar item
and the active tab, the goat on empty states. Not ported: the login page hero (user
decision), and the red-envelope moment, which in CRM hangs on the same record events as the
win moment (my call, following the mascot decision). Fonts (Cormorant Garamond 600, Ma Shan
Zheng subset, both SIL OFL 1.1) load only while it is on.

- The user's choice is the `festive` field of `ui:theme` (`off` by default, `on`).
- One administrator kill switch: a new enum key `theme.cny_2027` (`available | off`) in the
  existing `fc_app_settings` registry (`src/server/appSettings.ts`), with a control in
  Settings → System. `off` removes the option for everyone. Where that table is absent, the
  option is available.
- This is the one part that is not presentation only: one read endpoint for the policy and
  one registry key. No schema change.

### 8. Gates added

| Gate | Checks |
|---|---|
| Contrast matrix | Every look × mode: text tiers 7:1; disabled text 4.5:1 and still quieter than caption text; on-accent 4.5:1; focus ring 3:1 on surfaces and on chrome; chrome text 7:1 / 4.5:1; status text on status tint 4.5:1; white on status solids 4.5:1; chart series 3:1; off-switch track 3:1 |
| Generator freshness | Generated CSS and previews equal the generator's output |
| No undefined token | Every `var(--ds-*)` in `src` exists |
| No faded disabled control | No `disabled:opacity-*` class and no `:disabled` rule with opacity below 1 |
| Print safety | Every dark block sits inside `@media screen` |
| Colour literals | No colour literal in CSS or TSX outside the token files |
| Existing gates | `color-contrast.test.ts` and `dark-mode-guards.test.ts` are extended to every look, not loosened |

## Stages

Each stage is its own set of commits on `feat/crm-ui-polish`, verified with the stage 0
harness, and goes to UAT and then PROD only on the user's word.

| Stage | What | Accepted when |
|---|---|---|
| 0 | Verification harness (done, commit 01a7106a): start and stop services, drive the picker as a user, screenshot matrix (screens × looks × modes × 320–1920), before/after pixel diff, overflow and axe checks | Two captures of the same commit are identical; documented in AGENTS |
| 1 | Token tier and aliases under today's look; the 12 palettes still work | Pixel diff against the stage 0 capture of 925428aa is zero on every screen, palette, mode and width |
| 2 | Polish sweep (below). Changes the default look on purpose | Each rule has a guard test; the matrix shows no page overflow and no new axe finding; the user sees before/after images of each wave before it goes to UAT |
| 3 | Chrome split, six generated looks, picker, saved-choice migration, runtime behaviour | Contrast gate green for all looks with no exemption; default look pixel-identical to a capture taken after stage 2, apart from a written list of values the gate forced to change (for example an off-switch track below 3:1); picker driven end to end by keyboard and mouse; a saved palette opens on its mapped look |
| 4 | Pixel quest look, then Year of the Goat and lanterns | Same gates; reduced-motion run shows no animation; decoration never overlaps a control in the matrix; with the overlay off the dashboard is pixel-identical to stage 3 |

## Stage 2: the polish rules

CRM now follows 32 cross-cutting rules. FleetOps meets one in full (the required mark sits
after the label). The rest are met in part or not at all. The full catalogue, with the CRM
source and the FleetOps offenders file by file, is in the research report
`crm-polish-rules.md`; it becomes an appendix of the implementation plan. Scope is the
dashboard: `src/app/(dashboard)` and `src/components`, without `mobile/` and `runner/`.

The work runs shared kit first, because one kit change fixes dozens of screens, then sweeps.

| Wave | Rule (CRM numbers) | FleetOps today | Change | Guard |
|---|---|---|---|---|
| 1 | **Disabled controls** keep opacity 1, a neutral fill and ink at 4.5:1, quieter than caption text | `disabled:opacity-*` in 64 files; `Button`, `Select`, `RowActions` disabled ink at 1.5–2.6:1 | Disabled fill and ink tokens; kit controls first, then the sweep | Contrast test; source ban on faded disabled states |
| 1 | **Read-only and disabled fields** wear one locked shell: full-contrast value, muted fill, 14px lock in a fixed right slot, no chevron | No lock; disabled `Select` keeps chevron and pale text; `RecordField` 36px | One locked presentation in `Input`, `Select`, `textarea`, `RecordField`, 40px | Kit unit tests |
| 1 | **Focus ring** 2px, 3:1 on every surface and on chrome, one ring per composite control | Ring uses the accent (2.03:1 on white) with a hard-coded white offset; 25 page files copy it | Focus token; kit, then sweep | Contrast test; source ban on the old ring classes |
| 1 | **Text contrast**: no visible text below its tier | `text-neutral-400` (2.56:1 on white) on visible text in about 128 files and on placeholders in 14 | Move visible text and placeholders to the caption tier; decorative icons and dashes stay | Source guard; runtime contrast audit in the harness |
| 2 | **Casing**: no uppercase and no widened tracking on labels, headers, eyebrows, nav groups or buttons; tiny badges only | `.section-title` in `flat/primitives.css` re-enables uppercase; 29 page files hard-code it | Remove; allowlist for number plates and tiny badges | Source guard with allowlist |
| 2 | **Type**: one page-title rule (22/28, 600); no stray tiers | Three pages with their own H1 size; `RecordHeader` dialog `text-3xl`; `PageHeader` description `text-base` | Bring onto the tiers | Source guard on H1 classes |
| 2 | **Reduced motion** stops animations as well as transitions; hover motion only where hover exists | Only transitions are zeroed, and only inside the dashboard theme; toasts, skeletons and entrance animations still run | One global rule | CSS test |
| 3 | **Dialogs** never taller than the viewport: header and footer stay, the body scrolls, 4px room for focus rings; close target 36px, 44px on touch | Phone sheets have no height cap; body lacks `min-h-0` and overscroll containment; close button 28px | `Dialog`, `ConfirmDialog`, `modal` | `Dialog.test.tsx`; harness run at 568×320 |
| 4 | **Tables**: IDs never break, long names wrap or truncate with the full text on keyboard focus and wrapped on touch; sticky header not clipped; totals on one line; paging returns to the table top and states a capped total honestly | `TruncCell` uses a native `title` only; `ResponsiveTable` wraps its sticky header in `overflow-hidden`; `Pagination` fades when disabled and never says "1,000+" | `ui/table`, `ResponsiveTable`, `Pagination` | Unit tests; harness check of sticky header |
| 4 | **KPI strips**: a skeleton while loading, never a dash or a false 0; `aria-busy`; large money compacts only when it does not fit, with the exact amount one keypress or tap away | `StatCard` shows "—" at 1.48:1 while loading; no compaction | `StatCard`, `StatStrip` | Unit tests |
| 4 | **Phone lists** are bounded: related lists page at 5 cards, boards cap at 50 | `ResponsiveTable` renders every row as a card | Paging inside `ResponsiveTable` cards | Unit test; page-height check in the harness |
| 5 | **Page and record headers**: titles wrap instead of clipping, record IDs stay whole, no jump when data arrives (24px at most), sticky action bars opaque | `PageHeader` truncates the H1; `SaveBar` is translucent | `PageHeader`, `RecordHeader`, `SaveBar` | Source guard; layout-shift check in the harness |
| 5 | **Toolbars** reflow against their own width, not the window's, so an open sidebar or assistant panel never clips a button; filter placeholders read as values; search and its neighbours share a height | No container-query toolbar; placeholders at 2.56:1; `SearchInput` 32px with a 24px clear button | A shared toolbar container rule; `SearchInput` at 40px | Harness: no clipped control at 1024–1440 with the sidebar and the assistant open |
| 5 | **Top bar and sidebar**: breadcrumb and search size to the header's own width; the active nav item is scrolled into view and its section opens on route change; active and inactive labels share a weight | Static "FleetOps / title"; no auto-open or scroll; active label turns semibold | `TopBar`, `NavItems`, `NavItemLink` | Kit tests |
| 5 | **Touch**: 44px targets, `touch-action: manipulation`, 16px text in every phone input including custom select triggers, focused fields clear any fixed bottom bar | Native inputs are 16px; custom `Select` triggers are not; many 24–36px phone buttons | Kit sizes on coarse pointers | Harness target-size check at 375 |
| 6 | **Formatters**: money as `SGD 1,234.56` on dashboard screens, no `S$`; no "-0.00"; one missing-value dash; sentinel dates (1900-01-01) show as "—"; raw codes read as words | `fmtMoney` writes `$` and can print "-$0.00"; `S$` in 15 files; `formatCurrency` falls back to "-"; no sentinel guard; camelCase codes not split | `lib/format/*`, `lib/status/statusTone.ts`, then the page sweep | Unit tests |
| 7 | **Errors own their region**: a failed load replaces the table (no headers, no "nothing here" beside the error) and always offers Retry; exports say when they are capped | 15 pages show an alert above an empty table; one report body has no Retry | Onto `QueryState` / `ErrorState` | Harness states run: loading, empty, error, retry |
| 7 | **Report order**: header, KPI strip, 16px, filters, content | `reports/[key]` puts the date range before the KPIs | Reorder | Harness check |

Three CRM rules are deliberately not carried over as rules, because they describe CRM
components FleetOps does not have: the settings-editor template contract, the record "one
Back" chain (FleetOps has no duplicate Back today), and the decision value repeated under a
record number on tablets. They can follow later if a screen needs them.

Stage 2 lands in the order of the waves. Each wave is one or more commits and can go to UAT
on its own.

## Left to the builder

- File layout inside `src/lib/theme/` and `src/app/theme/`, and how the generator is wired into `package.json`.
- Whether `--ds-row-height` is applied through the shared table kit or left unused where a table sets its own density.
- The exact mini-page tile markup, provided it is generated from recipe tokens.
- Tailwind 4 detail: confirming `/opacity` utilities still work when a `@theme` colour is a `var()` chain, and the fix if not.

## Open questions

None. The four product questions were answered on 15 Dec 2026 and are recorded in the decisions table above.
