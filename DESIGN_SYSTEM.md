# FleetOps — Design System & UI Guide

The visual + interaction standard for FleetOps. Binding for designers, developers, and AI
agents. Source of truth for tokens: `src/app/globals.css`. Reject template UI; build with intent.

_Last updated: 2026-09-11_

## 1. Design Direction

Warm, operational, "control-room" feel — **gold-on-charcoal over a cream canvas**, not the
generic gray-on-white SaaS dashboard. Dense data surfaces (tables, slot boards, dashboards) stay
legible through scale contrast, warm borders, and a single decisive accent (gold).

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
| `--color-charcoal` | `#1C1C1E` | headings, sidebar, dark bands |
| `--color-cream` / `--color-surface` | `#F5F0EB` | page background |
| `--color-surface-raised` | `#FFFFFF` | cards |
| `--color-warm-border` | `#E8E0D8` | borders, dividers |
| `--color-muted-bg` | `#FCFAF7` | card hover, alt row |
| `--color-success` | `#15803D` | ok / completed |
| `--color-warning` | `#92400E` | caution / pending |
| `--color-danger` | `#DC2626` | alert / overdue / reject |

Neutrals `--color-neutral-50…900` blend warm (cream/border) into cool slate for body text.
A parallel `--color-gb-*` brand set mirrors these for the marketing/brand layer.

Caption/body neutrals use `--color-neutral-500` (`#404E63`) and `--color-neutral-600`
(`#39465A`). Together with accessible gold, these meet ≥7:1 on white, cream, muted and
subtle gold surfaces. Legacy muted-text aliases follow the same caption color.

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

## 3. Typography

Five tiers, no free-floating sizes. Dense surfaces get two sanctioned tiers below `text-xs`:
`text-2xs` (11px — badge text, eyebrow captions) and `text-3xs` (10px — chips, table
micro-labels; the absolute floor). Letter-spacing utilities from tokens:
`--tracking-eyebrow` (`0.25em`, eyebrow tags/brand), `--tracking-label` (`0.08em`, form labels /
table headers). Authenticated operational headings use the existing sans font; the display
font is retained for brand marks, not page or queue titles. Body uses the existing sans. Minimum chart text is
clamped (`CHART_TEXT_MIN`). Don't introduce `text-[13px]`-style one-offs — every size goes
through a `--text-*` token.

## 4. Spacing

Stay on the rhythm — card padding `p-5`, section gaps via grid `gap-3`/`gap-4`. Avoid off-grid
values (`gap-2.5`, `px-3.5`). Dense tables use tighter row padding but keep column rhythm.

## 5. Buttons

Primary = gold (`bg-[var(--color-primary)]` + `hover:bg-[var(--color-primary-dark)]`, black
text). Secondary = white with warm border. Every interactive control carries the `.interactive`
class for consistent hover/focus/active + `focus-visible` ring. Disabled = `opacity-50` +
`cursor-not-allowed`. Always set `type="button"` on non-submit buttons.

## 6. Card / Panel Pattern

`.card` shell = 16px radius + `border border-[var(--color-warm-border)] bg-white`. The 16px
card radius is `rounded-lg` (canonical) — `rounded-2xl` is a legacy alias of the same 1rem;
prefer `rounded-lg` in new code. `rounded-xl` maps to 24px and is reserved for hero surfaces,
never ordinary panels. Bare `rounded` (4px) is off the 8/12/16/24 ladder — banned in new code;
use `rounded-sm`. Prefer the `.card` class itself over hand-rolling these properties. Dark header bands
use `bg-[var(--color-band-bg)]` with a gold bottom accent (`border-b-[3px]`) and an eyebrow label
(`tracking-eyebrow`, gold) above an `h2` title. Command Center slot panels follow this exactly.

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

Sidebar and application header are charcoal with pale navigation text, quiet charcoal-light
hover fills, a small gold active marker, and visible gold keyboard focus. Page titles stay on
the cream canvas. Existing primary section/group headings may opt into `.control-room-band`:
charcoal, white title, neutral-300 supporting text, and a 3px gold bottom accent. Do not invent
extra section labels or darken every nested card.

Within the dashboard, `--gbcr-table-header-*` resolves to muted background, neutral-600 text
and warm borders, including sticky columns. `--color-band-*` resolves to charcoal, white and
neutral-300. Cards remain white, 16px, with neutral hover and the existing elevation tokens.
Shared Button/Input/Select/TablePager styling uses scoped presentation hooks: 12px controls,
neutral secondary hover, and mobile pager touch targets. Other consumers retain their defaults.

## 8. Detail / Form Pages

Gold-accented header band, sectioned body, `Field` label wrapper for inputs. Don't add fields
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

1. No hardcoded hex — use tokens.
2. No gold as a large fill or body color.
3. No off-grid spacing (`gap-2.5`, `px-3.5`, `text-[13px]`).
4. No default Tailwind/template card grids with uniform emphasis and no hierarchy.
5. No inline status colors — go through `StatusBadge` + tone map.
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
