# CRM Full-Look Theme System — Porting Specification for FleetOps

**Source repo:** `/Users/eliyazar/.t3/scratch/2026-12-15-access-this-repo-https-github-6ccc5054/CRMAPP01V_DEV` (Vite + React 18 + Ant Design 5 + Tailwind 3)
**Target repo:** `/Users/eliyazar/Documents/MX Project/FleetOps/fleetops-crm-polish` (Next.js 16 + React 19 + Tailwind 4, no Ant Design)
**Reference commits inspected:** `b9f8e6b3` (1.1.0 full-look themes), `185f2b86` (stay-open picker), `b2265a4f` (generated previews & coalesced writes), `2397459d` & `6f352906` (picker focus/cross-fade/cross-tab fixes), `65bb0a67` (Pixel quest), `dcc3bc1d` (1.2.1 Year of the Goat), `8a13f057` (1.2.2 CNY lanterns), `23c3b62e` (theme refresh).

---

## 1. Recipe Model

### 1.1 `ThemeRecipe` Interface
Defined in [src/theme/themeRecipes.ts:17-54](/Users/eliyazar/.t3/scratch/2026-12-15-access-this-repo-https-github-6ccc5054/CRMAPP01V_DEV/src/theme/themeRecipes.ts#L17-L54):

| Field | Type | Drives |
|---|---|---|
| `id` | `ThemeId` (`'materialist' \| 'dark' \| 'vault' \| 'pink' \| 'flint' \| 'mineral' \| 'plum' \| 'pixel'`) | `data-theme="<id>"` selector, `localStorage` value, `THEME_PREVIEWS` key |
| `label` | `string` | Display name in header picker, Settings `<Select>`, button `aria-label` |
| `summary` | `string` | One-line screen-reader description (`aria-describedby`) in picker and CSS comment |
| `accent` | `Rgb` (`readonly [number, number, number]`) | sRGB accent seed; drives `--ds-accent*`, `--ds-on-accent`, `--ds-link*`, `--ds-focus`, `--ds-chrome-mark`, `--ds-chart-1` |
| `neutral` | `{ h: number; c: number }` | OKLCH hue (`0..360`) and base chroma (`0` = pure grey) for all neutral surfaces, borders, text tiers, shadows, scrim, `--ds-slate-*`, and neutral/muted statuses |
| `darkNeutral?` | `{ h: number; c: number }` | Optional dark-mode override for `neutral` when the light paper tint reads muddy at night (currently unused by all 8 recipes) |
| `chrome` | `'paper' \| 'desk' \| 'tinted' \| { l: number; c: number; h: number }` | Light-mode header/sidebar chrome. String kinds yield `data-chrome="light"`; OKLCH object yields `data-chrome="dark"`. Dark mode always produces dark chrome |
| `chromeDivider?` | `boolean` | Desk chrome only: when `true`, `--ds-chrome-border` uses `--ds-border` instead of blending into `--ds-chrome-bg` (borderless desk by default) |
| `radius` | `{ control: number; card: number }` | `--ds-radius-control` and `--ds-radius-card` in `px`; also drives picker mini-page `radius` |
| `elevation` | `'flat' \| 'soft' \| 'lifted'` | Selects shadow recipes for `--ds-shadow-card`, `--ds-shadow-raised`, `--ds-shadow-overlay`, `--ds-shadow-chrome` |
| `font` | `{ body: string; display: string }` | `--ds-font-sans` (body/UI) and `--ds-font-display` (page titles, KPI figures, greetings; extended in Pixel quest) |
| `chartHues` | `readonly [number, number, number, number, number, number]` | 6 categorical OKLCH hues for `--ds-chart-1`..`--ds-chart-6` (index `0` is overridden by the accent seed hue) |
| `chartChroma?` | `readonly [number, number, number, number, number, number]` | Optional per-series OKLCH chroma for series 2–6 (default `0.12`; index `0` is ignored by `resolveTheme`) |
| `rowHeight` | `number` | `--ds-row-height` in `px` (default list row height; overridden by user list-density attribute) |
| `special?` | `true` | Lists the look after standard looks under a `"Special"` sub-label (header picker) / `"Special themes"` optgroup (Settings) |
| `desktopOnly?` | `true` | Excludes look from pickers and falls back to `DEFAULT_THEME` on touch-first devices (`isTouchFirstDevice()`) |

Font stack constants ([src/theme/themeRecipes.ts:56-60](/Users/eliyazar/.t3/scratch/2026-12-15-access-this-repo-https-github-6ccc5054/CRMAPP01V_DEV/src/theme/themeRecipes.ts#L56-L60)):
- `INTER`: `'"Inter", "Segoe UI Variable", "Segoe UI", system-ui, -apple-system, sans-serif'`
- `INTER_TIGHT`: `'"Inter Tight", "Inter", "Segoe UI", system-ui, sans-serif'`
- `FRAUNCES`: `'"Fraunces", "Iowan Old Style", Georgia, "Times New Roman", serif'`
- `PIXEL_FONT`: `'"GBCRM Pixel", "Inter Tight", "Inter", system-ui, sans-serif'`

### 1.2 Complete Theme Registry
Defined in `THEME_RECIPES` ([src/theme/themeRecipes.ts:62-180](/Users/eliyazar/.t3/scratch/2026-12-15-access-this-repo-https-github-6ccc5054/CRMAPP01V_DEV/src/theme/themeRecipes.ts#L62-L180)). Every recipe generates both light and dark token blocks.

| `id` | `label` | Flags | `accent` (sRGB) | `neutral` `{h, c}` | `chrome` (light) | `radius` (ctrl/card) | `elevation` | `font.display` | `chartHues` | `chartChroma` | `rowHeight` |
|---|---|---|---|---|---|---|---|---|---|---|---|
| `materialist` *(default)* | Materialist brass | — | `[176, 141, 87]` | `{ h: 78, c: 0.014 }` | `'tinted'` | `6 / 10` | `'lifted'` | `FRAUNCES` | `[72, 40, 135, 240, 15, 190]` | `[0.12, 0.12, 0.12, 0.06, 0.09, 0.12]` | `44` |
| `dark` | Goldbell charcoal | — | `[245, 166, 35]` | `{ h: 265, c: 0.005 }` | `{ l: 0.235, c: 0.004, h: 265 }` | `6 / 8` | `'soft'` | `INTER_TIGHT` | `[70, 250, 185, 30, 300, 145]` | default `0.12` | `44` |
| `vault` | Vault green | — | `[22, 122, 84]` | `{ h: 130, c: 0.012 }` | `{ l: 0.27, c: 0.045, h: 165 }` | `8 / 10` | `'soft'` | `INTER_TIGHT` | `[160, 75, 220, 35, 300, 120]` | default `0.12` | `44` |
| `pink` | Blush pink | — | `[219, 39, 119]` | `{ h: 355, c: 0.014 }` | `'tinted'` | `8 / 14` | `'lifted'` | `INTER_TIGHT` | `[355, 310, 30, 195, 275, 75]` | default `0.12` | `44` |
| `flint` | Flint ink | — | `[60, 66, 73]` | `{ h: 240, c: 0.003 }` | `'desk'` (`chromeDivider: true`) | `3 / 4` | `'flat'` | `INTER_TIGHT` | `[252, 92, 260, 195, 322, 150]` | `[0.12, 0.14, 0.14, 0.1, 0.12, 0.065]` | `40` |
| `mineral` | Mineral teal | — | `[12, 116, 124]` | `{ h: 205, c: 0.007 }` | `'paper'` | `6 / 8` | `'flat'` | `INTER_TIGHT` | `[204, 92, 292, 250, 350, 150]` | `[0.12, 0.14, 0.13, 0.1, 0.13, 0.065]` | `44` |
| `plum` | Dusk plum | — | `[124, 58, 134]` | `{ h: 305, c: 0.006 }` | `{ l: 0.255, c: 0.044, h: 318 }` | `8 / 12` | `'lifted'` | `INTER_TIGHT` | `[322, 84, 260, 198, 32, 78]` | `[0.12, 0.14, 0.14, 0.10, 0.13, 0.03]` | `44` |
| `pixel` | Pixel quest | `special: true`, `desktopOnly: true` | `[24, 106, 214]` | `{ h: 235, c: 0.014 }` | `'tinted'` | `0 / 0` | `'flat'` | `PIXEL_FONT` | `[255, 85, 150, 195, 322, 55]` | `[0.12, 0.14, 0.13, 0.1, 0.12, 0.13]` | `44` |

*(All 8 recipes use `font.body: INTER` and omit `darkNeutral`.)*

**Zero-specificity baseline for custom blooms** (`BLOOM_BASELINE_RECIPE`, [src/theme/themeRecipes.ts:187-196](/Users/eliyazar/.t3/scratch/2026-12-15-access-this-repo-https-github-6ccc5054/CRMAPP01V_DEV/src/theme/themeRecipes.ts#L187-L196)):
- `accent: [245, 166, 35]`, `neutral: { h: 85, c: 0.008 }`, `chrome: 'desk'` (`chromeDivider` unset -> borderless), `radius: { control: 6, card: 8 }`, `elevation: 'flat'`, `font: { body: INTER, display: INTER_TIGHT }`, `chartHues: [70, 250, 185, 30, 300, 145]`, `rowHeight: 44`. Emitted as `:where(:root)` in light mode only.

**Seasonal overlay (not in `THEME_RECIPES`)**:
- `cny` (Year of the Goat, 2027) — hand-authored token object `cnyTokens` in [src/themes/cny/tokens.ts:24-63](/Users/eliyazar/.t3/scratch/2026-12-15-access-this-repo-https-github-6ccc5054/CRMAPP01V_DEV/src/themes/cny/tokens.ts#L24-L63), appended directly by `buildThemeCss()` as `html:root[data-theme='cny']` (light-only, dark chrome).

**Dark mode summary across all 8 recipes**:
- Every theme switches to dark surfaces (`n(950)` page, `n(900)` surface, `n(925)` subtle, `n(850)` hover/overlay), light text (`n(25)` primary), dark chrome (`data-chrome="dark"`), lifted accent lightness (`max(seed.l, 0.74)` with chroma capped at `0.15`), and `3x` shadow alpha (capped at `0.600`, black shadow RGB `0, 0, 0`).

---

## 2. Token Generation & Scoping

### 2.1 Generator Entrypoint
- Command: `npm run theme:generate` -> `node --import tsx scripts/generate-theme-css.mts` ([package.json:50](/Users/eliyazar/.t3/scratch/2026-12-15-access-this-repo-https-github-6ccc5054/CRMAPP01V_DEV/package.json#L50), [scripts/generate-theme-css.mts:1-18](/Users/eliyazar/.t3/scratch/2026-12-15-access-this-repo-https-github-6ccc5054/CRMAPP01V_DEV/scripts/generate-theme-css.mts#L1-L18)).
- Outputs two committed files:
  1. `src/theme/themes.css` via `buildThemeCss()`
  2. `src/theme/themePreviews.ts` via `buildThemePreviewsSource()`

### 2.2 Colour Math & Contrast Guarantee
Zero-dependency OKLCH engine in [src/theme/themeColor.ts:1-82](/Users/eliyazar/.t3/scratch/2026-12-15-access-this-repo-https-github-6ccc5054/CRMAPP01V_DEV/src/theme/themeColor.ts#L1-L82):
- **Colour space:** OKLCH `(L 0..1, C 0..0.4, h degrees)` -> OKLab -> linear sRGB -> gamma-encoded 8-bit sRGB `[R, G, B]`.
- **Gamut mapping (`oklch()`, lines 37-46):** Checks `inGamut(linear)` (`[-0.0005, 1.0005]` per channel). If out of gamut, decrements `chroma` by `0.002` until in-gamut or `0`, preserving `L` and `h`.
- **Contrast (`contrast()`, lines 68-78):** Exact WCAG 2.x relative luminance (`0.2126 R + 0.7152 G + 0.0722 B`, piecewise sRGB threshold `0.04045`).
- **Auto-contrast solver (`reach()`, [src/theme/themeRecipes.ts:240-249](/Users/eliyazar/.t3/scratch/2026-12-15-access-this-repo-https-github-6ccc5054/CRMAPP01V_DEV/src/theme/themeRecipes.ts#L240-L249)):** Converts input `color` to OKLCH and steps `L` in `direction * 0.01` increments (clamped to `[0.05, 0.99]`, max `80` steps) until `contrast(current, bg) >= ratio` holds for **every** background in `backgrounds`.

### 2.3 Derivation Algorithm (`resolveTheme()`, [src/theme/themeRecipes.ts:227-545](/Users/eliyazar/.t3/scratch/2026-12-15-access-this-repo-https-github-6ccc5054/CRMAPP01V_DEV/src/theme/themeRecipes.ts#L227-L545))
1. **Neutral ramp (`NEUTRAL_L`, lines 227-237):** 16 steps (`0: 0.993`, `25: 0.982`, `50: 0.968`, `100: 0.948`, `150: 0.928`, `200: 0.903`, `300: 0.85`, `400: 0.72`, `500: 0.6`, `600: 0.52`, `700: 0.43`, `800: 0.33`, `850: 0.27`, `900: 0.225`, `925: 0.205`, `950: 0.18`). Chroma is weighted by lightness: `l > 0.95 ? 0.85 : l < 0.3 ? 1.5 : 1.15`.
2. **Surfaces & text (lines 334-351):**
   - Light: `page=n(50)`, `surface=n(0)`, `subtle=n(25)`, `hover=n(100)`, `sunken=n(100)`, `overlay=surface`, `border=n(200)`, `borderStrong=n(300)`, `divider=n(150)`, `textPrimary=n(900)`.
   - Dark: `page=n(950)`, `surface=n(900)`, `subtle=n(925)`, `hover=n(850)`, `sunken=n(950)`, `overlay=n(850)`, `border=n(800)`, `borderStrong=n(700)`, `divider=n(850)`, `textPrimary=n(25)`.
   - Text tiers solved via `reach()` against all 5 `textSurfaces = [page, surface, subtle, hover, overlay]`:
     - `textSecondary`: target `6.5:1` (from `n(700)` / `n(300)`)
     - `textTertiary`: target `5.5:1` (from `n(600)` / `n(400)`)
     - `textDisabled`: target `4.6:1` (from `n(400)` / `n(600)`)
3. **Off switch track (lines 354-363):** `switchOffTint = mix(textPrimary, surface, 0.22)`. In light mode, pushed down to `>= 3:1` against `[page, surface, subtle, hover]`; `switchOffHover` darkens up to `4` steps (`-0.01 L`) while keeping `contrast(textPrimary, next) >= 4.6`. In dark mode, `switchOffHover = mix(textPrimary, surface, 0.3)`.
4. **Accent ramp (lines 366-376):**
   - `fill`: light = raw `recipe.accent`; dark = `oklch(max(seed.l, 0.74), min(seed.c, 0.15), seed.h)`.
   - `fillHover`: `fill.l + (isLight ? -0.06 : +0.05)`.
   - `accentText`: `reach(fill, textSurfaces, 5.2, dir)`; `accentStrong`: `reach(accentText, [page, surface, subtle], 7, dir)`.
   - `accentSubtle`: light `oklch(0.945, min(c*0.4, 0.045), h)`, dark `oklch(0.32, min(c*0.45, 0.06), h)`.
   - `accentWash`: light `oklch(0.975, min(c*0.22, 0.025), h)`, dark `oklch(0.255, min(c*0.3, 0.04), h)`.
   - `accentLine`: light `oklch(0.84, min(c*0.6, 0.08), h)`, dark `oklch(0.45, min(c*0.6, 0.08), h)`.
   - `onAccent`: `contrast(white, fill) >= 4.5 ? white : n(950)`. `onAccentFill` adjusts `fill` via `reach(..., 4.5)` if `onAccent` misses `4.5:1`.
5. **Chrome (lines 379-403):**
   - Dark mode (`chromeIsDark = true`): OKLCH chrome -> `oklch(min(l, 0.2), c*0.8, h)`; light-kind chrome -> `oklch(0.16, neutral.c*1.4, neutral.h)`.
   - Light mode: OKLCH chrome -> `chromeIsDark = true`, `oklch(l, c, h)`; `'paper'` -> `surface`; `'desk'` -> `oklch(0.955, neutral.c*1.1, h)`; `'tinted'` -> `oklch(0.958, neutral.c*1.6, h)`.
   - Chrome text solved against `[chromeBg]`: `chromeText` (`onDark(0.95)` / `n(900)`), `chromeTextSecondary` (`7:1`), `chromeTextMuted` (`5.5:1`), `chromeTextFaint` (`4.6:1`).
   - `chromeActiveBg`: dark chrome `mix(white, chromeBg, 0.1)`; desk `surface`; otherwise `accentSubtle`.
   - `chromeBorder`: dark chrome `mix(white, chromeBg, 0.1)`; desk without `chromeDivider` = `chromeBg` (borderless); otherwise `border`.
6. **Focus rings (lines 406-407):** `focus` reaches `3:1` on `[page, surface, subtle]`; `chromeFocus` reaches `3:1` on `[chromeBg]`.
7. **Status tones (`statusTokens()`, lines 283-318):** Fixed hues `info: 245` (chroma scale `0.45` — calm steel), `success: 155`, `warning: 70`, `danger: 27` (scale `1.0`). Text reaches `4.6:1` on `[bg, surface]`; solid reaches `4.6:1` against white. `neutral` and `muted` derive from the theme's neutral ramp (no `-solid` token).
8. **Charts (lines 410-418):** Series 1 uses accent seed hue (light `L <= 0.6, C >= 0.1`; dark keeps `fill` if `seed.c >= 0.04` else lifts to `oklch(0.62, 0.065, seed.h)` so near-grey Flint stays coloured). Series 2–6 use `chartHues[i]` and `chartChroma?.[i] ?? 0.12` (scaled by `0.11/0.12` in dark). All 6 reach `>= 3:1` on `[surface]`.
9. **Adaptive slate ramp (lines 422-425, 486-491):** `--ds-slate-50`..`900` flip direction in dark mode so `50` is always faintest fill and `900` is strongest ink. Steps `400..900` are solved via `reach()` against all 5 `textSurfaces` (`400`: `5.2:1`, `500..900`: `5.8:1`).
10. **Elevation (lines 251-281):** Light shadows tint with `oklch(0.22, neutral.c*2, neutral.h)`; dark uses `0, 0, 0` with `3x` alpha capped at `0.6`. Three profiles: `flat`, `soft` (default), `lifted`.

### 2.4 Complete `--ds-*` Token Inventory
**98 generated tokens** emitted per theme × mode in [src/theme/themes.css:6-103](/Users/eliyazar/.t3/scratch/2026-12-15-access-this-repo-https-github-6ccc5054/CRMAPP01V_DEV/src/theme/themes.css#L6-L103):

| Group | Count | Exact Token Names |
|---|---|---|
| Surfaces & Inverse | 8 | `--ds-bg-page`, `--ds-surface`, `--ds-surface-subtle`, `--ds-surface-hover`, `--ds-surface-sunken`, `--ds-surface-overlay`, `--ds-surface-inverse`, `--ds-text-inverse` |
| Borders & Dividers | 3 | `--ds-border`, `--ds-border-strong`, `--ds-divider` |
| Text Tiers | 4 | `--ds-text-primary`, `--ds-text-secondary`, `--ds-text-tertiary`, `--ds-text-disabled` |
| Switch Track | 2 | `--ds-switch-off`, `--ds-switch-off-hover` |
| Accent & Links | 12 | `--ds-accent`, `--ds-accent-hover`, `--ds-accent-text`, `--ds-accent-strong`, `--ds-accent-subtle`, `--ds-accent-wash`, `--ds-accent-line`, `--ds-accent-fill`, `--ds-on-accent`, `--ds-link`, `--ds-link-hover`, `--ds-on-solid` |
| Focus | 2 | `--ds-focus`, `--ds-chrome-focus` |
| Chrome (Header/Sidebar) | 10 | `--ds-chrome-bg`, `--ds-chrome-text`, `--ds-chrome-text-secondary`, `--ds-chrome-text-muted`, `--ds-chrome-text-faint`, `--ds-chrome-border`, `--ds-chrome-hover`, `--ds-chrome-active-bg`, `--ds-chrome-active-text`, `--ds-chrome-mark` |
| Elevation & Scrim | 6 | `--ds-shadow-rgb`, `--ds-scrim`, `--ds-shadow-card`, `--ds-shadow-raised`, `--ds-shadow-overlay`, `--ds-shadow-chrome` |
| Shape, Type & Density | 5 | `--ds-radius-control`, `--ds-radius-card`, `--ds-font-sans`, `--ds-font-display`, `--ds-row-height` |
| Status (6 tones) | 28 | `--ds-status-{info,success,warning,danger}-{bg,border,text,dot,solid}` (20); `--ds-status-{neutral,muted}-{bg,border,text,dot}` (8) |
| Charts | 8 | `--ds-chart-1`..`--ds-chart-6`, `--ds-chart-grid`, `--ds-chart-axis` |
| Adaptive Slate Ramp | 10 | `--ds-slate-50`, `--ds-slate-100`, `--ds-slate-200`, `--ds-slate-300`, `--ds-slate-400`, `--ds-slate-500`, `--ds-slate-600`, `--ds-slate-700`, `--ds-slate-800`, `--ds-slate-900` |

**9 non-generated `--ds-*` tokens** declared in [src/tokens.css:378-393](/Users/eliyazar/.t3/scratch/2026-12-15-access-this-repo-https-github-6ccc5054/CRMAPP01V_DEV/src/tokens.css#L378-L393):
- `--ds-negative-text` (re-aliased in `themeAliases.css:92` to `var(--ds-status-danger-text)`)
- `--ds-focus-ring` (re-aliased in `themeAliases.css:181` to `0 0 0 2px var(--ds-focus)`)
- Button contract: `--ds-btn-height` (`40px`), `--ds-btn-height-command` (`36px`), `--ds-btn-height-touch` (`44px`), `--ds-btn-radius` (`var(--ds-radius-control)`), `--ds-btn-primary-bg` (`var(--color-gold)`), `--ds-btn-primary-bg-hover` (`var(--color-gold-hover)`), `--ds-btn-primary-fg` (`var(--ds-on-accent, var(--color-white))`)

### 2.5 CSS Scoping & Print Safety
Emitted by `buildThemeCss()` ([src/theme/themeRecipes.ts:553-576](/Users/eliyazar/.t3/scratch/2026-12-15-access-this-repo-https-github-6ccc5054/CRMAPP01V_DEV/src/theme/themeRecipes.ts#L553-L576)):
- Baseline (zero specificity): `:where(:root) { ... }`
- Light mode per theme (specificity `0,2,1`): `html:root[data-theme='<id>'] { ... }`
- Dark mode per theme (screen-only, specificity `0,3,1`):
  ```css
  @media screen {
    html:root[data-theme='<id>'][data-mode='dark'] { ... }
  }
  ```
  Wrapping dark mode in `@media screen` guarantees print output always resolves light tokens.
- Seasonal overlay: `html:root[data-theme='cny'] { ... }` (note: omits `--ds-shadow-rgb`, `--ds-scrim`, `--ds-shadow-raised`, `--ds-shadow-chrome`, `--ds-font-sans`, `--ds-row-height`, inheriting them from `:where(:root)`).

---

## 3. Aliases, Cascade Order, and Component Signatures

### 3.1 Global Stylesheet Import Order
Defined in [src/index.tsx:1-14](/Users/eliyazar/.t3/scratch/2026-12-15-access-this-repo-https-github-6ccc5054/CRMAPP01V_DEV/src/index.tsx#L1-L14):
1. `tokens.css` (legacy `:root` defaults + non-generated `--ds-*` button tokens; used by custom blooms)
2. `index.css` (imports Tailwind base/components/utilities, `date-picker.css`, `notification.css`, `toggle-group.css`, `collapse-frame.css`, `theme/internalTokens.css`; contains bloom rules, picker CSS, `data-theme-swapping`, reduced motion)
3. `adminWorkspace.css`, `select-picker.css`, `sidebar-select-motion.css` (View Transitions), `motion-polish.css`
4. `styles/design-system.css` (v2 neutral component rules, focus rings, StatusBadge, list toolbar container queries, button contract)
5. `theme/themes.css` (generated `--ds-*` per theme × mode)
6. `theme/themeAliases.css` (legacy aliases -> `--ds-*`, Tier-3 component hooks, per-theme signatures)
7. `theme/pixelTheme.css` (`[data-theme='pixel']` signature)
8. `themes/cny/cny.css` (`[data-theme='cny'][data-mode]` signature)
9. `theme/compactDensity.css` (`[data-density='compact']`, currently gated off by `COMPACT_DENSITY_ENABLED = false`)

### 3.2 `src/theme/themeAliases.css` Mappings
Scoped to `html:root[data-theme]:not([data-theme='bloom'])` ([src/theme/themeAliases.css:18-285](/Users/eliyazar/.t3/scratch/2026-12-15-access-this-repo-https-github-6ccc5054/CRMAPP01V_DEV/src/theme/themeAliases.css#L18-L285)), excluding custom blooms (which keep their own `color-mix()` liquid-glass palette in `src/index.css:12716-12884`):
- **Accent:** `--color-gold*`, `--color-accessible-gold*`, `--color-gold-light/soft` -> `--ds-accent*`
- **Surfaces/text/slate:** `--color-white` -> `--ds-surface`, `--color-charcoal` -> `--ds-text-primary`, `--color-cream` -> `--ds-bg-page`, `--color-warm-border*` -> `--ds-border`/`--ds-divider`, `--color-muted-bg` -> `--ds-surface-subtle`, `--color-label-text`/`secondary-text` -> `--ds-text-tertiary`/`secondary`, `--color-slate-50..900` -> `--ds-slate-50..900`, `--color-disabled-*`, scrollbars
- **Tables:** `--color-table-header-*`, `--color-subgrid-thead-*`, `--internal-table-row-*`, `--gbcr-list-row-height: var(--ds-row-height)`
- **Feedback/status:** `--color-feedback-*`, `--internal-alert-*`, `--internal-warning-*`, `--internal-danger-*`, `--cockpit-rail-*`, `--color-progress-*`, `--ds-negative-text` -> `--ds-status-*`
- **Controls:** `--internal-input-*`, `--internal-command-*`, `--internal-tab-muted`, `--internal-dropdown-selected-*`, `--internal-admin-*`, `--internal-lease-modal-*`
- **Shape/elevation/focus:** `--radius-sm/md` -> `--ds-radius-control`, `--radius-lg/xl` -> `--ds-radius-card`, `--shadow-card-*` -> `--ds-shadow-*`, `--focus-ring-color` -> `--ds-focus`, `--ds-focus-ring: 0 0 0 2px var(--ds-focus)`, `--modal-mask-*` -> `--ds-scrim`
- **Chrome:** `--header-*`, `--chrome-text-1..4`, `--chrome-gold-*`, `--internal-sidebar-link-*`, `--shadow-chrome-*` -> `--ds-chrome-*` (overlays use `color-mix(in srgb, var(--ds-chrome-text) 4%|7%|10%|15%, transparent)`)
- **Charts & editorial bar:** `--chart-series-1..6`, `--dashboard-status-*`, `--dashboard-chart-*`, `--journey-connector*`, `--ab-*` -> `--ds-chart-*` / `--ds-status-*`
- **Dark-mode screen block (`@media screen`, lines 277-285):** Sets `color-scheme: dark` and pins `--ai-panel-bg` / `--ai-panel-bg-light` to `--ds-surface-sunken` / `--ds-surface-hover` so dark assistant surfaces do not invert to near-white.

### 3.3 Shared Tier-3 Component Rules (`themeAliases.css:287-369`)
- `body` and `.gbcr-app .ant-layout`: `background: var(--ds-bg-page); color: var(--ds-text-primary); font-family: var(--ds-font-sans)`.
- Chrome (`.ant-layout-sider`, `.crm-app-header-shell`, `.crm-sidebar-brand-header`): `background: var(--ds-chrome-bg); border-color: var(--ds-chrome-border)`; active rail uses `--ds-chrome-mark`.
- Cards/panels (`.ant-card`, `.crm-surface`, `.crm-section-card`): `--ds-surface`, `--ds-border`, `--ds-radius-card`, `--ds-shadow-card`.
- Overlays (modals, drawers, popovers, dropdowns, selects, pickers): `--ds-surface-overlay`, `--ds-text-primary`, `--ds-shadow-overlay`.
- Display face (`.crm-page-title`, `.crm-kpi-value`, `.dashboard-kpi-card__value`, `.ant-statistic-content-value`, `.crm-display-text`): `font-family: var(--ds-font-display)`.
- Recharts SVG attributes: `.recharts-cartesian-grid line { stroke: var(--ds-chart-grid) }`, `.recharts-cartesian-axis-tick-value { fill: var(--ds-chart-axis) }`, dark tooltip ink `--ds-text-primary`.

### 3.4 Per-Theme Signatures (Beyond Tokens)
Defined in [src/theme/themeAliases.css:371-415](/Users/eliyazar/.t3/scratch/2026-12-15-access-this-repo-https-github-6ccc5054/CRMAPP01V_DEV/src/theme/themeAliases.css#L371-L415):
- **`materialist`:** Brass hairline under header (`border-bottom: 1px solid color-mix(in srgb, var(--ds-accent) 35%, var(--ds-chrome-border))`) and table header bottom rule (`30%` accent mix over `--ds-border`).
- **`vault` & `dark`:** Accent waterline under header (`color-mix(in srgb, var(--ds-chrome-mark) 45%, var(--ds-chrome-bg))`).
- **`flint`:** Hides sidebar brand glow/accent (`::after`, `__accent`) in light mode only (`:not([data-mode='dark'])`) because near-black accent reads as a smudge on a light desk; removes off-screen skip-link shadow when unfocused.
- **`pink`:** Pill-shaped (`999px`) buttons, segmented controls (with outer-corner rounding on first/last segment items), and status badges; table headers tinted with `--ds-accent-wash`.
- **`mineral` & `plum`:** Pure token themes (no extra rules in `themeAliases.css`).
- **`pixel` & `cny`:** Extensive dedicated stylesheets (`pixelTheme.css`, `cny.css`); detailed in Section 6.

### 3.5 Tailwind v3 & AntD Bridges
- **Tailwind ([tailwind.config.js:2-135](/Users/eliyazar/.t3/scratch/2026-12-15-access-this-repo-https-github-6ccc5054/CRMAPP01V_DEV/tailwind.config.js#L2-L135)):** Wraps tokens with `tokenAlpha = (t) => "color-mix(in srgb, var(${t}) calc(<alpha-value> * 100%), transparent)"` so `/opacity` modifiers work on CSS variables. Exposes `surface.{DEFAULT,subtle,hover,page,inverse}`, `on-accent`, `on-inverse`, `on-solid`, `{danger,warning,success,info}.{bg,border,dot,solid,text}`, `brand.*`, `ui.*`, `slate.*`, `cny.*`, and `--radius-*`.
- **Ant Design ([src/theme/antdTheme.ts:87-525](/Users/eliyazar/.t3/scratch/2026-12-15-access-this-repo-https-github-6ccc5054/CRMAPP01V_DEV/src/theme/antdTheme.ts#L87-L525)):** Not needed in FleetOps (no antd), but notable patterns: reads `getComputedStyle(document.documentElement)` **once** per build, toggles `darkAlgorithm` from `data-mode="dark"`, sets `motion: !prefersReducedMotion`, and sets `colorTextDisabled` / `colorBgContainerDisabled` from `--ds-text-disabled` / `--ds-surface-hover` instead of opacity fades.

---

## 4. Runtime Architecture

### 4.1 Persistence (Local vs Server)
| Key | Store | Owner | Format / Notes |
|---|---|---|---|
| `gbcr-theme` | `localStorage` | `themeContext.ts:72` | Active `ThemeMode` (`ThemeId \| 'bloom'`). **Device-local only** (never sent to server). |
| `gbcr-color-mode` | `localStorage` | `themeContext.ts:40` | `'light' \| 'dark' \| 'system'`. **Device-local only**. |
| `gbcr-theme-default` | `localStorage` | `themeContext.ts:85` | One-time default rollout marker (`'materialist'`). |
| `gbcr-active-bloom` | `localStorage` | `bloom.ts:18` | Cached JSON of active `Bloom` `{ id, name, seed, warmth, depth }`. Saved library `customBlooms` lives in DB via `workspacePreferences`. |
| `gbcr-cny-2027-policy` | `localStorage` | `cny/schedule.ts:3` | Boot cache of server CNY schedule `{ mode, start, end }` (DB-backed in `crm.app_settings` key `cny_2027`). |
| `gbcr-cny-2027:<userId>` | `localStorage` | `cny/schedule.ts:4` | Personal CNY choice (`'auto' \| 'on' \| 'off'`), plus `:dismissed` (`'1'`) and `:shown:<userId>:<record>:<id>` (`'1'`). |

### 4.2 Pre-Paint Script (`index.html:18-76`)
Inline synchronous IIFE in `<head>` mirrors `readStoredTheme()`, `resolveColorMode()`, and `applyTheme()`:
1. **Default rollout migration (`adoptCurrentDefaultTheme`):** If `gbcr-theme-default !== 'materialist'`, computes `autoSaved = marker === null ? 'dark' : marker === 'coachline' ? 'coachline' : null`. If stored theme is `null` or equals `autoSaved`, upgrades `gbcr-theme` to `'materialist'`. Sets `gbcr-theme-default = 'materialist'`. Preserves explicit picks (including `dark` chosen during the `coachline` release).
2. **Retired-id migration:** Maps 18 retired IDs in `RETIRED_THEME_MAP` (`themeRecipes.ts:199-218`) and writes the migrated ID back to `localStorage`:
   - `light`, `coachline`, `ledger` -> `flint`
   - `harbour`, `midnight`, `graphite` -> `dark`
   - `emerald`, `sage`, `forest` -> `vault`
   - `teal`, `ocean`, `sky` -> `mineral`
   - `indigo` -> `plum`
   - `lavender`, `ruby`, `rosegold` -> `pink`
   - `copper`, `sunset` -> `materialist`
3. **Bloom validation:** If `stored === 'bloom'`, validates `gbcr-active-bloom` (`id`, `name`, 6-digit hex `seed`, finite `warmth` and `depth`); invalid record falls back to default.
4. **Desktop-only guard:** If `theme` is in `desktopOnly = ['pixel']` and device is touch-first (`matchMedia('(pointer: coarse)').matches || (/Mac/.test(navigator.platform || '') && (navigator.maxTouchPoints || 0) > 1)`), falls back to `'materialist'` (without overwriting `localStorage`).
5. **Color mode:** If `theme !== 'bloom'`, reads `gbcr-color-mode` (`'dark'`, or `'system'` resolved via `(prefers-color-scheme: dark)`). Blooms force `'light'`.
6. **DOM attributes stamped before first paint:**
   ```js
   root.setAttribute('data-theme', theme);
   root.setAttribute('data-mode', mode);
   root.setAttribute('data-chrome', mode === 'dark' || darkChrome.indexOf(theme) !== -1 ? 'dark' : 'light');
   root.style.colorScheme = mode;
   ```
   (`darkChrome = ['dark', 'vault', 'plum']`).
7. On JS boot (`src/index.tsx:25`), `initializeThemeOnBoot()` (`src/theme/useTheme.ts:16-20`) runs before `createRoot().render()`, applying `'cny'` if `shouldCelebrate(readPolicy(), 'auto', dayInSingapore())` is true (using cached policy for login).

### 4.3 `ThemeProvider`, Light/Dark/System, Print, and Cross-Tab Sync
Defined in [src/theme/ThemeProvider.tsx:22-225](/Users/eliyazar/.t3/scratch/2026-12-15-access-this-repo-https-github-6ccc5054/CRMAPP01V_DEV/src/theme/ThemeProvider.tsx#L22-L225) and [src/theme/themeContext.ts:112-215](/Users/eliyazar/.t3/scratch/2026-12-15-access-this-repo-https-github-6ccc5054/CRMAPP01V_DEV/src/theme/themeContext.ts#L112-L215):
- **Effective theme & mode:** `resolvedMode = (printing || festive) ? 'light' : resolveColorMode(theme, colorMode)`. `effectiveTheme = (festive && !printing) ? 'cny' : (previewTheme ?? theme)`.
- **OS `system` tracking (lines 86-92):** Subscribes to `matchMedia('(prefers-color-scheme: dark)')` `'change'` only when `colorMode === 'system'`, bumping `systemNonce`.
- **Print handling (lines 94-116):** On `beforeprint`, synchronously calls `applyTheme(current, 'light', { animate: false })` and `flushSync(() => setPrinting(true))` so CSS + JS-computed styles print light; `afterprint` restores `printing = false`.
- **Coalesced writes ([src/theme/themeStorageWrites.ts:1-45](/Users/eliyazar/.t3/scratch/2026-12-15-access-this-repo-https-github-6ccc5054/CRMAPP01V_DEV/src/theme/themeStorageWrites.ts#L1-L45)):** Mouse picks write immediately (`defer = false`). Arrow-key cycling passes `{ animate: false, deferWrite: true }`, batching writes into one `requestAnimationFrame`. `flushThemeWrites()` runs on picker close, unmount, and `window.addEventListener('pagehide', ...)`.
- **Cross-tab sync (`storage` listener, lines 118-164):**
  - `event.key === null` (`localStorage.clear()`): clears `appliedBloom`, calls `flushThemeWrites()` first (so a pending local arrow-key write is not clobbered), then re-reads theme & colorMode and bumps `bloomNonce`.
  - `event.key === STORAGE_KEY`: flushes pending writes, clears preview, re-runs `readStoredTheme()` (enforcing device, retired-id, and bloom checks).
  - `event.key === COLOR_MODE_STORAGE_KEY`: re-reads `readStoredColorMode()`.
  - `event.key === ACTIVE_BLOOM_STORAGE_KEY`: clears `appliedBloom`, flushes pending writes first, re-reads `readStoredTheme()`, bumps `bloomNonce` (so deleted bloom falls back cleanly).
- **`meta[name="theme-color"]` sync ([src/App.tsx:130-158](/Users/eliyazar/.t3/scratch/2026-12-15-access-this-repo-https-github-6ccc5054/CRMAPP01V_DEV/src/App.tsx#L130-L158)):** `useSyncExternalStore` backed by a `MutationObserver` on `<html>` (`['data-theme', 'data-mode', 'style']`) updates `meta[name="theme-color"]` to `--ds-chrome-bg` only after the DOM attributes actually mutate (avoiding stale reads during View Transitions).

### 4.4 Cross-Fade & "No Flash on Switch" Fix
Implemented in [src/theme/themeContext.ts:133-194](/Users/eliyazar/.t3/scratch/2026-12-15-access-this-repo-https-github-6ccc5054/CRMAPP01V_DEV/src/theme/themeContext.ts#L133-L194), [src/index.css:28-32](/Users/eliyazar/.t3/scratch/2026-12-15-access-this-repo-https-github-6ccc5054/CRMAPP01V_DEV/src/index.css#L28-L32), and [src/sidebar-select-motion.css:98-108](/Users/eliyazar/.t3/scratch/2026-12-15-access-this-repo-https-github-6ccc5054/CRMAPP01V_DEV/src/sidebar-select-motion.css#L98-L108):
1. **Light <-> Dark mode switch (no cross-fade, 2-frame transition freeze):**
   - When `animate && root.dataset.mode !== undefined && root.dataset.mode !== colorMode`, `applyTheme()` sets `data-theme-swapping=""` on `<html>`, calls `swapTheme()` synchronously, and removes `data-theme-swapping` after **two `requestAnimationFrame`s**.
   - CSS rule (`src/index.css:28-32`):
     ```css
     html[data-theme-swapping] *,
     html[data-theme-swapping] *::before,
     html[data-theme-swapping] *::after { transition: none !important; }
     ```
   - Why: prevents ~150 ms hover transitions on surfaces from lagging behind instant text flips (which previously dropped contrast below 3:1 on frame 1 of 34/96 light/dark switches) and avoids a grey-on-grey View Transition midpoint between inverse palettes.
2. **Same-mode theme switch (160 ms View Transition cross-fade):**
   - Uses `document.startViewTransition(swapTheme)` unless `!animate` (keyboard cycling, boot, storage echo, print), no-op, unsupported, or `prefers-reduced-motion: reduce`.
   - `applySequence` monotonic counter guards `swapTheme()` so an aborted/superseded async View Transition callback cannot overwrite a newer synchronous keyboard switch.
   - `transition.ready?.catch(...)` swallows `AbortError` when rapid clicks supersede a running transition.
   - **Picker-safe View Transition scoping (`sidebar-select-motion.css:100-103`):**
     ```css
     html:has(.crm-theme-panel) { view-transition-name: none; }
     html:has(.crm-theme-panel) #main-content { view-transition-name: crm-theme-body; }
     html:has(.crm-theme-panel)::view-transition { pointer-events: none; }
     ::view-transition-group(crm-theme-body) { animation-duration: 160ms; }
     ```
     Snapshots only `#main-content` rather than root so the header/picker stays interactive during the cross-fade.

### 4.5 Font Loading Strategy
| Font | Host | Loaded When | Declaration |
|---|---|---|---|
| **Inter** (400/500/600/700), **Inter Tight** (400/500/600), **Fraunces** (opsz 9..144, 300/400 + italic) | Google Fonts (`fonts.googleapis.com`) | Always (via `<link rel="stylesheet">` in `index.html:77-82`) | `index.html:80-82` |
| **Jersey 20** (`'GBCRM Pixel'`, Latin subset, 5,956 B) | Self-hosted (`public/pixel/jersey-20-latin.woff2`) | **Only when `[data-theme='pixel']` is active** (browser fetches `@font-face` only when matched by a painted element) | `src/theme/pixelTheme.css:21-31` (`size-adjust: 122%; ascent-override: 90%; descent-override: 22%; line-gap-override: 0%; font-weight: 400 700`) |
| **Cormorant Garamond 600** (`'CNY Display'`, 16,648 B) & **Ma Shan Zheng** (`'CNY Brush'`, 13,408 B) | Self-hosted (`src/themes/cny/fonts/display.woff2`, `brush.woff2`) | **Only when CNY is active** (`CnyThemeProvider.tsx:88-97` dynamically appends `<link rel="preload" as="font" type="font/woff2" crossorigin="anonymous">` and removes them on cleanup) | `src/themes/cny/cny.css:1-13` |

*(Note: FleetOps already self-hosts `InterTight-latin.woff2`, `Fraunces-latin.woff2`, and `JetBrainsMono-latin.woff2` via `next/font/local` — see Section 8.)*

---

## 5. Picker UI & Settings Controls

### 5.1 Header Theme Picker (`src/components/layout/ThemeSwitcher.tsx` + `src/index.css:4981-5312`)
- **Pattern:** Non-modal, stay-open panel (`role="dialog"`, `aria-label="Appearance and theme"`, `width: 344px`, `hidden={!open}`) anchored beneath the header palette button (`aria-haspopup="dialog"`, `aria-expanded={open}`, `aria-controls={panelId}`, `aria-label="Theme: <activeLabel>, <modeLabel>. Choose a theme."`). Note: `AppHeader` hides the button below `768px` (mobile uses Settings + mobile account menu for CNY).
- **Structure inside the panel:**
  1. `<CnyChoice />` (only when `CnyContext` is mounted): `<fieldset className="crm-tp-group">` with legend `"Chinese New Year 2027"`, 3-column radio group (`Auto` / `On` / `Off`, `data-tp-group="festival"`), disabled with `"Set by your administrator."` when admin forces `on`/`off`.
  2. **Appearance `<fieldset>`:** Legend `"Appearance"`, 3-column segmented native radio group (`data-tp-group="mode"`, `Light` / `Dark` / `System`, where `system` has `aria-label="Match system"`). Custom inline 24px stroke SVG icons (sun/moon/monitor). When a custom bloom is selected, `Dark` and `System` are `disabled` + `aria-disabled` with `aria-describedby` pointing to `"Blooms are light only."`, and `Light` is shown checked without altering the stored `colorMode` preference.
  3. **Theme `<fieldset>`:** Legend `"Theme"`, 4-column grid (`.crm-tp-looks`) of mini-page tiles:
     - Standard looks (`availableThemeOptions().filter(o => !o.special)`) + device-active bloom tile (if present in `localStorage`).
     - If any special look is available on this device: a visual divider/heading `<div className="crm-tp-sublabel" aria-hidden="true">Special</div>` followed by a second `.crm-tp-looks` 4-column grid. **Both grids share the exact same radio `name={`${id}-look`}`** (`data-tp-group="look"`), so keyboard users have **one Tab stop** and arrow keys cycle seamlessly across Standard -> Bloom -> Special.
- **Native radio overlay technique (`index.css:5080-5089`):** `<input type="radio" className="crm-tp-input">` is `position: absolute; inset: 0; opacity: 0; width: 100%; height: 100%` (never `display: none` or `visibility: hidden`, preserving tab order and full-tile hit area).
- **Selection & focus styling (contrast-safe):**
  - Selected tile: `outline: 2px solid var(--ds-text-primary); outline-offset: 2px`, corner check badge (`--ds-surface` check on `--ds-text-primary` circle), bold name. **Never uses accent colour** (tested in `themeTokens.test.ts:61-62` because pale accents fail contrast).
  - Keyboard focus: `outline: 2px dashed var(--ds-focus)` on tiles; `2px solid var(--ds-focus)` on segments.
  - Mini-page border: `1px solid var(--ds-text-tertiary)` (keeps pale looks visible on light panels) with `forced-color-adjust: none`.
  - `@media (forced-colors: active)`: switches selection to `Highlight` and focus ring to `CanvasText`.
- **Keyboard, Focus & Edge-Case Handling (`ThemeSwitcher.tsx:157-271`):**
  - **Open:** `ArrowDown` on trigger button or click opens panel; `useLayoutEffect` focuses first enabled checked radio in reading order (`festival` -> `mode`).
  - **Keyboard vs mouse change:** `onPanelKeyDown` sets `keyboardRef.current = true` on `Arrow*` or `' '` -> passes `{ animate: false, deferWrite: true }`. `onPointerDown` clears `keyboardRef.current`.
  - **Safari radio focus fix (`onOptionClick`, lines 253-256):** Calls `event.currentTarget.focus({ preventScroll: true })` on pointer click so focus ring doesn't linger on a previously focused radio.
  - **Empty-area clicks (`tabIndex={-1}` on `.crm-theme-panel`, `.crm-theme-panel:focus { outline: none }`):** Clicking legends, gaps, or disabled segments keeps focus inside the panel so `Esc` still closes it.
  - **Close triggers:** `Esc` (closes & returns focus to trigger button), clicking trigger button again, Tab out (`onBlur` checks `!event.currentTarget.contains(relatedTarget)`), or outside `pointerdown` (capture phase).
  - **Second click during View Transition (`lines 182-196`):** Chrome routes clicks during a root transition to `document.documentElement`. `onPointerDown` checks `pointerIsOver(panelRef)` / `pointerIsOver(buttonRef)` via `getBoundingClientRect()`; if over either, keeps panel open and restores focus on next rAF.
  - **Cross-tab bloom removal:** `useEffect([bloomNonce])` refreshes `activeBloom`; `useLayoutEffect` moves focus to the checked look if the removed bloom tile dropped focus to `document.body`.

### 5.2 Recipe-Driven Mini-Page Previews (`themeRecipes.ts:593-671` & `themePreviews.ts`)
- Generated at build/generate time by `buildThemePreviews()` directly from `resolveTheme(recipe, mode).tokens` for both `light` and `dark`:
  - `chrome`: `--ds-chrome-bg`
  - `page`: `--ds-bg-page`
  - `surface`: `--ds-surface`
  - `accent`: `--ds-accent`
  - `line`: `--ds-border-strong`
  - `radius`: `recipe.radius.card === 0 ? 0 : Math.max(2, Math.round(recipe.radius.card * 0.6))` (Flint `2px`, Mineral/Dark `5px`, Materialist/Vault `6px`, Plum `7px`, Pink `8px`, Pixel `0px`).
- `ThemeSwitcher` passes these 6 values as inline CSS vars (`--crm-tp-chrome`, `--crm-tp-page`, `--crm-tp-surface`, `--crm-tp-accent`, `--crm-tp-line`, `--crm-tp-radius`) to `<MiniPage />`, which renders a `46px`-tall miniature chrome bar (`24%`), sidebar rail (`16%`), and page with one card containing an accent bar + two text lines.
- Previews follow `previewMode` (`resolvedMode`, or saved user preference's resolved mode while CNY is active so dark-mode users still see dark previews).
- Bloom previews pass only `--crm-tp-accent: clampSeed(bloom.seed)`; CSS derives surface/page/chrome/line via `color-mix(in oklab, var(--crm-tp-accent) 2%|7%|13%|24%, var(--ds-on-solid))`.

### 5.3 Settings Page Controls (`src/pages/Settings.tsx:165-335`)
- **Appearance `<SurfacePanel>`:**
  - **Theme `<Select id="settings-theme">`:** Grouped options: `"On this device"` (if unsaved device bloom), `"My blooms"` (DB-saved blooms), `"Standard"` (non-special looks from `availableThemeOptions()`), and `"Special themes"` (special looks, omitted on touch-first devices).
  - **"Customize bloom…"** button opening `BloomStudioModal`.
  - **Light or dark `<Select id="settings-mode">`:** `COLOR_MODE_OPTIONS` (`Light`, `Dark`, `Match system`), disabled when `theme === 'bloom'`.
  - When CNY is active (`effectiveTheme === 'cny'`), panel description notes: *"Chinese New Year is active in light mode. Your theme and appearance choices take effect when it ends."*

---

## 6. Special Looks

### 6.1 Pixel Quest (`pixel`, commit `65bb0a67`)
- **Recipe:** `special: true`, `desktopOnly: true`, accent `[24, 106, 214]`, neutral `{ h: 235, c: 0.014 }`, chrome `'tinted'`, radius `0 / 0`, elevation `'flat'`, display font `PIXEL_FONT`.
- **Files & Assets:**
  - Stylesheet: [src/theme/pixelTheme.css](/Users/eliyazar/.t3/scratch/2026-12-15-access-this-repo-https-github-6ccc5054/CRMAPP01V_DEV/src/theme/pixelTheme.css) (761 lines; every rule prefixed with `html:root[data-theme='pixel']`, zero colour literals — tokens and `color-mix()` only)
  - Mascot on status steps: [src/components/common/PixelStepsMascot.tsx](/Users/eliyazar/.t3/scratch/2026-12-15-access-this-repo-https-github-6ccc5054/CRMAPP01V_DEV/src/components/common/PixelStepsMascot.tsx), [src/components/common/pixelMascotPose.ts](/Users/eliyazar/.t3/scratch/2026-12-15-access-this-repo-https-github-6ccc5054/CRMAPP01V_DEV/src/components/common/pixelMascotPose.ts), mounted inside [src/components/common/ApprovalWorkflowSteps.tsx:127-133](/Users/eliyazar/.t3/scratch/2026-12-15-access-this-repo-https-github-6ccc5054/CRMAPP01V_DEV/src/components/common/ApprovalWorkflowSteps.tsx#L127-L133)
  - Win moment toast & event bus: [src/theme/pixelWinMoment.ts](/Users/eliyazar/.t3/scratch/2026-12-15-access-this-repo-https-github-6ccc5054/CRMAPP01V_DEV/src/theme/pixelWinMoment.ts) (`CustomEvent('gbcr:pixel-win')`), [src/components/common/PixelWinToast.tsx](/Users/eliyazar/.t3/scratch/2026-12-15-access-this-repo-https-github-6ccc5054/CRMAPP01V_DEV/src/components/common/PixelWinToast.tsx), mounted in [src/components/layout/AppLayout.tsx:102](/Users/eliyazar/.t3/scratch/2026-12-15-access-this-repo-https-github-6ccc5054/CRMAPP01V_DEV/src/components/layout/AppLayout.tsx#L102) only when `effectiveTheme === 'pixel'`
  - Assets in `public/pixel/`:
    - `jersey-20-latin.woff2` (5,956 B) + licence `OFL-Jersey20.txt` (**SIL Open Font License 1.1**, Copyright 2023 The Soft Type Project Authors / Sarah Cadigan-Fried)
    - `clouds-header-light.svg` (276 B), `clouds-header-dark.svg` (336 B) — 320×56 repeating pixel clouds (dark adds stars)
    - `clouds-sidebar-light.svg` (371 B), `clouds-sidebar-dark.svg` (463 B) — 240×220 repeating pixel clouds
    - `goldie-light.svg` (4,391 B), `goldie-dark.svg` (4,418 B) — original 80×16 (5× 16×16 frames: walk A, walk B, idle, cheer, sad) pixel bell sprite sheet; drawn at 2× (`32×32`) on steps and 3× (`48×48`) on win toast with `image-rendering: pixelated`. Original artwork (no third-party licence).
- **What it decorates:**
  - **Typography (lines 36-62):** Applies `GBCRM Pixel` only to headings, buttons, dropdown labels, nav items, tabs, segments, form labels, captions, table headers, and step titles (`>= 12px`). Explicitly pins data back to Inter (`--ds-font-sans`) with doubled `[data-theme][data-theme]` specificity: KPI numbers, money, record titles/IDs, table cells, inputs, selects, pickers, badges, `<kbd>`, micro text. Excludes `.obsidian-login *` and `.crm-session-lock-screen *`.
  - **Notched 2px buttons (lines 70-210):** Transparent 2px border + `padding-box` background + `::before`/`::after` drawing 4 edges short of corners (pixel notch) + inset bevel shadow; preserves exact layout box dimensions (`40px` alignment). Hover deepens bevel (`4px`), `:active` flips bevel and drops label 1px without `scale()`, disabled is flat neutral (`opacity: 1`).
  - **Square controls & geometry (lines 213-365):** 2px frames on inputs/selects/pickers via `1px border + 1px inset shadow` (preserves 40px height); universal `border-radius: 0 !important` rule excluding theme previews (`.crm-tp-preview`, `.crm-tp-p-card`), loading spinners, login, and session lock.
  - **Cards & overlays (lines 368-394):** Hard pixel drop shadows (`2px 2px 0 0 var(--ds-border)` on outer cards; `4px 4px 0 0` + 2px border on overlays).
  - **Sky chrome (lines 397-438):** Repeating cloud SVGs on header and sidebar (light sky / dark night sky). Active sidebar row becomes a floating bordered tile with 4px square rail. Disables button click ripples (`.crm-ripple-host { display: none }`).
  - **Goldie on status steps (lines 453-662):** Replaces step connectors with a dashed ahead line + grass-over-earth walked strip; measures `.ant-steps-item-icon` centres with `ResizeObserver` + `document.fonts.ready`; walks 1 leg (`1000ms`), hides underlying block on settle (`data-pixel-settled-at`), cheers next to a chequered flag when all `finish`, or sits grey under a CSS `box-shadow` pixel raincloud on `error`.
  - **Win moment (`PixelWinToast`, lines 665-761):** Fixed bottom-centre `340×140` non-interactive (`aria-hidden`, `pointer-events: none`) card for `1150ms` (`1000ms` still card under reduced motion) with 16 stepped-animation pixel confetti squares.
- **Reduced motion & accessibility:** Under `prefers-reduced-motion: reduce`, `PixelStepsRail` sets `walking = false` (no walk, no hop) and `PixelWinToast` renders `.crm-pixel-win--still` (no confetti, no fade animation). All decorative overlays are `aria-hidden="true"` and `pointer-events: none`.
- **Generic vs CRM-specific:**
  - *Generic (portable directly):* `pixel` recipe, `desktopOnly` touch-first guard, Jersey 20 font + OFL licence, typography split rules, notched pixel buttons, 2px square inputs/controls/cards/overlays, sky/night cloud chrome SVGs, `PixelWinToast` shell + `pixelWinMoment.ts` event bus.
  - *CRM-specific:* `PixelStepsRail` wired to AntD `<Steps>` inside `ApprovalWorkflowSteps` (Draft/Awaiting/Approved/Closed/Rejected/Cancelled), and the 3 `triggerPixelWin` call sites (`Orders.tsx:367` bulk approve, `useOrderDetail.ts:532` single approve, `useOpportunityDetailActions.tsx:730` Won save). FleetOps can wire `PixelStepsRail` to any FleetOps stepper and `triggerPixelWin` to FleetOps milestones (e.g. job completion / recovery closed) or omit them.

### 6.2 Year of the Goat (`cny`, release 1.2.1 `dcc3bc1d`) & CNY Selection Lanterns (release 1.2.2 `8a13f057`)
- **Architecture:** **Seasonal overlay**, NOT a `ThemeId` in `THEME_RECIPES`. Never overwrites `gbcr-theme` or `gbcr-color-mode`. `CnyThemeProvider` wraps `<ThemeProvider festive={active}>` ([src/App.tsx:173](/Users/eliyazar/.t3/scratch/2026-12-15-access-this-repo-https-github-6ccc5054/CRMAPP01V_DEV/src/App.tsx#L173)), which paints `data-theme="cny"`, `data-mode="light"`, `data-chrome="dark"` while active (print temporarily restores the user's underlying theme in light mode).
- **Schedule & Precedence ([shared/cny-settings.ts](/Users/eliyazar/.t3/scratch/2026-12-15-access-this-repo-https-github-6ccc5054/CRMAPP01V_DEV/shared/cny-settings.ts), [src/themes/cny/schedule.ts](/Users/eliyazar/.t3/scratch/2026-12-15-access-this-repo-https-github-6ccc5054/CRMAPP01V_DEV/src/themes/cny/schedule.ts), [server/cny-settings.ts](/Users/eliyazar/.t3/scratch/2026-12-15-access-this-repo-https-github-6ccc5054/CRMAPP01V_DEV/server/cny-settings.ts)):**
  - Default SGT inclusive window: `2027-01-20` through `2027-02-20` (`CNY_DEFAULTS`).
  - Precedence: Admin `on` / `off` overrides everyone (including Login) > User choice (`auto`/`on`/`off`) in `localStorage` > SGT date window (`dayInSingapore()`, scheduled rollover timer via `untilTomorrow() + 20ms` + `visibilitychange` refresh).
  - Server endpoints (`server/index.ts:3922-3940`): public `GET /api/settings/cny` (30s in-memory cache, preloaded on boot via `preloadCnyPolicy()`), admin-only `PATCH /api/admin/settings/cny` stored as single JSON row `setting_key = 'cny_2027'` in `crm.app_settings`.
  - Countdown to `2027-02-06`: `"N day(s) to CNY"` before, `"Day 1..15 of the New Year"` on Feb 6–20, empty after. 5 rotating bilingual daily blessings (`dailyBlessing()`).
- **Complete File, Asset & Licence Inventory:**
  - Shared/server: `shared/cny-settings.ts`, `server/cny-settings.ts`, `server/cny-settings.test.ts`, `server/index.ts`
  - Core theme: `src/themes/cny/tokens.ts`, `src/themes/cny/cny.css` (833 lines), `src/themes/cny/antdTheme.ts`, `src/themes/cny/CnyThemeProvider.tsx`, `src/themes/cny/useCny.ts`, `src/themes/cny/policy.ts`, `src/themes/cny/schedule.ts`, `src/themes/cny/THEME_README.md`, `src/themes/cny/CONTRAST.md`, `src/themes/cny/cny.test.ts`, `src/themes/cny/CnyThemeProvider.test.tsx`
  - UI & motifs: `src/themes/cny/Controls.tsx` (`CnyChoice`, `HeaderGreeting`, `DailyBlessing`, `MobileHeaderDate`), `src/themes/cny/AdminSchedule.tsx`, `src/themes/cny/Decorations.tsx` (lazy-loaded with `ErrorBoundary` + `Suspense`), `src/themes/cny/Milestone.tsx` & `milestones.ts`, `src/themes/cny/motifs/Goat.tsx`, `Hero.tsx`, `Lanterns.tsx`, `SelectionLantern.tsx`, `lattice.svg`, `ruyi.svg`
  - Fonts (`src/themes/cny/fonts/`):
    - `display.woff2` (16,648 B) — Cormorant Garamond 600; licence `OFL-Cormorant.txt` (**SIL OFL 1.1**, Copyright 2015 the Cormorant Project Authors)
    - `brush.woff2` (13,408 B) — Ma Shan Zheng (subset for the Chinese characters used); licence `OFL-MaShanZheng.txt` (**SIL OFL 1.1**, Copyright 2018 The Ma Shan Zheng Project Authors)
    - All SVGs/TSX motifs are original in-repo artwork.
- **What it decorates:**
  - Warm xuan-paper palette (`#FBF6EC` surface, `#F3EADB` canvas), deep lacquer chrome (`#310507`) with `lattice.svg` `4.5%` gold mask, `ruyi.svg` gold corner masks on cards, gold hairline rules, lacquer-red primary buttons with hover sheen (`cny-sheen`), diamond-rotated status dots, lacquer modal header bands, spinning gold coin AntD loader (`.cny-coin`), custom Login hero showcase (`Hero.tsx` + drifting petals + mobile `CompactLoginArt`), empty-state `Goat` illustration (`EmptyArt` in `ResultState.tsx`), header `LanternIcon` (swaying lantern pair replacing palette icon), `HeaderGreeting` (dismissible), `MobileHeaderDate`, Dashboard `DailyBlessing`, and `Milestone` animated red-envelope toast (`1420ms`, deduplicated per `userId + record + id`).
  - **CNY Selection Lanterns (commit `8a13f057`, `SelectionLantern.tsx` + `cny.css:143-245`):**
    - Decorates active navigation item in `Sidebar.tsx:375,400` (expanded & collapsed), active tab in `RecordTabs.tsx:82`, and title rail in `LeadDetail.tsx:566`.
    - Each SVG uses `useId()` for unique radial/linear gradient IDs so multiple lanterns coexist safely.
    - Uses CSS container query (`container: cny-menu-space / inline-size; @container (max-width: 26px)`) to shrink & reposition beside the sidebar icon when a long label or badge leaves no room.
    - Settles once on selection (`cny-settle` `680ms`, `cny-tassel` `720ms`, `cny-light-up` `520ms` wrapped in `@media (prefers-reduced-motion: no-preference)`); static under reduced motion.
- **Scoping, Readability & Reduced Motion:**
  - Every CSS rule nested under `html:root[data-theme='cny'][data-mode]`.
  - Display serif (`CNY Display`) applied only to titles/headings; KPIs, money, IDs, inputs, table cells, and summary lines explicitly kept in `--ds-font-sans` with `tabular-nums`.
  - Under `prefers-reduced-motion: reduce`: disables all animations/transitions, hides `.cny-petals` and `.cny-moment`, and `Milestone.tsx` short-circuits to `null`.
  - Under `forced-colors: active`: uses `Highlight` focus outlines and `ButtonText` lantern strokes.
- **Generic vs CRM-specific:**
  - *Generic:* Seasonal overlay architecture (`CnyThemeProvider`, `schedule.ts`, `policy.ts`, `shared/cny-settings.ts`), token set (`tokens.ts`), fonts & licences, SVG motifs (`Goat`, `Hero`, `Lanterns`, `SelectionLantern`, `lattice.svg`, `ruyi.svg`), `Controls.tsx` (`CnyChoice`, `HeaderGreeting`, `DailyBlessing`, `MobileHeaderDate`), `Decorations.tsx` lazy/ErrorBoundary wrapper, `Milestone` envelope component, core paper/chrome/card/table/button/lantern CSS.
  - *CRM-specific:* `crm.app_settings` SQL storage (`server/cny-settings.ts`), `AdminSchedule.tsx` mounted in `DefaultConfigurations.tsx`, `cnyAntdTheme.ts` (AntD), `LockedField.tsx` `data-numeric` attribute, `Quotes.tsx:831` festive empty copy, `LeadDetail.tsx:172,566` (`celebrateCny` on lead conversion + title-rail lantern), `useQuoteDetailActions.tsx:579` (`celebrateCny` on order creation), and `.obsidian-login` / `.crm-approval-hero` / AntD class selectors in `cny.css`.

---

## 7. Automated Quality Gates & Exact Thresholds

### 7.1 `src/theme/themeTokens.test.ts` (13 tests, Node `--test`)
1. **Generator freshness (lines 9-42):** `themes.css === buildThemeCss()` and `themePreviews.ts === buildThemePreviewsSource()`. Verifies every preview RGB matches its corresponding `--ds-*` token in `themes.css`, light ≠ dark page, `flint` has smallest standard preview radius, `pink` largest, `pixel === 0`.
2. **Picker CSS contract (lines 44-63):** Asserts pale-look border (`--ds-text-tertiary`), ink-not-accent checked outlines (`--ds-text-primary`), dashed focus ring (`--ds-focus`), `forced-colors: active` `Highlight`, invisible-not-hidden radio inputs (`opacity: 0; inset: 0`), panel `:focus { outline: none }`, `[hidden] { display: none !important }`, and zero `:checked` rules referencing accent tokens.
3. **Recipe count (lines 65-74):** Exact 8 IDs (`7` standard + `1` special `pixel`).
4. **Full contrast matrix across all 8 themes × 2 modes (lines 76-88, pairs defined in `themeRecipes.ts:493-542`):**
   - Text primary on page/surface/subtle: **>= 7:1**
   - Text secondary, tertiary, accent text on page/surface/subtle: **>= 4.5:1**
   - Text tertiary on hover row; disabled text on page/surface/subtle/hover: **>= 4.5:1**
   - `ui-400..900` on page/surface/subtle/hover/overlay: **>= 4.5:1**
   - Inverse text on inverse surface: **>= 7:1**
   - On-accent on accent fill / accent / accent hover: **>= 4.5:1**
   - Focus ring on page/surface/subtle & on chrome: **>= 3:1**
   - Off-switch track on surfaces (light only) & white handle on off-switch track: **>= 3:1**; off-switch label on track: **>= 4.5:1**
   - Border strong on surface: **>= 1.3:1**
   - Chrome text on chrome: **>= 7:1**; chrome secondary/muted/faint & active text on active bg: **>= 4.5:1**
   - Chart series 1–6 on surface: **>= 3:1**
   - Status text on status bg & white on status solid: **>= 4.5:1**
5. **Retired map integrity (lines 90-94):** Every `RETIRED_THEME_MAP` target passes `isThemeId()`.
6. **Zero undefined `--ds-*` references (lines 96-119):** Scans all non-test `.css/.ts/.tsx` in `src/` + `tailwind.config.js` for `var(--ds-*)` and helper calls; every referenced token must exist in generated tokens or `tokens.css`.
7. **Bloom ink contrast (lines 121-134):** `bloomOnSeed()` chooses higher-contrast ink (`#1c1c1e` vs `#ffffff`, or `#000000` in mid-tone band).
8. **Print safety (lines 136-142):** Every `[data-mode='dark']` block is wrapped in `@media screen`.
9. **Session lock isolation (lines 144-166):** Always Obsidian dark; cream at `100%/74%/60%` >= **4.5:1**.
10. **AntD on-accent & switch label readability (lines 168-220):** Verifies `Radio`/`Checkbox`/`Steps`/`FloatButton` use `onAccent`, `Avatar` uses inverse pair, both switch labels re-inked (`>= 4.5:1`), disabled switch has `opacity: 1`.
11. **Tailwind `/opacity` compilation (lines 222-270):** Runs real PostCSS + Tailwind to verify `.bg-brand-border\/50`, `.bg-ui-100\/50`, etc. compile.
12. **Enhanced secondary/disabled/switch hierarchy (lines 272-302):** Across all 5 surfaces: `--ds-text-disabled >= 4.5:1`, `--ds-text-tertiary >= 5.25:1`, `--ds-text-secondary >= 6:1`, `--ds-slate-400 >= 5:1`, `--ds-slate-500 >= 5.5:1`, `--ds-link >= 5:1`; and `contrast(disabled) < contrast(tertiary)` so disabled stays visibly quieter.
13. **No opacity fades on disabled controls, danger text & chart family checks (lines 304-504):**
    - Fails if any TS/TSX contains `disabled:opacity-*`, `aria-disabled:opacity-*`, `group-disabled:opacity-*`, `peer-disabled:opacity-*`, or any CSS `:disabled`/`[disabled]`/`-disabled` rule sets `opacity < 1`.
    - Danger text on all 5 surfaces + danger bg >= **4.5:1**; selected outline segment >= **4.5:1**.
    - Chart series 1: chroma `>= 0.05` in both modes, hue drift `<= 25°` between light and dark; for `flint/mineral/plum/pixel`, OKLab distance between series 4 and danger text `>= 0.15` and between series 4 and series 1–3 `>= 0.07`.
    - Flint light `--ds-chrome-border === --ds-border`; bloom baseline desk borderless.

### 7.2 Additional Theme Tests
- **`src/theme/themeDefaultRollout.test.ts`:** Verifies default rollout migration (`null`/`dark`/`coachline` -> `materialist`), retired-id writes, and `isTouchFirstDevice()` / `availableThemeOptions()` (desktop & touch-screen Windows laptop keep `pixel`; coarse pointer & iPad Mac-with-touch fall back to `materialist`).
- **`src/themes/cny/cny.test.ts`:** Verifies SGT midnight boundaries, admin > user > window precedence, strict calendar-date validation (rejects `2027-02-29`, extra fields), celebration deduplication, and CNY contrast matrix (text `>= 4.5:1`, focus/dots/charts `>= 3:1`, plus specific floors: ink on surface `>= 16.70`, ink on canvas `>= 15.60`, onLacquer on chrome `>= 15.14`, onLacquer on button `>= 6.10`).

### 7.3 `scripts/design-lint.mjs` (Zero-dependency static gate, `npm run design-lint`)
Exits `1` on any `error`-severity hit (`warning` does not fail). Theme-relevant checks ([scripts/design-lint.mjs:97-253](/Users/eliyazar/.t3/scratch/2026-12-15-access-this-repo-https-github-6ccc5054/CRMAPP01V_DEV/scripts/design-lint.mjs#L97-L253)):
- **Allowed colour-definition files (`THEME_TOKEN_FILES`, lines 241-249):** `src/tokens.css`, `src/theme/themes.css`, `src/theme/internalTokens.css`, `src/theme/themeColor.ts`, `src/theme/themeRecipes.ts`, `src/themes/cny/tokens.ts`, `src/theme/antdTheme.ts` (plus `html[data-theme='bloom']` custom-property fallback block in `src/index.css`).
- **Error checks:**
  - `hex-outside-tokens`: Any `#RGB/#RGBA/#RRGGBB/#RRGGBBAA` outside `src/tokens.css`.
  - `brand-rgb-literal`: Raw `rgb(245, 166, 35)` or `rgb(232, 224, 216)` outside theme blocks.
  - `css-color-literal`: Any colour function (`rgb/rgba/hsl/hsla/hwb/lab/lch/oklab/oklch/color(...)`), hex, or CSS named colour (excluding `transparent`/`currentColor`) in any CSS declaration (including `var(--x, white)` fallbacks) outside `THEME_TOKEN_FILES`.
  - `tailwind-palette-class`: Any Tailwind raw colour class (`bg-white`, `text-red-600`, `border-emerald-200`, etc.), colour function string, or named-colour JSX/style prop (`fill="white"`, `style={{ color: 'red' }}`) in non-test TS/TSX outside `THEME_TOKEN_FILES`.
  - `ink-on-accent-fill`: Pairing a solid accent fill (`--ds-accent`, `--color-gold`, `bg-brand-gold`) with body ink (`--ds-text-primary`, `--color-charcoal`, `text-brand-charcoal`) in CSS rules, Tailwind class strings, or inline `style={{ ... }}` objects (must use `--ds-on-accent` / `text-on-accent`).
  - Also enforces: `text-base`, `magic-z-index`, `magic-z-index-prop`, `deprecated-antd-props`, `popup-document-write`, `empty-toolbar-lane`, `toolbar-control-height-override`, `admin-page-root`, `admin-boxed-tabs`, `internal-identifier-in-copy`.
- **Warning checks:** `text-2xl-usage`, `hard-coded-typography-px` (`text-[12/13/16px]`), `css-font-size-px` (hard floor `11px`; allowed px set `{11,12,13,14,15,16,18,20,24,30}`), `inline-fontsize`.

---

## 8. Target Mapping (FleetOps)

FleetOps currently runs **Next.js 16 + React 19 + Tailwind 4** (`@theme` in [src/app/globals.css](/Users/eliyazar/Documents/MX%20Project/FleetOps/fleetops-crm-polish/src/app/globals.css)), with **12 accent+canvas palettes** (`paper-gold` default + 11 blocks in [src/app/palettes.css](/Users/eliyazar/Documents/MX%20Project/FleetOps/fleetops-crm-polish/src/app/palettes.css)) and a single **dark mode** ([src/app/dark.css](/Users/eliyazar/Documents/MX%20Project/FleetOps/fleetops-crm-polish/src/app/dark.css)), persisted in DB (`fc_user_preferences` key `ui:theme` `{ palette, mode }`) via `/api/auth/me` + `PUT /api/user-preferences`, plus `localStorage` hint `fleetops:theme-mode`.

### 8.1 Current Target Tokens -> Nearest `--ds-*` Equivalent

| FleetOps Token (`globals.css` / `palettes.css` / `dark.css`) | Nearest CRM `--ds-*` Token | Notes / Semantic Difference |
|---|---|---|
| `--color-cream`, `--color-surface`, `--color-neutral-100`, `--color-gb-surface` | `--ds-bg-page` | Direct 1:1 (page canvas). |
| `--color-surface-raised`, `--color-gb-canvas` | `--ds-surface` | Direct 1:1 (cards, inputs). |
| `--color-surface-overlay` | `--ds-surface-overlay` | Direct 1:1 (elevated popovers/dialogs in dark mode). |
| `--color-muted-bg`, `--color-neutral-50` | `--ds-surface-subtle` / `--ds-surface-hover` | FleetOps shares one token for zebra/alt rows and hover fills; CRM splits subtle (`n(25)/n(925)`) vs hover (`n(100)/n(850)`). |
| `--color-warm-border`, `--color-neutral-200`, `--color-gb-divider`, `--color-gb-border-mid` | `--ds-border` / `--ds-divider` | CRM separates `--ds-border` (cards) and `--ds-divider` (hairlines). |
| `--color-control-border`, `--color-overlay-ring` | `--ds-border-strong` | Input/control resting edge and overlay edge. |
| `--color-ink`, `--color-gb-ink`, `--color-gb-ink-heading` | `--ds-text-primary` | Direct 1:1 (flips light in dark mode). |
| `--color-neutral-600`, `--color-neutral-700` | `--ds-text-secondary` / `--ds-slate-600..700` | FleetOps tests these at **>= 7:1** (`color-contrast.test.ts:28-34,300-306`); CRM targets `6.5:1`. |
| `--color-neutral-500`, `--color-gb-ink-soft` | `--ds-text-tertiary` / `--ds-slate-500` | FleetOps tests `--color-neutral-500` at **>= 7:1**; CRM targets `5.5:1`. |
| `--color-neutral-300`, `--color-neutral-400` | `--ds-slate-300`, `--ds-slate-400` | **Caution:** FleetOps does NOT flip `neutral-300/400` in `dark.css` (uses them on dark charcoal); CRM flips `--ds-slate-*` and forces `slate-400` to AA text contrast. |
| `--color-neutral-800`, `--color-neutral-900` | `--ds-slate-800`, `--ds-slate-900` | Banned in FleetOps dashboard text by `dark-mode-guards.test.ts:44`. |
| `--color-inverse`, `--color-inverse-hover`, `--color-on-inverse` | `--ds-surface-inverse`, `--ds-text-inverse` | Direct 1:1 (selected chips/controls). No `--ds-surface-inverse-hover` in CRM. |
| `--color-white` | `--ds-on-solid` (text) / `--print-paper` (fixed white) | FleetOps uses `--color-white` for fixed-white panels (signature pad, switch knobs, white text on status solids). |
| `--color-primary` | `--ds-accent` / `--ds-accent-fill` | Direct 1:1. |
| `--color-primary-dark`, `--color-primary-hover` | `--ds-accent-hover` | Direct 1:1. |
| `--color-primary-light`, `--color-primary-lighter` | *(none — CRM is flat)* | Legacy gradient stops; map to `--ds-accent` / `--ds-accent-hover`. |
| `--color-primary-50` | `--ds-accent-wash` | Pale accent wash. |
| `--color-primary-100` | `--ds-accent-subtle` | Subtle accent pill / active segment fill. |
| `--color-primary-accessible` | `--ds-accent-text` / `--ds-link` | **Caution:** FleetOps requires **>= 7:1** (`color-contrast.test.ts:103`); CRM `--ds-accent-text` targets `5.2:1`, while `--ds-accent-strong` targets **7:1**. |
| `--color-primary-accessible-hover` | `--ds-accent-strong` / `--ds-link-hover` | Direct 1:1. |
| `--color-on-primary` | `--ds-on-accent` | Direct 1:1. |
| `--color-primary-on-dark` | `--ds-chrome-mark` (on dark chrome) / `--ds-accent-text` (in dark mode) | In FleetOps, `--color-primary-on-dark` is tested at **>= 7:1** on charcoal and dark cards (`color-contrast.test.ts:114,358`). |
| `--color-charcoal`, `--color-sidebar`, `--color-sidebar-bg` | `--ds-chrome-bg` *(only for sidebar/header)* | **Major architectural shift:** FleetOps assumes sidebar is ALWAYS dark charcoal (`#1C1C1E`), whereas CRM full-look themes have **light chrome** (`materialist`, `pink`, `flint`, `mineral`, `pixel`) and **coloured dark chrome** (`vault`, `plum`, `cny`). Non-chrome dark surfaces (`TvMode`, dark feature tiles) must NOT be conflated with `--ds-chrome-bg`. |
| `--color-charcoal-light`, `--color-sidebar-hover` | `--ds-chrome-hover` / `--ds-chrome-active-bg` | Sidebar hover & active fill. |
| `--color-sidebar-fg` | `--ds-chrome-text` / `--ds-chrome-active-text` | Must flip to dark ink on light-chrome themes. |
| `--color-sidebar-muted` | `--ds-chrome-text-secondary` / `--ds-chrome-text-muted` | Must flip on light-chrome themes. |
| `--color-sidebar-border` | `--ds-chrome-border` | Chrome divider & nav search border. |
| `--color-sidebar-active` | `--ds-chrome-mark` | Active sidebar indicator. |
| `--color-band-bg`, `--color-band-fg`, `--color-band-fg-muted` | `--ds-surface`, `--ds-text-primary`, `--ds-text-secondary` | Light content bands in `.dashboard-theme`. |
| `--color-command-bg/fg/hover-bg/active-bg/active-fg` | `--ds-surface`, `--ds-text-secondary`, `--ds-surface-hover`, `--ds-surface-sunken`, `--ds-text-primary` | Secondary command buttons. |
| `--gbcr-table-header-bg/text/border`, `--table-band-bg/border` | `--ds-surface-subtle`, `--ds-text-secondary`, `--ds-border` | CRM v2 flattened table headers to neutral subtle surface (with `materialist` brass rule / `pink` accent-wash signatures). |
| `--gbcr-subgrid-thead-bg/text/border/hover` | `--ds-surface-subtle`, `--ds-text-secondary`, `--ds-border`, `--ds-surface-hover` | Direct 1:1. |
| `--status-{success,warning,danger,info}-{bg,fg,border,solid}` | `--ds-status-{success,warning,danger,info}-{bg,text,border,solid}` | Direct 1:1 (`-fg` -> `-text`; CRM also generates `-dot`). |
| `--status-{neutral,muted}-{bg,fg}` | `--ds-status-{neutral,muted}-{bg,text}` | Direct 1:1 (CRM also adds `-border`, `-dot`). |
| `--status-caution-{bg,fg,border}`, `--status-{violet,indigo,teal}-{bg,fg}` | *(no CRM `--ds-*` equivalent)* | FleetOps-specific tones; keep as extra status/accent tokens or extend the generator. |
| `--color-success`, `--color-warning`, `--color-danger`, `--color-gb-alert/ok*` | `--ds-status-{success,warning,danger}-solid` | Semantic fill tokens. |
| `--chart-cat-1`..`--chart-cat-6` | `--ds-chart-1`..`--ds-chart-6` | Direct 1:1 (CRM also adds `--ds-chart-grid`, `--ds-chart-axis`). |
| `--shadow-card`, `--shadow-raised`, `--shadow-overlay` | `--ds-shadow-card`, `--ds-shadow-raised`, `--ds-shadow-overlay` | Direct 1:1 (CRM adds `--ds-shadow-chrome`, `--ds-shadow-rgb`, `--ds-scrim`). |
| `--radius-control` (`6px`), `--radius-container` (`8px`) | `--ds-radius-control`, `--ds-radius-card` | Direct 1:1 (becomes per-theme instead of fixed 6/8; keep `--radius-badge` derived or scaled). |
| `--font-sans`, `--font-display` | `--ds-font-sans`, `--ds-font-display` | FleetOps already self-hosts `InterTight-latin.woff2` and `Fraunces-latin.woff2` in `src/app/fonts/` (though `.dashboard-theme` currently pins `--font-display: var(--font-sans)`). |
| `--color-avatar-bg/fg`, `--color-rank-silver/bronze`, `--color-pastel-action-*`, `--attention-*`, `--meter-*`, `--row-selected-bg` | *(no direct `--ds-*` token)* | FleetOps-specific UI tokens; can be expressed via `color-mix()` over `--ds-*` or kept fixed (`avatar`, `rank`). |

### 8.2 Source Concepts With No Target Equivalent Yet
1. **OKLCH recipe-to-CSS generator (`themeColor.ts` + `themeRecipes.ts` + `generate-theme-css.mts`):** FleetOps hand-authors hex blocks in `palettes.css` and `dark.css`.
2. **Full-look chrome (`data-chrome="light" | "dark"` + `--ds-chrome-*`):** FleetOps hardcodes a dark charcoal sidebar (`#1C1C1E`) and light `.dashboard-header` (`--color-surface-raised`); it has no unified light/tinted/coloured chrome system.
3. **Per-theme shape, elevation, display font, and row height:** FleetOps pins radius (`6px`/`8px`), shadows, `--font-display: var(--font-sans)`, and row heights globally.
4. **Per-theme component signatures (`themeAliases.css` §3):** No `materialist` brass hairlines, `pink` pill controls, `flint` flat desk suppression, etc.
5. **Disabled-control & off-switch contrast tokens (`--ds-text-disabled`, `--ds-switch-off*`):** FleetOps still uses `opacity: 0.5` on `.cc-btn:disabled` (`globals.css:554`) and has no dedicated disabled-ink / off-switch tokens.
6. **Pre-paint `<script>` stamping palette + mode + chrome:** FleetOps only restores cached dark mode in a React `useLayoutEffect` (`useCachedThemeMode.ts`), not an inline pre-paint `<script>`.
7. **Transition-freeze on light/dark switch (`data-theme-swapping`) & scoped View Transition cross-fade (`document.startViewTransition`):** Not present in FleetOps.
8. **Cross-tab `storage` sync & rAF-coalesced writes:** FleetOps `ThemeProvider` persists to `/api/user-preferences` via sequential `PUT`s and has no `storage` listener or keyboard-cycle coalescing.
9. **Stay-open mini-page picker with generated `THEME_PREVIEWS` & "Special" group:** FleetOps `ThemePicker.tsx` uses a focus-trapped popover with diagonal 2-colour `.palette-swatch` dots and a `"Reset to Paper gold"` footer.
10. **Retired-id migration & one-time default rollout:** FleetOps `parseTheme()` silently falls back any unknown `palette` to `DEFAULT_PALETTE` (`paper-gold`) rather than migrating legacy IDs (e.g., mapping FleetOps's 12 existing palette IDs to the 7+1 CRM recipes).
11. **Desktop-only theme guard (`isTouchFirstDevice()`):** Not present in FleetOps.
12. **Special looks (`pixel` + Pixel assets/font) and Seasonal overlay architecture (`cny` + SGT schedule + admin schedule UI + selection lanterns + milestone toast):** Not present in FleetOps.
13. **Static CSS colour-literal linter (`design-lint.mjs`):** FleetOps has `tests/design/dark-mode-guards.test.ts` (TSX class regexes) and `color-contrast.test.ts`, but no CSS literal scanner or `npm run design-lint`.

---

## 9. Open Risks & Unresolved Decisions

1. **Contrast threshold mismatch (7:1 vs 4.5–6.5:1):** FleetOps `tests/design/color-contrast.test.ts` strictly enforces **>= 7:1** on `--color-neutral-500`, `--color-neutral-600`, `--color-primary-accessible`, and `--color-primary-on-dark`. CRM's `resolveTheme()` targets `6.5:1` (`textSecondary`), `5.5:1` (`textTertiary`), `5.2:1` (`accentText`), and `4.5:1` (`chrome` secondary/muted). Porting CRM's recipes verbatim will fail FleetOps's 7:1 test unless either FleetOps's thresholds are aligned with CRM's AA targets or `resolveTheme()`'s `reach()` targets are raised to 7:1 (which alters palette appearance).
2. **Persistence model divergence (`localStorage` vs DB `fc_user_preferences`):** CRM keeps theme/mode strictly device-local (`localStorage`), allowing synchronous pre-paint with zero server round-trip. FleetOps persists `ui:theme` in SQL (`fc_user_preferences`) and strips `data-palette`/`data-mode` when leaving `(dashboard)` (keeping `/login`, `/m`, `/v`, `/q`, `/j` light-only). Key decisions needed before building:
   - Should FleetOps keep DB persistence (with `localStorage` cache for pre-paint) and add a `palette` migration map for existing users' saved `paper-gold`, `teal-slate`, `ruby-wine`, etc.?
   - Should `ThemeProvider` still clear `data-theme`/`data-mode` on `/login` and `/m`, or should CNY apply on `/login` as in CRM?
3. **Strict CSP nonces vs inline pre-paint `<script>`:** FleetOps runs per-request CSP nonces (`src/app/layout.tsx:46-56`, `x-nonce`). Any inline pre-paint script in `RootLayout` must carry `nonce={nonce}` (and avoid applying dashboard theme on `/m`, `/v`, `/q`, `/j`, or `/login` unless intended).
4. **Tailwind v4 `@theme` vs runtime CSS variables:** In Tailwind 4 (`globals.css:16`), `@theme { --color-*: ... }` emits variables in `@layer theme`. Unlayered theme blocks (`html:root[data-theme='...']`) will cleanly override `@theme`, **except** Tailwind 4's static `@theme inline` or build-time `color-mix` optimizations must be checked to ensure `/opacity` modifiers (`bg-surface-raised/80`) still work when values are `var(--ds-...)` (CRM solved this in Tailwind 3 via `tokenAlpha`).
5. **Dark sidebar assumption across FleetOps components:** FleetOps has `.dashboard-shell` (dark charcoal sidebar) and `.dashboard-header` (light white top bar) as **two different surfaces**, plus `TvMode`, `AccessGuard`, and `SystemSection` expecting `--color-charcoal` to stay dark (`color-contrast.test.ts:135-175`). Supporting CRM's light-chrome themes (`materialist`, `pink`, `flint`, `mineral`, `pixel`) requires refactoring `.dashboard-shell` and `.dashboard-header` to read `--ds-chrome-*` while keeping `--color-charcoal` strictly for non-chrome dark panels.
6. **Font availability for Inter:** FleetOps self-hosts `Inter Tight`, `Fraunces`, and `JetBrains Mono` in `src/app/fonts/` (no Google Fonts network calls; Docker builds broke on Google Fonts per `src/app/fonts/README.md`). CRM uses `Inter` for body and `Inter Tight` / `Fraunces` for display. FleetOps does **not** currently host `Inter` (`not found` in `src/app/fonts/`): decide whether to keep `Inter Tight` as `--ds-font-sans` or add self-hosted `Inter-latin.woff2`.
7. **Bloom (custom themes):** Not found in FleetOps. Confirm whether Bloom is explicitly out of scope for this port (omitting it significantly simplifies `ThemeProvider`, `ThemeSwitcher`, `index.html`, and `themes.css`).
8. **CNY backend storage & admin UI:** FleetOps has no `crm.app_settings` table equivalent verified in this skim (`not found` — Prisma schema was out of read scope). If Year of the Goat is ported, it needs a target persistence table/key and admin route equivalent to `GET /api/settings/cny` + `PATCH /api/admin/settings/cny`.
9. **CNY/Pixel CRM-specific integrations:** `ApprovalWorkflowSteps` (Goldie mascot), `RecordTabs` / `LeadDetail` (CNY selection lantern), and order/opportunity/lead celebration hooks have no 1:1 components in FleetOps; target hook points must be chosen or omitted.
