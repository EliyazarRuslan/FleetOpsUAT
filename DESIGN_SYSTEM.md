# FleetOps — Design System & UI Guide

The visual + interaction standard for FleetOps. Binding for designers, developers, and AI
agents. Source of truth for tokens: `src/app/globals.css`. Reject template UI; build with intent.

_Last updated: 2026-11-03_

## 1. Design Direction

Full-width operations workspace: charcoal sidebar, light utility header and a warm cream
canvas. Give operational tables the full content width. Use one white work surface with
quiet time-slot groups, a light editorial summary band and compact lane shortcuts. Gold
marks primary actions and active views. Integrate attention filters above the jobs instead
of reserving a right-hand column.

## 2. Color Tokens

All defined as CSS variables in `globals.css`. **Never hardcode hex** — reference the token.

| Token | Value | Use |
|-------|-------|-----|
| `--color-primary` | `#F5A623` | gold — primary action, active nav, brand |
| `--color-primary-light` | `#F6B243` | gradient top |
| `--color-primary-dark` / `-hover` | `#D48E1A` | hover / active |
| `--color-primary-50` | `#FAF7F4` | pill / badge background |
| `--color-primary-100` | `#FDEBC2` | subtle gold fill |
| `--color-primary-accessible` | `#684300` | gold text/icon on light bg (≥7:1) |
| `--color-ink` | `#1C1C1E` | heading/body **text** (`text-ink`) — flips light in dark mode |
| `--color-charcoal` | `#1C1C1E` | dark **surfaces**: sidebar, `bg-charcoal` tiles, dark bands, TV mode |
| `--color-cream` / `--color-surface` | `#F5F0EB` | page background |
| `--color-surface-raised` | `#FFFFFF` | cards |
| `--color-warm-border` | `#E8E0D8` | borders, dividers |
| `--color-muted-bg` | `#FCFAF7` | card hover, alt row |
| `--color-success` | `#15803D` | ok / completed |
| `--color-warning` | `#92400E` | caution / pending |
| `--color-danger` | `#DC2626` | alert / overdue / reject (fills only; text uses `--status-danger-fg`) |

Neutrals `--color-neutral-50…900` blend warm (cream/border) into cool slate for body text.
A parallel `--color-gb-*` brand set mirrors these for the marketing/brand layer.

Caption/body neutrals use `--color-neutral-500` (`#404E63`) and `--color-neutral-600`
(`#39465A`). Together with accessible gold, these meet ≥7:1 on white, cream, muted and
subtle gold surfaces. Legacy muted-text aliases follow the same caption color.

### Text vs surface: `text-ink`, never `text-charcoal`

`--color-ink` is text; `--color-charcoal` is a surface. They share a value in light mode,
but in dark mode ink turns light while charcoal surfaces stay dark. In dashboard code use
`text-ink` (and `border-ink` / `ring-ink` / `outline-ink` for hover/focus states). Keep
`text-charcoal` only on a surface that never flips: an opaque gold/amber fill or the white
photo-lightbox button. `text-neutral-800/900` are banned for the same reason.
`bg-surface-raised` replaces `bg-white`; translucent light overlays use
`bg-surface-raised/NN`; `bg-white/10–20` stays for overlays on charcoal or colour fills.
Something that must stay white in every mode (switch knobs, the signature pad) uses
`bg-[var(--color-white)]`.

### Status colours go through `--status-*`

Status tints and status text never use raw Tailwind hues. Use
`bg-[var(--status-{tone}-bg)]`, `text-[var(--status-{tone}-fg)]` and
`border-[var(--status-{tone}-border)]` (tone: success / warning / danger / info; also
violet / indigo / teal for fg+bg). Hue meaning is fixed: red → danger, amber/yellow/orange →
warning, emerald/green → success, sky/blue → info. Saturated fills (`bg-red-500` dots, solid
buttons) and focus rings may stay raw.

### When to use gold
Primary CTA, the active nav item, key metric highlights, the dark band accent bar. **Not** for
large fills, body text, or decorative blocks — it loses signal. Gold text on light bg → use
`--color-primary-accessible` for contrast, and `--color-primary-accessible-hover` for
hover/pressed text. Bright gold belongs on charcoal or in fills/decorative accents;
never use white text on a bright-gold button. Keep pale warm borders for decorative
dividers; they are not sufficient as the only indicator of an interactive control.

Regression checks: `npx vitest run tests/design/color-contrast.test.ts` verifies the
shared text pairs at the WCAG enhanced 7:1 threshold. This does not certify every
rendered screen or state.

### Palettes (user theme)

Users pick one of 12 palettes from the top-bar theme picker (stored in
`fc_user_preferences` key `ui:theme`, applied as `<html data-palette="…">`).
Blocks live in `src/app/palettes.css`; ids in `src/lib/theme/palettes.ts`.
A palette overrides only the accent ramp (`--color-primary*`) and the canvas /
border tint (`--color-cream`, `--color-surface`, `--color-warm-border`,
`--color-muted-bg` and their neutral aliases). Charcoal sidebar, white cards,
text neutrals and every `--status-*` colour never change.

| Token | Use |
|---|---|
| `--color-on-primary` | Label text on an accent fill (primary Button). Charcoal for gold/amber/sky/rose, white otherwise. |
| `--color-primary-on-dark` | Accent used as **text on charcoal** (eyebrows in dark modal headers, sidebar tenant). Never use `--color-primary` as text. |

The Button `warning` variant is pinned to the static `--color-gb-gold` and never follows the palette.

Accent-as-text on light surfaces uses `--color-primary-accessible`, and on charcoal uses `--color-primary-on-dark`.

Adding a palette: add the id to `palettes.ts`, a block + `.palette-swatch`
rule to `palettes.css`, then run `npx vitest run tests/design/color-contrast.test.ts`
— it enforces parity and 7:1 / 4.5:1 contrast for every palette.

### Dark mode

Users choose **Light / Dark / System** in the same theme picker (stored with the palette in
`ui:theme` as `mode`). `ThemeProvider` resolves `system` with
`matchMedia('(prefers-color-scheme: dark)')`, follows OS changes while `system` is selected,
and sets `<html data-mode="dark">` before paint. The attribute is removed when the dashboard
unmounts, so login, `/m`, `/q` and public runner pages are always light.

Dark tokens live in `src/app/dark.css`, imported **after** `palettes.css`
(`:root[data-mode="dark"]` and `:root[data-palette=…]` have equal specificity; source order
wins). It overrides:

| Token | Dark value | Notes |
|---|---|---|
| `--color-cream` / `--color-surface` / `--color-neutral-100` | `#111214` | canvas (palette canvas tints do not apply in dark) |
| `--color-surface-raised` | `#1A1B1E` | cards, inputs, menus |
| `--color-muted-bg` / `--color-neutral-50` | `#222327` | hover, alt rows, table headers |
| `--color-warm-border` / `--color-neutral-200` | `#33353A` | borders, dividers |
| `--color-ink` | `#ECEAE6` | text |
| `--color-neutral-500` / `-600` / `-700` | `#B4BAC3` / `#C9CDD3` / `#D5D9DE` | caption / body / strong text |
| `--color-primary-accessible` | `var(--color-primary-on-dark)` | accent text, per palette |
| `--color-primary-50` / `-100` | `color-mix` 14% / 24% of the accent into the card | decorative tints only |
| `--status-*-bg` / `-fg` / `-border` | deep tints / light tints / mid tints | same hues |
| `--shadow-card` / `-raised` / `-overlay` | darker, tighter shadows | borders carry separation |

Band, table-header, command-button and legacy `gb-*` text/surface aliases follow the same
values. **Unchanged in dark:** `--color-charcoal` and the `--color-sidebar*` tokens (the
sidebar at `#1C1C1E` sits a hair above the `#111214` canvas, so it stays distinct),
`--color-neutral-300/400` (they double as text on charcoal and are already legible),
`--color-on-primary`, `--color-primary-on-dark` and the accent fill ramp (per palette).
Charts use `CHART.*` tokens from `chart-tokens.ts`; `CHART.charcoal` resolves to ink.
Categorical series colours (`CAT_PALETTE`) are not re-tuned for dark.

### Dark-mode companions (inverse, overlay, caution, solids)

| Token | Light | Dark | Use |
|---|---|---|---|
| `--color-inverse` / `-hover` / `--color-on-inverse` | `#1C1C1E` / `#334155` / `#FFFFFF` | `#ECEAE6` / `#D5D9DE` / `#111214` | selected chips/tabs/toggles, solid charcoal buttons (`bg-inverse text-on-inverse`) |
| `--color-surface-overlay` / `--color-overlay-ring` | `#FFFFFF` / 4% black | `#26282C` / `#3A3D44` | menus, popovers, dialogs |
| `--status-caution-{bg,fg,border}` | orange-100 / 800 / 200 | `#3A1E0C` / `#FDBA74` / `#7A3A14` | orange severity between warning and danger |
| `--status-{success,info}-solid` | `#047857` / `#1D4ED8` | unchanged | fills that carry white text |
| `--chart-cat-1…6` | CAT_PALETTE hex | slots 2/4/6 → blue/violet/pink-400 | categorical chart series |

Keep `bg-charcoal` only for the sidebar, TV mode, avatars, logo/icon tiles, dark bands and
table header rows. Fixed-white panels with text inside add `.light-surface`. `dark.css` is
screen-only and unlayered; put rules that utilities should beat in `@layer components`.

### Guard tests

- `tests/design/color-contrast.test.ts` parses `dark.css`: ink and neutral-500/600/700 on
  dark canvas, card and muted surfaces ≥ 7:1; every palette's `--color-primary-on-dark` on
  dark card and canvas ≥ 7:1 (muted ≥ 4.5:1); every `--status-*-fg` on its dark `-bg` and on
  dark cards ≥ 4.5:1. `color-mix` values are not parsed, so they may only drive decorative
  fills.
- `tests/design/dark-mode-guards.test.ts` scans `src/app/(dashboard)` and `src/components`
  (excluding `mobile/` and `runner/`). It rejects `text-charcoal`, `text-neutral-800/900`,
  state-variant `border/ring/outline-charcoal`, opaque `bg-white`, light `bg-white/50+`,
  raw status pastels, raw status text and borders, and arbitrary hex classes.

## 3. Typography

Five tiers, no free-floating sizes. Dense surfaces get two sanctioned tiers below `text-xs`:
`text-2xs` (11px — badge text, eyebrow captions) and `text-3xs` (10px — chips, table
micro-labels; the absolute floor). Letter-spacing utilities from tokens:
`--tracking-eyebrow` (`0.25em`, eyebrow tags/brand), `--tracking-label` (`0.08em`, form labels /
table headers). Desktop and mobile web use self-hosted Inter Tight for headings, body and
controls; the display-font alias also resolves to Inter Tight. JetBrains Mono remains for
technical readouts. Minimum chart text is
clamped (`CHART_TEXT_MIN`). Don't introduce `text-[13px]`-style one-offs — every size goes
through a `--text-*` token.

## 4. Spacing

Stay on the rhythm — card padding `p-5`, section gaps via grid `gap-3`/`gap-4`. Avoid off-grid
values (`gap-2.5`, `px-3.5`). Dense tables use tighter row padding but keep column rhythm.

## 5. Buttons

Primary = gold (`bg-[var(--color-primary)]` + `hover:bg-[var(--color-primary-dark)]`, black
text). Secondary = surface-raised with warm border. Every interactive control carries the `.interactive`
class for consistent hover/focus/active + `focus-visible` ring. Disabled = `opacity-50` +
`cursor-not-allowed`. Always set `type="button"` on non-submit buttons.

## 6. Card / Panel Pattern

`.card` shell = container radius (6px) + `border border-[var(--color-warm-border)] bg-surface-raised`.
Prefer the `.card` class itself over hand-rolling these properties.

### Radius ladder: 2 / 4 / 6 (adopted from UAT, 26 Oct 2026)

Crisp, subtly rounded corners. The semantic tokens in `globals.css` are the source of
truth; the Tailwind `rounded-*` scale maps onto them.

| Token | Value | Utility | Use |
|-------|-------|---------|-----|
| `--radius-control` | 4px | `rounded-md` | buttons, inputs, selects, tabs, menus/popovers, tooltips, toasts, alerts |
| `--radius-badge` | 4px | `rounded-sm` | status badges, count chips, filter chips, text pills |
| `--radius-container` | 6px | `rounded-lg` | cards, KPI tiles, panels, table wrappers, dialogs, drawers |
| `--radius-xs` | 2px | `rounded-xs` | thin progress / meter bars |

`rounded-xl`, `rounded-2xl` and `rounded-3xl` are legacy aliases of the container radius —
use `rounded-lg` in new code. `rounded-full` is only for genuinely circular things: avatars,
dots, switches, radios and round icon buttons — never on a text pill. Bare `rounded` is
banned. `.interactive:focus-visible` keeps an element's own radius, so circular controls stay
circular when focused. Markup strings (map icons, print CSS) use `var(--radius-sm)` or `4px`.

### Initials avatar

`ui/Avatar` (with `initialsOf` from `lib/format/person.ts`) is the one initials avatar,
including the top-bar account menu. Every person gets the same slate disc
(`--color-avatar-bg`, slate-700 `#334155`) with white initials (`--color-avatar-fg`, 10.4:1).
The token is pinned, not `var(--color-neutral-700)`, because neutral-700 flips light in dark
mode; `dark.css` never overrides it. No name-hashed colours, no gold ring. Section headers
use white surfaces, charcoal titles and warm dividers. Reserve charcoal for the sidebar, with a small gold marker for active views. Planner
controls stay light.

Elevation: exactly three shadow tokens — `--shadow-card` (resting surface, what `.card` uses),
`--shadow-raised` (hover / popover), `--shadow-overlay` (modals, drawers). No bespoke
`shadow-[...]` values.

## 7. Tables / List Pages

Header row: `label-th` cells, `tracking-label`, neutral bg. Mobile collapses to stacked cards
(see `ResponsiveTable`, `SlotTablePanel` mobile view). Expandable rows reveal a detail grid.
Loading → `SkeletonRow` shimmer.

### Authenticated Control Room scope

The dashboard layout opts into `.dashboard-theme`; login, public runner and `/m/*` field
surfaces retain their defaults. Do not move these overrides onto `:root` or `body`. The mobile
navigation drawer is a body-level portal and explicitly opts into both `.dashboard-theme` and
`.dashboard-shell`. Account menus and form/listbox portals remain light.

The sidebar is charcoal with pale navigation text, quiet charcoal-light hover fills and
a small gold active marker. The application header is white, with charcoal text, neutral
utility controls and a light account menu. Keep focus visible against each surface. Page titles stay on
the cream canvas. Existing primary section/group headings may opt into `.control-room-band`:
white, charcoal title, neutral-500 supporting text, and a warm bottom divider. Do not invent
extra section labels or darken every nested card.

Within the dashboard, `--gbcr-table-header-*` resolves to muted background, neutral-600 text
and warm borders, including sticky columns. `--color-band-*` resolves to white, charcoal and
neutral-500. Cards remain white, 6px (container radius), with neutral hover and the existing elevation tokens.
Shared Button/Input/Select/TablePager styling uses scoped presentation hooks: 4px (control radius) controls,
neutral secondary hover, and mobile pager touch targets. Other consumers retain their defaults.

## 8. Detail / Form Pages

Quiet header, sectioned body, `Field` label wrapper for inputs. Don't add fields
just because the DB has the column. Inputs need a programmatic label (`Field` visual label +
`aria-label` where not associated).

## 9. Status Badges

Use `StatusBadge` with a `tone` (neutral / success / warning / danger / info) + `size`. Map
domain status → tone centrally (`STATUS_TONE` / `STATUS_LABEL` constants), never inline color.

| Tone | Token | Example status |
|------|-------|----------------|
| success | `--color-success` | COMPLETED, APPROVED, AVAILABLE |
| warning | `--color-warning` | PENDING, ONGOING, ADDITIONAL_QUOTE |
| danger | `--color-danger` | REJECTED, BREAKDOWN, overdue |
| neutral | slate | DRAFT, UNKNOWN |

## 10. Mobile / Responsive

Breakpoints: 320 / 375 / 768 / 1024 / 1440. Tables → cards under `md`. Touch targets ≥ 36–44px
(mobile selects use `h-9`). No horizontal page scroll; wide content scrolls inside its own
container. Offline state shown via `OfflineBanner`.

## 11. Iconography

Inline SVG (stroke icons, `strokeWidth` 2–2.5) sized with `size-*`. `leaflet` for maps,
`recharts` for charts (themed via `chart-tokens.ts`). Keep icon weight consistent within a view.

## 12. What NOT to Do

1. No hardcoded hex — use tokens. No `text-charcoal` for text (use `text-ink`), no `bg-white` for surfaces (use `bg-surface-raised`).
2. No gold as a large fill or body color.
3. No off-grid spacing (`gap-2.5`, `px-3.5`, `text-[13px]`).
4. No default Tailwind/template card grids with uniform emphasis and no hierarchy.
5. No inline status colors — go through `StatusBadge` + tone map, or the `--status-*` tokens.
6. No interactive `<div>` without keyboard handling / focusable affordance.
7. No custom modal where a labelled dialog pattern fits (give every dialog an accessible name).
8. No form field added just because a DB column exists.
9. No control without a programmatic label (`aria-label` / associated `<label>`).
10. No new font sizes outside the tokenized tiers (`text-3xs` … `text-2xl`).

## Shared page kit (UI cleanup, 2026-10)

Use these on every dashboard route instead of page-local versions.

| Need | Use |
|------|-----|
| Page frame | `ui/Page` (full width, one vertical rhythm) |
| Page title | `ui/PageHeader` — title = sidebar label, optional one-line description, right-aligned actions. No eyebrow. |
| Tabs | `ui/tabs` — one pill style; overflow collapses into "More"; active tab always inline |
| KPIs | `ui/StatCard`, `ui/stat/StatStrip` — neutral values; colour only a non-zero status; strip hides when all zero; no icons |
| Status pill | `ui/StatusBadge` + `lib/status/statusTone.ts` (the one status → tone map, sentence-case labels, never wraps) |
| Tables | `ui/table` — `PlateCell`, `TruncCell`, `TableGroupRow`, `RowActions` (one action + "⋮"), `visibleColumns`, `usePagedRows` (50/page) |
| Empty | `ui/EmptyState` (`compact` for one-line section/table empties) |
| Dates | `lib/format/date.ts` — `9 Oct 2026`, `9 Oct 2026, 16:29`, `October 2026`, `Updated 16:29` |
| People | `lib/format/person.ts` — display name first, username only as fallback |

Theme rules inside `.dashboard-theme`: 12px text floor (`text-2xs`/`text-3xs` resolve to 12px), one font family (display + mono resolve to the sans; IDs use tabular numerals), label classes are sentence case, bands and group rows are light (`.group-band`). Only the sidebar and top bar stay dark.

## Editorial summary and field-label refinement — 23 October 2026

Desktop summaries use one white surface with warm dividers, charcoal figures, a
slightly larger leading value and a short gold rule. Shared StatStrip and StatCard
preserve current filter selection, zero/loading behavior, semantic status colors
and sub-text. Command Center retains live slot capacity/count rules and URL-driven
lane filtering, with total/completed/CCE headline figures and native completion
progress above the lane metrics. The total visibly excludes cancelled jobs.
Header is light; sidebar remains charcoal.

Field names use neutral-600 at semibold weight through explicit field-label hooks
and canonical form labels. Keep entered values dark, placeholders muted and gold
reserved for actions and selected states. All presentation overrides are scoped
to dashboard-theme; CCR /m and public surfaces remain unchanged.

### Command Center layout and scrolling

The app shell stays fixed while main content scrolls. The jobs use a single full-width
white surface; no attention rail, reserved right column or independent alert scrolling.
Attention filters appear inline above search and jobs from 768px upward, with an initially
collapsed native disclosure on narrower screens. Both use the same existing toggle and
clear callbacks. Hide the strip when there are no items. Counts represent attention
categories and can overlap on one job. Lane shortcuts scroll to existing sections;
they are not new filtering tabs. Preserve every existing capacity edit permission and
full/over-capacity warning when using compact text-only readouts.

### Editorial summaries across FleetOps

The approved summary treatment is one white surface, fine warm dividers, charcoal
figures and almost no elevation. The lead figure is slightly larger than the
supporting metrics. Labels sit above values and useful context below them. A short
gold rule marks the leading metric; selected filters keep a restrained gold accent.
Decorative summary icons are omitted. Critical counts and status dots use their
readable semantic foreground tokens on white. StatusBadge keeps its semantic tones.

Explicit `signature-stats`, `signature-stat`, `signature-label`, `signature-value`
and `signature-detail` hooks cover shared and bespoke desktop metrics. Scoped
`--text-summary-lead` and `--text-summary-value` tokens express the hierarchy.
Interactive metrics retain native buttons/links, pressed states, visible focus
and their original callbacks. All shared overrides require `.dashboard-theme`.

Command Center uses the same light treatment with a quiet Daily operations caption
and a thin native completion bar. Completion remains completed/total with a
zero-total guard. Total jobs keeps its existing jump action. On narrow dashboard
screens completion wraps below total and CCEs. CCR `/m` is unchanged.

Page headers retain the warm divider and gold eyebrow marker. Tables, charts, forms,
detail panels and menus stay light. Do not infer summary roles from arbitrary
grid selectors or introduce decorative trends and invented data.
