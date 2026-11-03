# Top Bar + Theme Picker — Design

_Date: 2026-11-02 · Sub-project 1 of 4 of the "FleetOps shell upgrade"_

## Programme context

The user wants FleetOps to match and beat the GBCR CRM shell (header with search, AI
assistant, theme picker, per-user notifications). Split into four sub-projects, each with
its own spec → plan → build cycle, in this order:

1. **Top bar + theme picker** (this spec)
2. Per-user notifications (bell + feed, Socket.io, DB-backed)
3. AI assistant in the top bar (upgrade of the existing chat panel)
4. Global search (⌘K across vehicles, jobs, breakdowns, customers)

## Goals

- Replace `Header.tsx` with a modern top bar (layout "B"): breadcrumb, search box, live
  status pill, AI button, theme button, avatar menu.
- Let each user pick one of 12 colour palettes; saved to their account, applied with no
  flash, applied across devices.
- Lay groundwork for dark mode (mode switch present, Dark/System disabled "soon").

## Non-goals (this sub-project)

- Dark mode itself (follow-up: migrate ~536 `bg-white` and ~370 red/amber pastel classes to
  surface/status tokens first).
- Record search (sub-project 4), notifications bell (sub-project 2), AI panel redesign
  (sub-project 3).
- Changing the charcoal sidebar or status colours.

## Top bar

| Slot | Day-one behaviour |
|---|---|
| Breadcrumb | `FleetOps / <page title>` (existing title resolution from `NAV_ITEMS`). Hidden below `md` to make room for search. |
| Search ⌘K | Page jump: filters `NAV_ITEMS` the user's roles can see (reuse `useVisibleNav`). ↑/↓ moves, Enter navigates, Esc closes. ⌘K / Ctrl+K focuses it from anywhere. Placeholder: "Search pages…" (changes to records in sub-project 4). Stays visible as a narrow input on small screens. |
| Live pill | Socket.io state: `connected` → green "Live", `reconnecting` → amber "Reconnecting…", `disconnected` → grey "Offline". Hidden below `md`. |
| ✦ AI | Opens the existing `ChatBubble` panel. The floating bubble trigger is hidden at `lg+` (header button replaces it) and kept on smaller screens. |
| 🎨 Theme | Opens the theme picker popover. |
| 🔔 Bell | **Not rendered** until sub-project 2. |
| Avatar | Initials, accent ring. Menu: name, role label, email, User Guide, Sign out. |

Visual: white bar, 64px tall, 2px accent line on the top edge (`--color-primary`), icon
buttons 36px square / 10px radius / `--color-warm-border` border; active/open state uses
accent border + `--color-primary-50` fill. All popovers use the existing
`OverlayProvider` (`activeOverlay` keys: `account`, `theme`, `search`) so only one is open.
Esc closes and returns focus to the trigger; focus trapped with `useFocusTrap`.

### Components (`src/components/layout/topbar/`)

| File | Responsibility |
|---|---|
| `TopBar.tsx` | Layout + slot composition. Replaces `Header.tsx` (same props). |
| `PageSearch.tsx` | ⌘K page-jump combobox (ARIA combobox/listbox). |
| `LiveStatusPill.tsx` | Renders socket state from `useSocketStatus()`. |
| `ThemePicker.tsx` | Popover: mode switch + palette grid + reset. |
| `AccountMenu.tsx` | Avatar trigger + menu (moved from `Header.tsx`). |
| `IconButton.tsx` | Shared 36px square trigger with tooltip + `aria-expanded`. |

Each file < 200 lines. `Header.tsx` is deleted once `TopBar` is wired into the dashboard
layout; `MobileNav` stays as is.

### Socket status

`useSocketEvents` already owns the socket. Add a tiny module-level store
(`src/hooks/useSocketStatus.ts`, `useSyncExternalStore`) that `useSocketEvents` updates on
`connect` / `disconnect` / `reconnect_attempt`. No second socket connection.

## Theme picker

- Popover: header "Theme · Saved to your account"; **Mode** segmented control
  (Light active; Dark and System disabled with "soon" label + `aria-disabled`);
  **Palette** grid 4×3; footer "Reset to Paper gold".
- Swatch = diagonal split of palette canvas + accent; selected swatch has a 2px ring.
- Grid keyboard: arrow keys move focus (roving tabindex), Enter/Space selects.
- Selecting applies instantly (set attribute) and saves. On save failure: revert to the
  previous palette + error toast ("Couldn't save theme. Try again.").

### Palettes

| id | Name | Accent | Canvas tint |
|---|---|---|---|
| `paper-gold` | Paper gold (default) | `#F5A623` | current cream |
| `graphite` | Graphite | `#4B5563` | `#F2F3F5` |
| `copper-sand` | Copper sand | `#B45F2C` | `#F6F0EA` |
| `teal-slate` | Teal slate | `#0F8B7E` | `#EEF4F3` |
| `royal-indigo` | Royal indigo | `#4F46E5` | `#F1F1F9` |
| `ruby-wine` | Ruby wine | `#B4234A` | `#F8EEF0` |
| `sunset-amber` | Sunset amber | `#D97706` | `#FBF1E6` |
| `midnight-navy` | Midnight navy | `#1D4ED8` | `#EEF2F9` |
| `sage-olive` | Sage olive | `#4D7C0F` | `#F1F4EA` |
| `rose-gold` | Rose gold | `#B76E79` | `#F8EFEF` |
| `clear-sky` | Clear sky | `#0891B2` | `#ECF6FA` |
| `deep-forest` | Deep forest | `#166534` | `#EDF3EE` |

Hex values are starting points; final values are whatever passes the contrast test.

### What a palette overrides (option "B": accent + tinted canvas/borders)

Overridden: `--color-primary`, `-light`, `-lighter`, `-dark`, `-hover`, `-50`, `-100`,
`-accessible`, `-accessible-hover`, `--color-on-primary`, `--color-primary-on-dark`,
`--color-cream`, `--color-surface`, `--color-neutral-100`, `--color-warm-border`,
`--color-neutral-200`, `--color-muted-bg`, `--color-neutral-50`. (The `--color-command-*`
ramp is already re-mapped to neutrals by `.dashboard-theme`, and `--color-sidebar-active`
is unused, so neither needs overriding.)

Accent used as text on charcoal (dark modal eyebrows, sidebar tenant name) moves to the
new `--color-primary-on-dark` token so dark accents stay legible.

Never overridden: charcoal sidebar background, `--color-surface-raised` (white cards),
text neutrals 500–900, `--status-*`, `--color-success/warning/danger`.

Text on accent fills: palettes whose accent is dark enough use white text; gold and amber
keep charcoal text. Expressed as a per-palette `--color-on-primary` token; primary buttons
switch from hardcoded text colour to that token.

### Mechanics

- Palette CSS lives in `src/app/palettes.css` (imported by `globals.css`):
  `:root[data-palette="teal-slate"] { --color-primary: …; … }`. `paper-gold` has no block —
  it is the existing `@theme` default.
- Applied on `<html>` (`document.documentElement.dataset.palette`) so body-level portals
  (dialogs, toasts) inherit it. Removed on dashboard unmount so login/public routes stay
  default.
- Palette ids + metadata in `src/lib/theme/palettes.ts` (single source; zod enum built
  from it).

### Persistence

- Stored in existing `fc_user_preferences`, key `ui:theme`, value
  `{ "palette": "<id>", "mode": "light" }`. No migration needed.
- `GET /api/auth/me` adds `theme` to its payload (read pool, one indexed lookup; invalid or
  missing value → `paper-gold`/`light`). The dashboard layout already waits on `/me`
  before rendering the shell, so the palette is set before first paint of the dashboard —
  no flash and no extra request.
- Save via existing `PUT /api/user-preferences` (`{ key: 'ui:theme', value }`). Add a
  server-side zod check for the `ui:theme` key: `palette` must be a known id, `mode` must be
  `light` (until dark ships). Unknown values rejected with 400.

## Error handling

- `/me` theme read fails → log `console.error`, return default theme; never block login.
- Save fails → revert + toast (above).
- Unknown palette id in DB → default, no crash.

## Testing

- **Unit (vitest):** palette registry ↔ CSS parity (every id has a CSS block except
  default); theme zod schema; `/me` returns default on missing/invalid pref;
  `PUT /api/user-preferences` rejects bad `ui:theme`.
- **Contrast:** extend `tests/design/color-contrast.test.ts` to loop over every palette:
  `-accessible` on white/canvas/`-50`/`-100` ≥ 7:1; `--color-on-primary` on `--color-primary`
  ≥ 4.5:1 (button labels are bold ≥ 14px).
- **Component:** `PageSearch` filters by role + keyboard nav; `ThemePicker` arrow-key grid,
  apply, revert-on-failure; `LiveStatusPill` three states.
- **E2E (Playwright):** pick Teal slate → reload → still teal; ⌘K → type "brea" → Enter
  lands on Breakdowns. Screenshots of top bar at 320 / 768 / 1024 / 1440 for paper-gold and
  teal-slate.
- Gates: `npm run lint`, `npx tsc --noEmit`, `npm test`, `npm run build`.

## Rollout

No DB migration. Pure UI + one API payload field + one validation rule. Ships behind no
flag; default palette is identical to today's look, so users who never open the picker see
only the new top bar.

## Dark mode addendum (shipped 2026-11-02)

**What shipped.** `ui:theme.mode` accepts `light | dark | system` (`.strict()` zod schema,
same PUT validation, `/me` falls back to the default on anything else). The picker's Mode
radiogroup is live (roving tabindex, arrow keys wrap); the trigger reads
`Theme: <palette> · Dark|System` when not light. `ThemeProvider` resolves `system` via
`matchMedia('(prefers-color-scheme: dark)')` (subscribed only while following), sets
`<html data-mode="dark">` in a layout effect, caches the resolved mode in `localStorage`
(`fleetops:theme-mode`) so the dashboard layout can paint dark before `/me` resolves, and
clears the attribute on unmount — login, `/m`, `/q` and public pages are always light.
Palette and mode picks share one optimistic, serialized save chain; a failure reverts to the
last *server-confirmed* theme. Tokens live in `src/app/dark.css`, imported after
`palettes.css`, wrapped in `@media screen` (print stays light) and unlayered on purpose.

**Token rules.**
- Text is `--color-ink` (`text-ink`); `--color-charcoal` is a surface (sidebar, TV mode,
  avatars, logo tiles, dark bands) and does not flip.
- Selected chips/tabs/toggles and solid charcoal buttons use `bg-inverse text-on-inverse`
  (`hover:bg-inverse-hover`): charcoal/white in light, light-on-dark in dark.
- Cards are `bg-surface-raised`; menus, popovers and dialogs are `bg-surface-overlay` with
  `ring-[var(--color-overlay-ring)]`. Always-white panels use `bg-[var(--color-white)]`,
  plus `.light-surface` when they contain text (signatures, the damage diagram).
- Status colour goes through `--status-{tone}-{bg,fg,border}`; tones are success, warning
  (amber/yellow), caution (orange), danger, info, plus violet/indigo/teal fg/bg. Fills that
  carry white text use the non-flipping `--status-{success,info}-solid`.
- Accent text in dark is the per-palette `--color-primary-on-dark`; `--color-on-primary` and
  the accent fill ramp are never redefined.
- Charts: `CHART.*` tokens; categorical series are `--chart-cat-1…6` with brighter dark slots.

**Guards.** `tests/design/color-contrast.test.ts` (dark token contrast for every palette,
status tone, inverse and overlay surface; `dark.css` structure) and
`tests/design/dark-mode-guards.test.ts` (source scans over the dashboard scope).

**Known limits.** The server-rendered loading shell can still paint light before hydration
(no inline script under the CSP). `color-mix` tints are untested and decorative only.
