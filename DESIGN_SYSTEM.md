# FleetOps — Design System & UI Guide

The visual + interaction standard for FleetOps. Binding for designers, developers, and AI
agents. Token values: `src/lib/theme` (generated into `src/app/theme/themes.generated.css`);
names: `src/app/globals.css`. Reject template UI; build with intent.

_Last updated: 2026-12-17_

Field and public routes (`/m`, `/q`, `/r`, `/j`, `/v`, login) keep the legacy look. Every
polish rule below is scoped to the dashboard (`.dashboard-theme`, or
`body:has(.dashboard-theme)` for body-level portals) unless it says otherwise.

## 1. Design Direction

Full-width operations workspace: charcoal sidebar, light utility header and a warm cream
canvas. Give operational tables the full content width. Use one white work surface with
quiet time-slot groups, a light editorial summary band and compact lane shortcuts. Gold
marks primary actions and active views. Integrate attention filters above the jobs instead
of reserving a right-hand column.

## 2. Color Tokens

Defined as CSS variables in `globals.css` `@theme`, each an alias of a generated `--ds-*`
token (see "Token flow"). Values below are the default look (charcoal, light). **Never
hardcode hex** — reference the token.

| Token | Value | Use |
|-------|-------|-----|
| `--color-primary` | `#F5A623` | gold — primary action, active nav, brand |
| `--color-primary-light` | `#F6B243` | gradient top |
| `--color-primary-dark` / `-hover` | `#D48E1A` | hover / active |
| `--color-primary-50` | `#FAF7F4` | pill / badge background |
| `--color-primary-100` | `#FDEBC2` | subtle gold fill |
| `--color-primary-accessible` | `#684300` | gold text/icon on light bg (≥7:1) |
| `--color-ink` | `#1C1C1E` | heading/body **text** (`text-ink`) — flips light in dark mode |
| `--color-charcoal` | `#1C1C1E` | fixed dark surfaces including `bg-charcoal` tiles, dark bands and TV mode. The sidebar uses chrome tokens |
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

### Looks (user theme)

Users pick one of seven looks and Light / Dark / System from the top-bar theme picker. The
choice is stored in `fc_user_preferences` key `ui:theme` as `{ theme, mode }` (an optional
`festive` field is reserved for stage 4). Ids, labels and picker order live in `THEME_IDS` /
`THEMES` in `src/lib/theme/recipes.ts`:

| Id | Label | Notes |
|---|---|---|
| `charcoal` | Goldbell charcoal | Default. Same as today: values pinned in `pinned.ts`, light and dark |
| `materialist` | Materialist brass | Warm stone chrome, brass accent, Fraunces titles |
| `vault` | Vault green | Dark green chrome, sage ivory paper |
| `pink` | Blush pink | Blush chrome, pill shapes, 14px cards |
| `flint` | Flint ink | Stone desk chrome with divider, 3/4px corners, 40px rows |
| `mineral` | Mineral teal | Paper chrome, petrol-teal accent |
| `plum` | Dusk plum | Aubergine chrome, alabaster paper |

The six non-default looks are generated from `THEME_RECIPES` (accent, neutral hue, chrome,
radius, elevation, display font, chart hues, row height) by `resolveTheme()` in
`resolve.ts`. A stored value that fails `themeSchema` reads as the default
(`parseTheme` / `parseStoredTheme` in `theme.ts`). A saved legacy palette
(`{ palette, mode }`) is mapped on read through `PALETTE_TO_THEME` and rewritten only when
the user next picks; the API rejects the old shape on write. `THEMES` entries may carry
`desktopOnly` (falls back to charcoal on touch-first devices without overwriting the saved
choice) and `special` (shown under a "Special" label); no current look sets either.

Label text on an accent fill uses `--color-on-primary` (charcoal on gold, resolved per
look). The Button `warning` variant is pinned to the static `--color-gb-gold` and never
follows the look. Status hues keep their meaning in every look.

### Attributes and scope

The look is stamped on `<html>` so body-level portals inherit it:

| Attribute | Value |
|---|---|
| `data-theme` | the look id; **absent for charcoal** |
| `data-mode` | `"dark"` in dark; absent in light (`system` is resolved before stamping) |
| `data-chrome` | `"light"` or `"dark"`, always set inside the dashboard (`themeChrome()`). Dark for charcoal, Vault, Plum and every look in dark mode |

`applyLook` / `clearLook` (`src/lib/theme/dom.ts`) are the only writers. Reading or
selecting `data-theme` / `data-palette` is limited to `src/lib/theme`, `src/app/theme` and
`src/components/providers` (gate). The dashboard layout removes all three attributes on
unmount, so login, change-password and the field and public routes (`/m`, `/q`, `/r`, `/j`,
`/v`) never carry a look; their legacy control rules sit under
`body:not(:has(.dashboard-theme))` in `globals.css`. The guide (`/guide`) applies **mode
only** (`ThemeProvider modeOnly`, `useCachedTheme({ modeOnly: true })`): no `data-theme`, no
`data-chrome`, so it is always charcoal. `error.tsx` and `global-error.tsx` call `clearLook`.
Use the `dashboard:` variant (`@custom-variant dashboard`, `body:has(.dashboard-theme) &`)
for portal styles that must stay off non-dashboard routes.

### Token flow

```
recipes.ts / pinned.ts → build.ts → themes.generated.css (--ds-*) → globals.css @theme (--color-*, --status-*, …) → Tailwind utilities
```

- `DS_TOKENS` (`tokens.ts`) is the full tier and its declaration order. Every look defines
  every token.
- `CHARCOAL_LIGHT` / `CHARCOAL_DARK` (`pinned.ts`) pin today's values; charcoal light is
  emitted on `:root`, each other look on `html[data-theme='<id>']`, and every dark block on
  `…[data-mode='dark']` inside one `@media screen`.
- `npm run theme:generate` (`scripts/generate-theme-css.ts`) writes
  `src/app/theme/themes.generated.css` and `src/lib/theme/previews.generated.ts`. Never
  hand-edit either; the token-tier gate fails when they differ from the generator.
- Components use the FleetOps names (`--color-primary`, `--color-ink`, `--status-*`,
  `--chart-cat-*`, …), which `@theme` maps one-to-one to `var(--ds-*)`. Only theme code and
  CSS that has no FleetOps alias reads `--ds-*` directly. A `--ds-*` name that is not
  generated fails the gate.
- `src/app/theme/aliases.css` holds what is not a token: dark `color-scheme`, charcoal dark
  `color-mix` aliases, `.light-surface`, the swap freeze and the view transition.
  `build.ts` also emits `.light-surface`, which re-pins text, surface and border tokens to
  `CHARCOAL_LIGHT` for fixed-white panels (signatures, damage diagram) in every look.

### Adding a token

1. Add the `--ds-*` name to `DS_TOKENS` in `tokens.ts`.
2. Give it a value in `resolveTheme()` (`resolve.ts`) for the generated looks.
3. Add it to both pinned sets in `pinned.ts`. The charcoal value equals the literal it
   replaces, so the default look does not move (dark inherits light unless overridden).
4. Alias it in `globals.css` `@theme` as `var(--ds-…)`.
5. Run `npm run theme:generate`.
6. If it is text on a surface, add the pair to `pairs.ts` so the contrast matrix checks it.

### Chrome and header

The sidebar reads `--ds-chrome-*` (background, hover, border, text tiers, active fill and
text, mark, `--ds-chrome-focus`); the top bar reads `--ds-header-*`. Charcoal keeps a dark
sidebar beside a white header; every generated look uses its chrome for both. Utilities:
`bg-chrome`, `text-chrome-fg` / `-muted` / `-faint`, `bg-header`, `text-header-fg` /
`-muted`, `border-chrome-border`, `border-header-border`.

- `bg-chrome`, `text-chrome*` and `bg-header` are reserved for `src/components/layout/`
  (gate). Page content never paints itself as chrome.
- Layout code does not use `charcoal` or `sidebar-` names; the `--color-sidebar*` aliases
  remain only for older references.
- Accent text on chrome uses `--color-chrome-mark`. `--color-primary-on-dark` is for fixed
  charcoal surfaces (icon tiles, TV mode); never use `--color-primary` as text.
- `--color-charcoal` (and `-light` / `-dark`) stays a fixed literal for surfaces that are
  dark in every look: TV mode, logo and icon tiles, avatars, dark bands.

### Signatures, display font and row height

`src/app/theme/signatures.css` holds per-look rules beyond tokens. Every selector starts
with `html[data-theme='<id>']` and colours are tokens or `color-mix()` of tokens only.

| Look | Signature |
|---|---|
| Materialist | brass-tinted hairline under `.dashboard-header` and under table headers |
| Vault | chrome-mark waterline under `.dashboard-header` |
| Pink | `[data-pill]` controls fully rounded (joined segments keep straight inner seams); table headers on `--ds-accent-wash` |
| Flint | none, intentionally: FleetOps has no sidebar brand glow to remove |

Display text follows `--ds-font-display` through `--font-display` on `.page-title`,
`.crm-page-title` and `.signature-value` inside `.dashboard-theme`. Only Materialist sets
Fraunces (`src/app/theme/fonts.css`, local woff2, no preload, fetched only when used);
every other look uses `var(--font-sans)`. IDs and plates keep tabular sans.

`--ds-row-height` is 44px (Flint 40px). It applies as `min-height` and `height` to default
kit cells (`table.text-sm:not(.cc-table) .kit-table-cell`) only under `html[data-theme]`.
Charcoal keeps intrinsic rows (its pinned value records the measured 34.5625px); Command
Center and tables with their own density are left alone. Radii come from each recipe
(`--ds-radius-control` / `--ds-radius-card`; charcoal 6 / 8).

### Theme picker and saving

`ThemePicker.tsx` (top bar) opens a non-modal dialog "Appearance and theme": Appearance
(Light / Dark / System, accessible name "Match system"), then Theme tiles (`LookTiles`,
four columns) with `MiniPage` previews from `THEME_PREVIEWS` in the resolved mode. Look
radios share one name (one Tab stop). The selected tile uses `--ds-text-primary`, never the
accent; keyboard focus is a dashed `--ds-focus` outline; forced colours use `Highlight` /
`CanvasText`. It opens with focus on the checked mode, `ArrowDown` on the trigger opens it,
and it closes on Esc (focus back to the trigger), the trigger, Tab out or a pointer-down
outside.

| Action | Result |
|---|---|
| Pointer pick | Paints (160ms cross-fade of `main` for a same-mode look change, none under reduced motion) and saves at once; panel stays open |
| Arrow keys / Space | Paints without animation; saves once when the picker closes |
| Close with no net change | No request |
| Save fails | Reverts to the last server-confirmed choice; one toast "Couldn't save theme. Try again." |
| Another tab saves | `storage` event on `fleetops:theme` adopts the choice without saving or remounting (ignored while this tab has a save pending) |
| Light ↔ dark | `data-theme-swapping` freezes transitions for two frames |

Saves go through `PUT /api/user-preferences` (`{ key: 'ui:theme', value }`, serialised,
`keepalive`; a pending choice is sent on `pagehide`). The route validates `ui:theme`
case-insensitively against `themeSchema` and returns 400 "Invalid theme" otherwise.
Server is the source of truth; `localStorage` is a first-paint cache.

- **Cache.** `fleetops:theme` holds the choice plus the owner's `userId`. Before sign-in any
  valid entry may paint; afterwards only the owner's entry is a baseline. The old
  `fleetops:theme-mode` hint is read when the new key is absent and removed on first write.
- **Pre-paint.** In the root layout (`src/app/layout.tsx`), `DashboardThemeBoot` checks
  the initial route group. Only `(dashboard)` documents get the nonce-bearing inline
  `THEME_BOOT_SOURCE` script in `<head>`, so it runs before the body can paint.
  It validates the cache, resolves `system`, applies the desktop-only rule and stamps
  the three attributes. Invalid or blocked storage falls back to charcoal light.
  `useCachedTheme` bridges client navigation until `ThemeProvider` mounts.
- **Auth.** `GET /api/auth/me` returns `theme`, read with a 1.5s timeout. It is `null` when
  the read fails: the provider then keeps the owner's cache (or the default) and writes no
  cache until a save succeeds.

### Dark mode and print

Dark tokens are generated with each look; charcoal dark is pinned to today's values
(`#111214` canvas, `#1A1B1E` cards, `#222327` muted, `#33353A` borders, `#ECEAE6` ink).
`src/app/dark.css` holds only non-token dashboard adjustments (skeleton, glass, zebra,
Recharts, Leaflet, ring offset) and is imported after the generated tokens and
`aliases.css`.

Printing is always light. `ThemeProvider` repaints the user's look in light on
`beforeprint` and restores it on `afterprint`. Every `[data-mode='dark']` rule in app and
component CSS sits inside `@media screen`, and dark Tailwind variants in TSX are
screen-only (gate).

### Dark-mode companions (inverse, overlay, caution, solids)

Charcoal values; generated looks resolve their own.

| Token | Light | Dark | Use |
|---|---|---|---|
| `--color-inverse` / `-hover` / `--color-on-inverse` | `#1C1C1E` / `#334155` / `#FFFFFF` | `#ECEAE6` / `#D5D9DE` / `#111214` | selected chips/tabs/toggles, solid charcoal buttons (`bg-inverse text-on-inverse`) |
| `--color-surface-overlay` / `--color-overlay-ring` | `#FFFFFF` / 4% black | `#26282C` / `#3A3D44` | menus, popovers, dialogs |
| `--status-caution-{bg,fg,border}` | orange-100 / 800 / 200 | `#3A1E0C` / `#FDBA74` / `#7A3A14` | orange severity between warning and danger |
| `--status-{success,info}-solid` | `#047857` / `#1D4ED8` | unchanged | fills that carry white text |
| `--chart-cat-1…6` | `--ds-chart-1…6` | slots 2/4/6 → blue/violet/pink-400 | categorical chart series |

Keep `bg-charcoal` only for TV mode, avatars, logo/icon tiles, dark bands and table header
rows. Fixed-white panels with text inside add `.light-surface`. `dark.css` is
screen-only and unlayered; put rules that utilities should beat in `@layer components`.

### Colour literals

Hex and functional colour literals (`rgb()`, `hsl()`, `oklch()`, `oklab()`, `lab()`,
`lch()`, `hwb()`, `color()`, including SVG `fill` / `stroke`) are allowed only in the token
files: `themes.generated.css`, `pinned.ts`, `recipes.ts`, `resolve.ts`, `color.ts` and
`previews.generated.ts`. Named colours and `color-mix()` of tokens are fine. A literal that
should follow the look becomes a token (see "Adding a token"); a fixed identity keeps its
literal with a marker:

```css
--color-charcoal: #1C1C1E; /* polish-allow:colour-literal pinned charcoal for tiles */
```

Markers (`tests/design/scan.ts`) take the form `// polish-allow:<rule> <reason>` or
`/* polish-allow:<rule> <reason> */` on the line or the line above. The reason needs at
least three words, or the marker does not count.

### Guard tests

| Gate | Blocks |
|---|---|
| `src/lib/theme/contrast-matrix.test.ts` | Any look × mode missing a token, or any `pairs.ts` pair below its minimum (exact and hex-rounded): 7:1 body, caption, accent and link text on page, card, muted, hover and overlay, and chrome and header text; 4.5:1 labels, chrome and header secondary text, status text, on-accent and on-solid labels; 3:1 focus rings and chart series. Mixed backgrounds (selected-day hover, billing action hover, danger and warning press) must keep text at 4.5:1 **and** differ from their rest state (≥1.15:1, billing 1.2:1). Disabled text must be quieter than captions. No exemptions |
| `tests/design/token-tier.test.ts` | Stale generated CSS or previews; charcoal pins drifting from today's values; a themeable `@theme` default that is not `var(--ds-*)` outside the fixed allowlist; a referenced `--ds-*` that is not generated; an unguarded dark rule (print safety); wrong import order |
| `tests/design/color-contrast.test.ts` | Charcoal text pairs below 7:1, light and dark; accent text not routed through `--color-on-primary`, `--color-primary-accessible` or `--color-chrome-mark`; `dark.css` rules outside `@media screen`; a broken `.light-surface` re-pin |
| `tests/design/dark-mode-guards.test.ts` | `text-charcoal`, `text-neutral-800/900`, opaque `bg-white`, raw status pastels and text, arbitrary hex classes; chrome and header utilities outside `src/components/layout`; `data-theme` / `data-palette` selectors or reads outside the theme owners |
| `tests/design/polish-guards.test.ts` | `charcoal` / `sidebar-` names in layout, shell rules not reading chrome and header tokens; picker radios hidden or a selection ring on the accent; unscoped or literal signature rules; Fraunces from anywhere but the local file; a missing row floor; colour literals outside the token files |

Run `npx vitest run tests/design src/lib/theme` after any theme change.

## 3. Typography

Five tiers, no free-floating sizes. Dense surfaces get two sanctioned tiers below `text-xs`:
`text-2xs` (11px — badge text, eyebrow captions) and `text-3xs` (10px — chips, table
micro-labels; the absolute floor). Letter-spacing utilities from tokens:
`--tracking-eyebrow` (`0.25em`, eyebrow tags/brand), `--tracking-label` (`0.08em`, form labels /
table headers) — field and public routes only; the dashboard uses no widened tracking. Desktop and mobile web use self-hosted Inter Tight for body text and
controls. Dashboard display headings use Inter Tight except in Materialist, which uses
self-hosted Fraunces. JetBrains Mono remains available outside the dashboard. Minimum chart text is
clamped (`CHART_TEXT_MIN`). Don't introduce `text-[13px]`-style one-offs — every size goes
through a `--text-*` token.

### Text tiers, casing and titles

| Role | Rule |
|------|------|
| Caption / helper / placeholder text | `text-neutral-500` minimum (7:1 tier). `text-neutral-400` is banned for text and `placeholder:` (guard). Kit controls use `placeholder:text-neutral-500` (`form/controlStyles.ts`). |
| Decoration | `text-decor` (`--color-decor` = neutral-400): non-text icons, separators, the `—` empty-cell marker (`TruncCell`). Never readable copy. |
| Page title | Every dashboard `<h1>` carries the `page-title` class: 22/28, weight 600 (`.page-title` in `globals.css`). One size; `PageHeader` applies it. |
| Section title | `.section-title` 16/24, weight 600. |
| Casing | Sentence case everywhere: labels, table headers, eyebrows, buttons, tabs, status labels. No `uppercase`, no widened tracking (`tracking-eyebrow/label/section/wide*`). Inside the dashboard `.label-th`, `.label-eyebrow`, `.label-section`, `.crm-caption` resolve to 12/16, `text-transform: none`, `letter-spacing: normal`. |

Explain casing exceptions with `// polish-allow:uppercase <reason>` on the same or preceding line.
For a heading outside the page-title tier use `{/* polish-allow:page-title <reason> */}`.
Every reason must contain at least three words.

## 4. Spacing

Stay on the rhythm — card padding `p-5`, section gaps via grid `gap-3`/`gap-4`. Avoid off-grid
values (`gap-2.5`, `px-3.5`). Dense tables use tighter row padding but keep column rhythm.

## 5. Buttons

Primary = gold (`bg-[var(--color-primary)]` + `hover:bg-[var(--color-primary-dark)]`, black
text). Secondary = surface-raised with warm border. Every interactive control carries the `.interactive`
class for consistent hover/focus/active + `focus-visible` ring. Disabled = `DISABLED_CONTROL`
(below), never opacity. Always set `type="button"` on non-submit buttons.

Button sizes (`ui/Button.tsx`): `md` 44px on phones / 40px from `sm` (default), `dense` 36,
`sm` 32, `compact` 28. Keep `sm`/`compact` for dense inline table cells.

### Disabled and locked states

Source: `src/components/ui/controlStates.ts`.

| State | Class / component | Look |
|-------|-------------------|------|
| Disabled control | `DISABLED_CONTROL` | `cursor-not-allowed`, `border-warm-border`, `bg-disabled-bg`, `text-disabled-fg`; applies to `disabled:` and `aria-disabled:` |
| Locked (read-only) field | `LOCKED_FIELD` / `LOCKED_SHELL_CLS` | `cursor-default bg-muted-bg text-ink` (value stays readable ink), `pr-9` reserves the lock |
| Lock glyph | `FieldShell` + `LockedOverlay` / `LockedAdornment` (`ui/form/LockedAdornment.tsx`) | 14px padlock, `text-neutral-500`, shown only when the field is ≥ 96px wide (container query) |

| Token | Light | Dark |
|-------|-------|------|
| `--color-disabled-bg` (`--ds-surface-disabled`) | `#F5F0EB` | `#222327` |
| `--color-disabled-fg` (`--ds-text-disabled`) | `#546275` | `#8B93A1` |

- Disabled text ≥ 4.5:1 on every surface, but always weaker than `neutral-500`
  (`tests/design/color-contrast.test.ts`).
- Never fade a control: no `disabled:opacity-*`, no `disabled|busy|empty ? … opacity-NN`
  ternaries, no CSS `:disabled` rule with opacity < 1 (guards).
- Text-only buttons (`ghost`, `link`) stay unfilled when disabled.
- Disabled placeholders use `--color-disabled-fg`.
- `CONTROL_CLS` (`ui/form/controlStyles.ts`) renders `disabled` and `readonly` kit fields
  locked (`bg-muted-bg text-ink cursor-default`), not greyed.
- Native `<input>` / `<textarea>` that can be `readOnly` or `disabled` in dashboard code sit
  inside `<FieldShell locked={…}>`, which keeps the same element mounted and adds the
  overlay. `[data-locked="true"] > .kit-text-field` gets the fill, ink, cursor and lock
  padding from `globals.css` without caller styling (guard requires a wired `FieldShell`).
- Switches and text-less choices (checkbox, radio) show a disabled state too.

### Focus ring

One ring across dashboard pages: 2px solid outline, 2px offset, `--color-focus`.

| Constant | Classes | Use |
|----------|---------|-----|
| `FOCUS_RING` | `focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus` | default |
| `FOCUS_RING_INSET` | same with `-outline-offset-2` | where an outer offset would be clipped or collide (menu items, joined button groups) |

- `--color-focus` = `--ds-focus` `#1C1C1E` light, `#ECEAE6` dark. On the charcoal sidebar use
  `--color-focus-chrome` (`#F5A623`). Both ≥ 3:1 (contrast test).
- `.dashboard-control:focus-visible`, `.cc-btn`, `.cc-focus` and `.control-composite`
  (input + clear button share one wrapper outline) use the same 2px outline.
- Banned (guard): accent rings (`focus:ring-primary`, `ring-[var(--color-primary…)]`,
  colour-mix accent rings) and `ring-offset-white`.
- Routes outside the dashboard keep the earlier box-shadow ring on `.interactive`.

## 6. Card / Panel Pattern

`.card` shell = container radius (8px) + `border border-[var(--color-warm-border)] bg-surface-raised`.
Prefer the `.card` class itself over hand-rolling these properties.

### Radius ladder: 2 / 4 / 6 / 8 (design system v2, 29 Nov 2026)

Crisp, subtly rounded corners. The semantic tokens in `globals.css` are the source of
truth; control and container read `--ds-radius-control` / `--ds-radius-card` from
`src/app/theme/themes.generated.css`. The Tailwind `rounded-*` scale maps onto them.

| Token | Value | Utility | Use |
|-------|-------|---------|-----|
| `--radius-control` | 6px | `rounded-md` | buttons, inputs, selects, tabs, menus/popovers, tooltips, toasts, alerts |
| `--radius-badge` | 4px | `rounded-sm` | status badges, count chips, filter chips, text pills |
| `--radius-container` | 8px | `rounded-lg` | cards, KPI tiles, panels, table wrappers, dialogs, drawers |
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

Header row: `label-th` cells, neutral bg (sentence case, no tracking inside the dashboard —
see §3). Mobile collapses to stacked cards
(see `ResponsiveTable`, `SlotTablePanel` mobile view). Expandable rows reveal a detail grid.
Loading → `SkeletonRow` shimmer.

### Table rules

| Concern | Rule (source) |
|---------|---------------|
| Truncation | `TruncCell` (`ui/table/cells.tsx`) clips long text and, only when it actually overflows, opens a tooltip with the full text (anchored popover `.cell-tooltip`, Escape dismisses). Empty → `—` in `text-decor`. `nowrap` keeps short codes whole. |
| Sticky header | `ResponsiveTable` wraps the table in `.rt-sticky-header` (`overflow-x: clip`) and `<thead class="sticky top-0">`. The shell becomes a horizontal scroller (`[data-scroll-x]`) only when the table is wider than it, so the header stays sticky on tables that fit. |
| Phone card lists | Bounded: `cardPageSize` defaults to 50 (`DEFAULT_PAGE_SIZE`) and to 5 for `variant="nested"`. Previous/Next buttons are 44px; page changes scroll the list top into view (`preferredScrollBehavior`). |
| Numbers | `.dashboard-theme table` sets `font-variant-numeric: tabular-nums`; `tfoot` cells never wrap. |
| Capped totals | `Pagination countCapped` reads "1–50 of 10,000 loaded · 10,000+ total" (the server stopped counting at the total). `scrollTargetRef` scrolls the list heading into view on page change. |
| Failed first load | The table is replaced, not emptied: `ResponsiveTable error` renders `ErrorState` (`role="alert"`) with a Retry that refetches and shows "Retrying…". Never a false "0 rows". |
| Failed refresh | `QueryState` / `QueryFailure` with `hasData`: stale rows stay visible under an inline warning "Couldn't refresh {what}. Showing the last available data." plus Retry. |

`ErrorState` (`ui/ErrorState.tsx`) is the one "Couldn't load {what}" state; `QueryState` is the
one pending / error / empty switch for a TanStack Query result. Report pages put KPIs above
the filters.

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
neutral-500. Cards remain white, 8px (container radius), with neutral hover and the existing elevation tokens.
Shared Button/Input/Select/TablePager styling uses scoped presentation hooks: 6px (control radius) controls,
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

Breakpoints: 320 / 375 / 768 / 1024 / 1440. Tables → cards under `md`. Touch targets ≥ 44px
on phones and coarse pointers (below). No horizontal page scroll; wide content scrolls inside its own
container. Offline state shown via `OfflineBanner`.

### Touch floors

Unlayered single-property rules in `globals.css`, so compact utilities (`h-8`, `size="sm"`)
cannot shrink them. `body:has(.dashboard-theme)` reaches body-level portals (dialogs,
listboxes, menus); field and public routes are untouched.

| Media | Selector | Declaration |
|-------|----------|-------------|
| `(max-width: 767px), (pointer: coarse)` | `.dashboard-control`, `.dashboard-button`, `[role="option"]`, `[data-toolbar] :is(button, a)` | `min-block-size: 2.75rem` |
| same | `.dashboard-button`, `button.dashboard-control`, `[data-toolbar] :is(button, a)` | `min-inline-size: 2.75rem` |
| `(max-width: 767px)` | `[role="combobox"]`, `input/select/textarea.dashboard-control`, `input/textarea.kit-text-field` | `font-size: 16px` (no iOS focus zoom) |

- Each rule holds exactly one declaration; the guard checks media, selector and value.
- `@custom-variant dashboard (body:has(.dashboard-theme) &)` scopes utilities to dashboard
  pages and their portals, e.g. `dashboard:min-h-11`.
- Kit controls carry their own phone sizes too (`Button md` `h-11 sm:h-10`, `SearchInput md`
  `min-h-11 sm:min-h-10`, dialog close `size-11`).
- `.dashboard-theme main` reserves `scroll-padding-bottom` for the floating assistant.

### Gestures and motion

- `touch-action: manipulation` on `:where(a, button, input, select, textarea, [role="button"])`
  inside `@layer base` removes the tap delay. Being layered and zero-specificity, explicit
  gesture utilities win: drag handles and drawing surfaces keep `touch-none`
  (e.g. `ReorderHandle`).
- Reduced motion is honoured everywhere: one unlayered
  `@media (prefers-reduced-motion: reduce)` reset on `*, *::before, *::after` sets animation
  0.01ms × 1, transitions 0s, `scroll-behavior: auto`.
- JS scrolling uses `preferredScrollBehavior()` (`src/lib/a11y.ts`), read at the moment of the
  jump: `'auto'` under reduced motion, else `'smooth'`. Never hard-code `behavior: 'smooth'`.
- Hover motion only where hover exists (Tailwind's gated `hover:` / `group-hover:` variants).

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
11. No faded disabled controls (`opacity`) and no accent focus rings — use `DISABLED_CONTROL` and `FOCUS_RING`.
12. No `uppercase` or widened tracking in the dashboard; no `<h1>` without `page-title`.
13. No hand-rolled money or dates (`S$`, `$${…}`, `toLocaleDateString`) — use `lib/format`.
14. No "0 rows" for a failed load — use `ErrorState` / `QueryState` with Retry.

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
| Money / counts | `lib/format/number.ts` — `fmtMoney` `SGD 1,234.56`, `fmtInt` `1,234,567`, `fmtCount` `1,500 jobs` (see "Money and dates" below) |
| Load states | `ui/QueryState`, `ui/ErrorState` — skeleton, error with Retry, empty with reason |
| People | `lib/format/person.ts` — display name first, username only as fallback |

Inside `.dashboard-theme`, `text-2xs` and `text-3xs` have a 12px floor. Labels use sentence case and IDs use tabular numerals in the body font. Materialist uses Fraunces for display headings. Bands and group rows follow the look. Chrome and header tokens independently control the sidebar and top bar. In charcoal light mode the sidebar is dark and the top bar is light.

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

## Polish sweep rules — 16 December 2026

Dashboard only. Field and public routes (`/m`, `/q`, `/r`, `/j`, `/v`, login) keep the legacy
look, including legacy money and focus. Disabled/locked and focus rules are in §5, text
tiers in §3, tables in §7, touch and motion in §10.

### Dialogs

- `ui/Dialog.tsx` caps the panel to the viewport: `modal` `max-h-[90dvh]`; `sheet-bottom`
  `max-h-[92dvh]` on phones, `sm:max-h-[90dvh]`; drawers are full height.
- Header and footer stay put; only the body scrolls (`data-testid="dialog-body"`,
  `min-h-0 flex-1 overflow-y-auto overscroll-contain`). Short viewports
  (`max-height: 24rem`) tighten header padding.
- Close button (`.kit-dialog-close`, `aria-label="Close"`): `size-11` (44px) on phones,
  `sm:size-9` (36px) from `sm`, back to `size-11` on coarse pointers.

### KPI strips

- `StatStrip` (`ui/stat/StatStrip.tsx`) is `aria-busy` while any tile loads and announces
  "Loading" once through a sibling `role="status"`. Tiles show `Skeleton` placeholders
  (`aria-hidden`), never a false 0. An all-zero strip hides only after loading ends.
- Money tiles take `money={number}`. The value stays exact (`fmtMoneyExact`) while it fits.
  When it overflows the tile it shows `fmtMoneyCompact` (exact below 100,000, then
  `k` / `M` / `B`), and the exact amount stays one press away: a dotted-underline button
  toggles it, with `title` and an accessible name holding both. A clickable tile stays one
  native control: compact text plus `title` and an `sr-only` exact amount.
- Values are coloured only when the tone is a real status and the value is non-zero.

### Headers and navigation

| Part | Rule |
|------|------|
| `PageHeader` | `<h1 class="page-title">`; titles wrap (`break-words`). Optional `count` renders "Title · 9,845" (`fmtInt`, tabular, neutral-500, never wraps). |
| `RecordHeader` | `loading` reserves the title, status and badge slots with skeletons, sets `aria-busy`, and keeps one `role="status"` mounted ("Loading" → empty). Single-token identifiers (plates) stay whole; names wrap in full. |
| `SaveBar` | Opaque `bg-surface-raised` with `--shadow-overlay`; steps clear of the docked assistant. |
| Breadcrumbs | `breadcrumbsFor(pathname)` (`layout/topbar/breadcrumbs.ts`) builds crumbs from `NAV_ITEMS` and `SETTINGS_NAV` labels. IDs, UUIDs and dynamic routes read "Details"; unknown routes fall back to "FleetOps". The current page is not a link. The incidents crumb is not linked unless its feature flag is on. |
| Phone Back link | Below `sm`, on a "Details" route, the crumb trail is replaced by a 44px "Back" link to the nearest linked ancestor (`sr-only` "to {label}"). |
| Sidebar | The active item's group opens automatically (unless the user closed it), and the active link scrolls into view (`block: 'nearest'`) on every route change. |

### Toolbars

- Mark a list toolbar with `data-toolbar`; mark its search with `data-toolbar-search`
  (`SearchInput` sets it). Search is 40px (`md`; 44px on phones).
- The shared rules live in `@layer components` behind `:where(…)`, so each toolbar's own
  utilities win: flex, wrap, `gap: 0.5rem`, centred. In the `list-page` container below
  40rem every child takes a full row and the search moves first (`order: -1`).
- Do not put `data-toolbar` on grids or horizontal scrollers (chip rails, tab strips); the
  reflow breaks their rows.
- Buttons and links inside `[data-toolbar]` get the 44px phone touch floor.

### Money and dates

| Formatter | Output | Where |
|-----------|--------|-------|
| `fmtMoney` / `fmtMoneyExact` (`lib/format/number.ts`) | `SGD 1,234.56`, `-SGD 250.25`, `SGD 0.00` (a negative that rounds to zero is unsigned) | all dashboard money |
| `formatCurrency` (`lib/utils.ts`) | delegates to `fmtMoney`; `null` / invalid → `—` | existing callers |
| `fmtMoneyShort` | `SGD 1,200` on whole amounts | rate cells, approval meters, rule text |
| `fmtMoneyAxis` | `SGD 950`, `SGD 1.2k`, `SGD 12k` | chart ticks |
| `fmtMoneyCompact` | exact below 100,000, then `k` / `M` / `B` | KPI tiles that overflow |
| `fmtMoneyLegacy` | `$1,234.50`, `-$250.25` | legacy surfaces only. Current call sites are all in the vendor portal `/v`; `src/server/money.ts` names it for legacy dollar display in documents |

- No `S$`, no `` `$${…}` ``, no `'$' +` in dashboard code (guard).
- Dates go through `src/lib/format/date.ts`: Singapore time (`Asia/Singapore`) on every
  machine, 24h, fixed three-letter months. Year ≤ 1900 is a placeholder and renders `—`.
  Use `fmtNumber` for numeric values and reserve locale date and time methods for the shared formatter.
- `statusLabel` sentence-cases codes and keeps acronyms (`PENDING_CCE` → "Pending CCE",
  `ShortTerm` → "Short term"); digit-led codes stay one word (`B2B` → "B2b", `4WD` → "4wd").
  Printed vouchers use `statusLabelLegacy`, which keeps the original word boundaries.
- Exceptions: `// polish-allow:money <reason>` or `// polish-allow:date <reason>` on the line
  or the line above (e.g. the TV-mode kiosk clock, `datetime-local` machine values).

### Export button

`ExportButton` (`ui/ExportButton.tsx`) states its scope ("· Current filters") and is disabled
with a reason when `rowCount` is 0 or the role cannot export. `loadedCount` / `totalCount`
switch the label to "Export loaded N of M" when `totalCount > loadedCount`. Pass them
**only** when the export contains exactly the loaded rows; server-side exports that run the
full query must not. No call site passes them today.

### Guard tests

The guards under `tests/design` scan the dashboard scope (`src/app/(dashboard)`,
`src/app/flat`, `src/app/theme`, `src/components` minus `mobile/` and `runner/`, plus
`src/app/*.css`). The formatter guards also cover display helpers in `src/lib`.
The hover check includes guide styles. `src/app/legacyControls.test.ts` checks the legacy
control declarations in the non-dashboard CSS block.

| Guard | Fails on | Allow marker |
|-------|----------|--------------|
| Disabled fade | disabled variants, pale disabled ink, conditional fades on locked or pending controls, CSS opacity below 1 including percentages and `@apply` | `polish-allow:disabled-fade` for utility scans only |
| Locked shell | a locked native text field or select whose `FieldShell` omits the lock condition | — |
| Focus ring | accent or faded rings and outlines, including `focus-within`, and `ring-offset-white` | `polish-allow:focus-ring` |
| Text tier | pale text or placeholders in tiers 100–400 and faded ink | `polish-allow:text-400` |
| Casing | `uppercase` class tokens, `@apply … uppercase`, `text-transform: uppercase`, widened tracking | `polish-allow:uppercase` |
| Page title | an `<h1>` without a complete `page-title` class token (multiline tags included) | `polish-allow:page-title <reason>` |
| Touch floors | missing dashboard phone rules or plain buttons and links without kit sizing or a 44px phone floor | — |
| Motion | missing reduced-motion or touch defaults, custom hover motion outside `prefers-reduced-motion: no-preference` | — |
| Money / dates | literal dollar amounts, legacy or custom currency formatting, locale date methods and `Intl.DateTimeFormat` | `polish-allow:money`, `polish-allow:date` |

On phones and coarse pointers, use `dashboard-touch` for a 44px minimum in both
dimensions where the layout has room. For compact overlays and inline actions,
`touch-hit` extends the hit area to 44px while preserving the visible size.
Keep the expanded area clear of clipping and adjacent targets.
Record exceptions with a reason in `tests/design/touch-allow.ts`. The visual harness
measures rendered targets.

Run `npx vitest run tests/design src/components/ui src/app/legacyControls.test.ts`.
