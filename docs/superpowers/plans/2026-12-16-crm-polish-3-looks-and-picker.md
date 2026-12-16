# Stage 3 — Looks, Chrome and the Theme Picker — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Seven looks, each in light and dark, chosen from a stay-open picker with generated previews; a user's saved palette opens on its mapped look; a user who never chose sees today's look.

**Architecture:** CRM's `resolveTheme()` is ported with FleetOps's stricter contrast targets and four extra status tones. The generator emits one block per look and mode. The default look `charcoal` is pinned, in light from `globals.css` and in dark from `dark.css`, and goes through the same gate. The sidebar and top bar move from charcoal tokens to `--ds-chrome-*` and `--ds-header-*`. The 12 palettes and the token block of `dark.css` are removed in one switch-over task, together with the saved-choice shape.

**Tech Stack:** TypeScript, zod, React 19, Next 16 server and client layouts, vitest, the fixture harness, View Transitions API.

**Spec:** `docs/superpowers/specs/2026-12-15-crm-polish-and-looks-design.md`, sections "Design 1–6", "8. Gates added", "Stages" row 3. CRM reference: `2026-12-15-crm-polish-appendix-theme-system.md` ("Theme §*n*").

## Global Constraints

`2026-12-16-crm-polish-0-overview.md`, section "Global Constraints", binds every task. For this stage in particular:

- **The default look does not change.** It is compared pixel for pixel with `$PROOF/stage2/final`. The only accepted differences are values the contrast gate forces; each one is written, with before and after value and the failing pair, in `docs/superpowers/specs/2026-12-16-gate-forced-changes.md`. The gate has no exemption list.
- **Attribute convention (unchanged from today where it exists):** default look = no `data-theme`; light = no `data-mode`; dark = `data-mode="dark"`; `data-chrome="light" | "dark"` is always set inside the dashboard. All three are removed when the dashboard layout unmounts.
- **Server is the source of truth** for the saved choice; `localStorage` is a first-paint cache.
- Look ids, in picker order: `charcoal`, `materialist`, `vault`, `pink`, `flint`, `mineral`, `plum`. (`pixel` is added by stage 4.)

## Review Focus

Overview items 1, 2 and 3 are tested here: Task 3.4 (invalid stored value), Task 3.5 (blocked or junk `localStorage`; a desktop-only look on a touch-first device). Stage-local:

1. Two tabs: tab A picks a look, tab B is mid-edit in a form. B changes look and loses nothing typed. → Task 3.5.
2. A save fails while the user keeps pressing arrow keys. One toast, and the look returns to the last choice the server confirmed. → Task 3.5.
3. The picker at 320 px: today it starts 64 px left of the viewport. → Task 3.6.

## File structure

| File | Responsibility |
|---|---|
| `src/lib/theme/recipes.ts` (new) | `ThemeRecipe`, `THEME_IDS`, `THEMES` (label, summary, flags), `THEME_RECIPES` (the six generated looks) |
| `src/lib/theme/resolve.ts` (new) | `resolveTheme()`: recipe + mode → tokens, chrome kind, contrast pairs |
| `src/lib/theme/pairs.ts` (new) | `contrastPairs(tokens)`: the gate's matrix, shared by generated and pinned looks |
| `src/lib/theme/pinned.ts` (modify) | `CHARCOAL_LIGHT`, `CHARCOAL_DARK`, full token set |
| `src/lib/theme/build.ts` (modify) | Emits every look × mode; `buildThemePreviewsSource()` |
| `src/lib/theme/previews.generated.ts` (new, generated) | `THEME_PREVIEWS` |
| `src/lib/theme/theme.ts` (modify) | Saved-choice schema v2, `PALETTE_TO_THEME`, `parseTheme` |
| `src/lib/theme/dom.ts` (modify) | `applyLook`, `clearLook`, cache read/write, `isTouchFirstDevice` |
| `src/lib/theme/boot.ts` (new) | `THEME_BOOT_SOURCE`: the pre-paint script text |
| `src/app/theme/aliases.css` (new) | Rules that are not tokens: `color-scheme`, `.light-surface`, swap freeze, view transition |
| `src/app/theme/signatures.css` (new) | Per-look rules beyond tokens |
| `src/app/theme/picker.css` (new) | Picker tiles |
| `src/app/(dashboard)/layout.tsx` (rewrite as server component) + `DashboardClientLayout.tsx` (today's layout, moved) | Nonce-carrying boot script, then the client shell |
| `src/components/providers/ThemeProvider.tsx`, `useTheme.ts`, `useCachedTheme.ts` | Runtime |
| `src/components/layout/topbar/ThemePicker.tsx`, `LookTiles.tsx`, `MiniPage.tsx`, `ModeRadioGroup.tsx` | Picker |
| Deleted | `src/app/palettes.css`, `src/lib/theme/palettes.ts`, `PaletteGrid.tsx` and its test, `useCachedThemeMode.ts` and its test, the token block of `src/app/dark.css` |

---

### Task 3.0: Tier corrections from the stage 1 second opinion

Added 16 Dec 2026 after Gemini 4 Neon reviewed the stage 1 diff (stage 1 ledger, "Task 1.5"). Stage 1 itself was confirmed unchanged on screen; these are things the tier needs before seven looks are generated from it. Each item is "confirm, then change", with a test, and the charcoal look must stay at zero changed pixels after this task.

**Files:** `src/lib/theme/color.ts`, `color.test.ts`, `tokens.ts`, `pinned.ts`, `themes.generated.css` (regenerated), `src/app/globals.css`, `tests/design/token-tier.test.ts`.

Colour engine (`color.ts`):

- [ ] `inGamut` accepts linear channels in `[-0.0005, 1.0005]`. At low lightness that lets a negative channel larger than the colour's luminance through, and the clamp to 0 then shifts the hue (reported: `oklch(0.06, 0.15, 90)` → `#050000`, hue 29°). Test first: for `h` in steps of 30° and `c` 0.05 to 0.25, `toOklch(oklch(0.08, c, h)).h` stays within 12° of `h` whenever the result's chroma is above 0.01. Then tighten the tolerance to `[-1e-7, 1 + 1e-7]`. Keep the 0.002 chroma step unless the test needs a finer one.
- [ ] `reach` stops after 80 steps of 0.01, short of the 94-step span of `[0.05, 0.99]`. Test first: `reach(parseHex('#0A0A0A'), [parseHex('#000000')], 19, 1)` reaches at least 19:1. Raise the cap to 95.
- [ ] `reach` moves a colour that is already at or past the clamp in its direction inward (`#FFFFFF` with direction 1 becomes `#FBFBFB`). Test first: `reach(white, [white], 21, 1)` returns white unchanged; same for black with direction -1. Skip stepping in that case.
- [ ] `boundedColor` has no loop guard. Cap it at 20 corrections and throw `Error('Lightness clamp not reachable')` past that.
- [ ] `reach` returns a colour that still fails the ratio without saying so. Task 3.1's contrast matrix is what catches that; say so in a doc comment on `reach`.

Tokens missed in stage 1 (they have dark overrides in `dark.css`, so Task 3.4 would lose them when the token block goes):

- [ ] Add `--ds-status-muted-bg`, `--ds-status-muted-text` (from `--status-muted-bg/-fg` in the second `:root` block of `globals.css`) and `--ds-overlay-ring` (from `--color-overlay-ring`), pinned to today's light values; alias the three FleetOps names to them; `CHARCOAL_DARK` in Task 3.1 pins today's dark values.

Mappings to split (one FleetOps name must not follow a `--ds` token whose meaning differs in a light-chrome look):

- [ ] `--color-primary-on-dark` leaves `--ds-chrome-mark` for a new `--ds-accent-on-dark` (accent readable on fixed charcoal). Consumers paint on fixed dark surfaces: `TvMode.tsx`, `AccessGuard.tsx`, `SystemSection.tsx`, `guide*.css`. `--color-sidebar-active` keeps `--ds-chrome-mark`.
- [ ] `--guide-hero-fg` and `--guide-hero-muted` (`globals.css`, guide block) point at `--color-sidebar-fg/-muted`, which follow the chrome; the guide hero is fixed charcoal. Point them at fixed literals equal to today's values. `/guide` stays out of the looks.
- [ ] `--color-gb-gold` leaves `--ds-accent`: its consumer is the `warning` Button, where it is semantic amber, not the brand accent. Make it a literal again (`#F5A623`) and keep `color-contrast.test.ts`'s warning-button checks as they are. Check `--color-gb-gold-deep` and `--color-gb-gold-soft` the same way and say in the report what each is used for before moving it.
- [ ] `--color-neutral-300` and `--color-neutral-400` do not flip in FleetOps dark mode (`dark.css` leaves them; `--color-control-border` builds on 300), while the CRM resolver flips `--ds-slate-300` and darkens `--ds-slate-400` for text. Task 3.1 must give `--ds-slate-300/-400` FleetOps's behaviour (same value in both modes for the charcoal look; for generated looks a border-grade, non-text ramp) and say so in the forced-changes document.
- [ ] `--ds-command-active-text` is pinned to `var(--color-primary-accessible-hover)`, a stage 1 shim so palettes kept driving it. In Task 3.4, when the palettes go, pin it to `var(--ds-accent-strong)` and keep it out of `parseHex` paths (the contrast matrix resolves `var()` first).

`.light-surface` (changes Task 3.4):

- [ ] A `.light-surface { --ds-*: … }` block alone does not work: the `--color-*` aliases are declared on `:root`, so `var(--ds-*)` is substituted there and descendants inherit the resolved dark values. The generated `.light-surface` block must also re-declare every `--color-*`/`--status-*` alias it needs (`--color-ink: var(--ds-text-primary);` and so on), or the alias block must be emitted for both `:root` and `.light-surface`. Test: resolve `--color-ink` under `.light-surface` in dark mode to the light value. Consumers: `SignaturesSection.tsx`, `VehicleDiagram.tsx`, `SignatureCanvas.tsx`.

Left as they are, on purpose: `--ds-band-*` and `--ds-subgrid-head-*` duplicate surface/text/border values in the charcoal look; they stay separate tokens because Task 3.7 gives other looks a tinted band. The many-to-one `--ds-bg-page` and `--ds-border` mappings are fine.

Tests to add here: an exhaustive alias check against a stay-literal allowlist (replaces the five spot checks in `token-tier.test.ts`); the undefined-token scan also matches `var( --ds-x)` with whitespace.

- [ ] Commit — `refactor(theme): harden the colour engine and split shared tier tokens`

---

### Task 3.1: Recipes, resolver and the contrast matrix

**Files:**
- Create: `src/lib/theme/recipes.ts`, `resolve.ts`, `pairs.ts`
- Modify: `src/lib/theme/tokens.ts`, `pinned.ts`
- Create: `docs/superpowers/specs/2026-12-16-gate-forced-changes.md`
- Test: `src/lib/theme/resolve.test.ts`, `src/lib/theme/contrast-matrix.test.ts`

**Interfaces:**
- Produces in `recipes.ts`:
  - `THEME_IDS = ['charcoal', 'materialist', 'vault', 'pink', 'flint', 'mineral', 'plum'] as const`; `type ThemeId`; `DEFAULT_THEME_ID: ThemeId = 'charcoal'`
  - `interface ThemeRecipe { id: ThemeId; accent: Rgb; neutral: { h: number; c: number }; chrome: 'paper' | 'desk' | 'tinted' | { l: number; c: number; h: number }; chromeDivider?: boolean; header: 'chrome' | 'paper'; radius: { control: number; card: number }; elevation: 'flat' | 'soft' | 'lifted'; displayFont: string; chartHues: readonly [number, number, number, number, number, number]; chartChroma?: readonly [number, number, number, number, number, number]; rowHeight: number }`
  - `THEME_RECIPES: readonly ThemeRecipe[]` — six entries, values copied from Theme §1.2 (the `dark` recipe there is not ported; `charcoal` is pinned). All six have `header: 'chrome'`. `displayFont` is `'var(--font-fraunces), "Iowan Old Style", Georgia, serif'` for `materialist` and `'var(--font-sans)'` for the rest.
  - `THEMES: readonly { id: ThemeId; label: string; summary: string; special?: true; desktopOnly?: true }[]` — labels: Goldbell charcoal, Materialist brass, Vault green, Blush pink, Flint ink, Mineral teal, Dusk plum. Summaries are CRM's, charcoal's is "Charcoal sidebar, white header, gold accent".
  - `isThemeId(value: unknown): value is ThemeId`
- Produces in `resolve.ts`: `type ResolvedMode = 'light' | 'dark'`; `resolveTheme(recipe: ThemeRecipe, mode: ResolvedMode): { tokens: Record<DsToken, string>; chrome: 'light' | 'dark' }`
- Produces in `pairs.ts`: `interface ContrastPair { label: string; fg: string; bg: string; min: number }`; `contrastPairs(tokens: Record<DsToken, string>, mode: ResolvedMode): ContrastPair[]`
- Produces in `pinned.ts`: `CHARCOAL_DARK`; and `resolvedLooks(): { id: ThemeId; mode: ResolvedMode; tokens: Record<DsToken, string>; chrome: 'light' | 'dark' }[]` — 14 entries, pinned first.
- `DS_TOKENS` grows to CRM's 98 (Theme §2.4) plus the FleetOps additions already present and these new ones: `--ds-header-bg`, `--ds-header-text`, `--ds-header-text-secondary`, `--ds-header-border`, `--ds-header-hover`, `--ds-header-focus`.

**Where the port differs from CRM** (`resolveTheme`, CRM `src/theme/themeRecipes.ts:227-545`):

| Value | CRM | FleetOps |
|---|---|---|
| `textSecondary`, `textTertiary` solver target | 6.5, 5.5 | 7, 7 |
| `accentText` target | 5.2 | 7 |
| `accentStrong` target | 7 | 9 |
| `--ds-slate-500` … `-900` target | 5.8 | 7 |
| Neutral status text on its own tint | 4.6 | 7 |
| Extra status tones (bg, border, text via `statusTokens()`, chroma scale 1.0) | — | caution hue 50, violet 295, indigo 275, teal 185 |
| `--ds-header-*` | — | `header: 'chrome'`: equal to the matching `--ds-chrome-*`. `header: 'paper'`: `--ds-surface`, `--ds-text-primary`, `--ds-text-secondary`, `--ds-border`, `--ds-surface-subtle`, `--ds-focus` |
| Body font token | per recipe | not emitted; body is always `var(--font-sans)` |
| `--ds-surface-disabled` | — | `--ds-surface-hover`'s value |

`CHARCOAL_DARK`: every `--ds-*` token takes the value its FleetOps alias has today under `data-mode="dark"` (from `dark.css`; for an alias `dark.css` does not override, the light value). Tokens with no FleetOps equivalent in either pinned set (`--ds-surface-hover`, `--ds-surface-sunken`, `--ds-switch-off*`, `--ds-chrome-text-muted`, `--ds-chrome-text-faint`, `--ds-chart-grid`, `--ds-chart-axis`, the slate ramp) are produced by running the resolver's own formula for that token over the pinned neutrals; nothing reads them yet in the default look.

- [ ] **Step 1: Write the failing tests**

```ts
// contrast-matrix.test.ts
import { describe, expect, it } from 'vitest';
import { contrast, parseHex } from './color';
import { contrastPairs } from './pairs';
import { resolvedLooks } from './pinned';
import { THEME_IDS } from './recipes';
import { DS_TOKENS, type DsToken } from './tokens';

describe('contrast matrix: every look, both modes, no exemptions', () => {
  const looks = resolvedLooks();
  it('covers every look in both modes', () => {
    expect(looks.map((l) => `${l.id}/${l.mode}`).sort()).toEqual(THEME_IDS.flatMap((id) => [`${id}/dark`, `${id}/light`]).sort());
  });
  for (const look of looks) {
    it(`${look.id}/${look.mode} defines every token`, () => {
      expect(Object.keys(look.tokens).sort()).toEqual([...DS_TOKENS].sort());
    });
    for (const pair of contrastPairs(look.tokens, look.mode)) {
      it(`${look.id}/${look.mode}: ${pair.label} ≥ ${pair.min}:1`, () => {
        expect(contrast(parseHex(pair.fg), parseHex(pair.bg))).toBeGreaterThanOrEqual(pair.min);
      });
    }
    it(`${look.id}/${look.mode}: disabled text is quieter than caption text`, () => {
      const on = (token: DsToken) => contrast(parseHex(look.tokens[token]), parseHex(look.tokens['--ds-surface']));
      expect(on('--ds-text-disabled')).toBeLessThan(on('--ds-text-tertiary'));
    });
  }
});
```

`contrastPairs` returns, for a token set:

| Pair | Min |
|---|---|
| text primary, secondary, tertiary, accent text, accent strong, link — each on page, surface, subtle, hover, overlay | 7 |
| slate-500, -600, -700 on the same five | 7 |
| disabled text on page, surface, subtle, hover, disabled surface | 4.5 |
| inverse text on inverse surface; on inverse hover | 7 |
| on-accent on accent, accent hover, accent fill | 4.5 |
| focus on page, surface, subtle; chrome focus on chrome bg; header focus on header bg | 3 |
| chrome text on chrome bg; header text on header bg | 7 |
| chrome secondary, muted, faint on chrome bg; chrome active text on chrome active bg; header secondary on header bg | 4.5 |
| each status tone's text on its own bg and on surface (10 tones) | 4.5 |
| neutral status text on neutral status bg | 7 |
| `--ds-on-solid` on each status solid | 4.5 |
| chart 1–6 on surface | 3 |
| switch-off track on page, surface, subtle, hover (light only); `--ds-on-solid` on switch-off track | 3 |
| border strong on surface | 1.3 |

```ts
// resolve.test.ts
it('six recipes, CRM values', () => {
  expect(THEME_RECIPES.map((r) => r.id)).toEqual(['materialist', 'vault', 'pink', 'flint', 'mineral', 'plum']);
  expect(byId('flint')).toMatchObject({ accent: [60, 66, 73], chrome: 'desk', chromeDivider: true, radius: { control: 3, card: 4 }, rowHeight: 40, elevation: 'flat' });
  expect(byId('pink').radius).toEqual({ control: 8, card: 14 });
  expect(byId('vault').chrome).toEqual({ l: 0.27, c: 0.045, h: 165 });
});
it('chrome kind', () => {
  expect(resolveTheme(byId('vault'), 'light').chrome).toBe('dark');
  expect(resolveTheme(byId('mineral'), 'light').chrome).toBe('light');
  for (const r of THEME_RECIPES) expect(resolveTheme(r, 'dark').chrome).toBe('dark');
});
it('flint light keeps a hairline between desk and page', () => {
  const t = resolveTheme(byId('flint'), 'light').tokens;
  expect(t['--ds-chrome-border']).toBe(t['--ds-border']);
});
it('resolving is pure', () => {
  expect(resolveTheme(byId('plum'), 'dark')).toEqual(resolveTheme(byId('plum'), 'dark'));
});
it("pinned charcoal keeps today's values", () => {
  expect(CHARCOAL_LIGHT['--ds-header-bg']).toBe('#FFFFFF');
  expect(CHARCOAL_LIGHT['--ds-chrome-bg']).toBe('#1C1C1E');
  expect(CHARCOAL_DARK['--ds-bg-page']).toBe('#111214');
  expect(CHARCOAL_DARK['--ds-surface']).toBe('#1A1B1E');
  expect(CHARCOAL_DARK['--ds-text-primary']).toBe('#ECEAE6');
});
```

- [ ] **Step 2: Run** `npx vitest run src/lib/theme` — FAIL.
- [ ] **Step 3: Implement.** Token values that are colours are emitted as `#RRGGBB`. When a pinned charcoal value fails a pair, change that value by the smallest `reach()` step that passes and add a row to `2026-12-16-gate-forced-changes.md`: token, mode, old value, new value, failing pair, measured ratio before and after.
- [ ] **Step 4: Run** `npx vitest run src/lib/theme` — PASS.
- [ ] **Step 5: Commit** — `feat(theme): port the recipe resolver with 7:1 targets and gate every look`

---

### Task 3.2: Generate every look (not yet selectable)

**Files:** Modify `src/lib/theme/build.ts`, `scripts/generate-theme-css.ts`, `src/app/theme/themes.generated.css`; Create `src/lib/theme/previews.generated.ts`; Test `tests/design/token-tier.test.ts`.

**Interfaces:**
- `buildThemeCss()` emits, in this order: `:root { charcoal light }`; one `html[data-theme='<id>'] { … }` per generated look; then one `@media screen { … }` holding `html[data-theme='<id>'][data-mode='dark'] { … }` per generated look. Charcoal dark is **not** emitted in this task (Task 3.4 adds `:root[data-mode='dark']` when `dark.css` lets go).
- Produces `buildThemePreviewsSource(): string` and the generated `THEME_PREVIEWS: Record<ThemeId, Record<'light' | 'dark', { chrome: string; page: string; surface: string; accent: string; line: string; radius: number }>>` — from `--ds-chrome-bg`, `--ds-bg-page`, `--ds-surface`, `--ds-accent`, `--ds-border-strong`; `radius = card === 0 ? 0 : Math.max(2, Math.round(card * 0.6))`.
- Produces `themeChrome(id: ThemeId, mode: ResolvedMode): 'light' | 'dark'` in `recipes.ts`.

- [ ] **Step 1: Write failing tests** (append to `token-tier.test.ts`): previews file is fresh; every preview colour equals the token it comes from; `THEME_PREVIEWS.flint.light.radius` is the smallest and `pink` the largest; every `[data-mode='dark']` selector in the generated file sits inside `@media screen`; every block declares all `DS_TOKENS`.
- [ ] **Step 2: Run** — FAIL.
- [ ] **Step 3: Implement**, run `npm run theme:generate`.
- [ ] **Step 4: Run** `npx vitest run tests/design src/lib/theme` — PASS. Harness: default-look capture of `command-center` at 1440 equals `$PROOF/stage2/final` (the new blocks match no element yet).
- [ ] **Step 5: Commit** — `feat(theme): generate six looks in light and dark with previews`

---

### Task 3.3: Chrome split

**Files:**
- Modify: `src/app/globals.css` (`@theme`: new names; `.dashboard-shell` rules at 343–368; `.dashboard-header` rules at 448–453), `src/components/layout/**`, and each file the audit marks "chrome"
- Create: `docs/superpowers/specs/2026-12-16-charcoal-audit.md`
- Test: `tests/design/color-contrast.test.ts`, `tests/design/polish-guards.test.ts`

**Interfaces:**
- Produces `@theme` names → utilities: `--color-chrome: var(--ds-chrome-bg)`, `--color-chrome-fg: var(--ds-chrome-text)`, `--color-chrome-muted: var(--ds-chrome-text-secondary)`, `--color-chrome-faint: var(--ds-chrome-text-muted)`, `--color-chrome-border: var(--ds-chrome-border)`, `--color-chrome-hover: var(--ds-chrome-hover)`, `--color-chrome-active: var(--ds-chrome-active-bg)`, `--color-chrome-active-fg: var(--ds-chrome-active-text)`, `--color-chrome-mark: var(--ds-chrome-mark)`, `--color-header: var(--ds-header-bg)`, `--color-header-fg: var(--ds-header-text)`, `--color-header-muted: var(--ds-header-text-secondary)`, `--color-header-border: var(--ds-header-border)`, `--color-header-hover: var(--ds-header-hover)`.
- `--color-charcoal`, `--color-charcoal-light`, `--color-charcoal-dark` stay literal: the dark surface for TV mode, tiles, the loading logo.

- [ ] **Step 1: Audit.** List every use of `charcoal`, `sidebar-` and `--color-sidebar` in `src` (`grep -rnE "charcoal|sidebar-(bg|fg|muted|hover|active|border)|--color-sidebar" src --include=*.tsx --include=*.ts --include=*.css`, tests excluded; expected about 192 hits in 94 files). Write `2026-12-16-charcoal-audit.md`: one row per hit — file:line, verdict `chrome` (it paints the sidebar or top bar) or `stays dark` (a dark surface that must stay dark in every look), and one line of why for `stays dark`.
- [ ] **Step 2: Write failing tests.** In `polish-guards.test.ts`: no `charcoal` and no `sidebar-` class or token in `src/components/layout` and in the `.dashboard-shell` / `.dashboard-header` rules of `globals.css`. In `color-contrast.test.ts`: the existing assertions about accent text on the shell now name `--color-chrome-mark`; their thresholds are unchanged.
- [ ] **Step 3: Run** — FAIL.
- [ ] **Step 4: Implement.** `.dashboard-shell` reads `--ds-chrome-*` (background, text, border, hover, active fill, active text, mark, `--ds-chrome-focus` for its focus outline). `.dashboard-header` reads `--ds-header-*`. Every `chrome` row of the audit moves to the new utilities.
- [ ] **Step 5: Run** `npx vitest run tests/design src/components/layout` — PASS. Harness: full default-look capture (`--theme paper-gold`, both modes, six widths) compared with `$PROOF/stage2/final`: zero changed pixels.
- [ ] **Step 6: Commit** — `refactor(layout): sidebar and top bar read chrome tokens`

---

### Task 3.4: Switch-over — looks replace palettes

**Files:**
- Modify: `src/lib/theme/theme.ts`, `dom.ts`, `build.ts` (emit `:root[data-mode='dark']` inside `@media screen`), `src/app/globals.css` (imports), `src/app/dark.css` (token block removed; non-token rules stay), `src/components/providers/ThemeProvider.tsx`, `useTheme.ts`, `src/components/layout/topbar/ThemePicker.tsx`, `src/app/api/user-preferences/route.ts:63`, `src/app/api/auth/me/route.ts`, `scripts/visual/capture.ts`, `scripts/visual/compare.ts`, `tests/design/color-contrast.test.ts`
- Create: `src/app/theme/aliases.css`, `src/components/layout/topbar/LookTiles.tsx`
- Delete: `src/app/palettes.css`, `src/lib/theme/palettes.ts`, `src/components/layout/topbar/PaletteGrid.tsx`, `PaletteGrid.test.tsx`
- Test: `src/lib/theme/theme.test.ts`, `dom.test.ts`, `src/components/providers/ThemeProvider.test.tsx`, `ThemePicker.test.tsx`, `src/app/api/user-preferences/route.test.ts` (extend or create)

**Interfaces:**
- `theme.ts`:
  - `themeSchema = z.strictObject({ theme: z.enum(THEME_IDS), mode: z.enum(THEME_MODES), festive: z.enum(['off', 'on']).optional() })`; `type ThemePref`; `DEFAULT_THEME: ThemePref = { theme: 'charcoal', mode: 'light' }`
  - `PALETTE_TO_THEME: Readonly<Record<string, ThemeId>>` — `paper-gold`, `graphite`, `midnight-navy` → `charcoal`; `copper-sand`, `sunset-amber` → `materialist`; `teal-slate`, `clear-sky` → `mineral`; `royal-indigo` → `plum`; `ruby-wine`, `rose-gold` → `pink`; `sage-olive`, `deep-forest` → `vault`
  - `parseTheme(raw: unknown): ThemePref` — the new shape; else the old strict shape `{ palette, mode }` with `palette` in the map; else `DEFAULT_THEME`. It never throws and never writes.
- `dom.ts`: `applyLook(look: { theme: ThemeId; mode: ResolvedMode }): void` (sets or removes `data-theme`, `data-mode`, sets `data-chrome` from `themeChrome`); `clearLook(): void`. `applyPalette`, `clearPalette`, `applyMode`, `clearMode` are removed.
- `useTheme()`: `{ theme: ThemePref; resolvedMode: ResolvedMode; chooseTheme(id: ThemeId): Promise<void>; chooseMode(mode: ThemeMode): Promise<void> }`.
- `PUT /api/user-preferences` accepts only the new shape for `ui:theme`. `GET /api/auth/me` returns `parseTheme` of what is stored, so an old row reads as its mapped look; the row is rewritten only when the user next changes theme.
- `festive` is in the schema from this task on, unused until stage 4, so a build of this stage does not reject a value written by the next.
- Harness: `--theme` takes look ids; fixture preferences use the new shape; `compare` gains `--map <before>=<after>` (repeatable) to pair file names across the rename, e.g. `--map paper-gold=charcoal`.
- `aliases.css`, inside `@media screen`: `:root[data-mode='dark'] { color-scheme: dark; }`.
- `buildThemeCss()` also emits a last block `.light-surface { … }` that sets the text, border and surface `--ds-*` tokens to `CHARCOAL_LIGHT`'s values (a fixed-white panel is white, with dark ink, in every look and mode). It replaces the `.light-surface` re-pin in `dark.css`.
- `resolveToken(name: string, mode: 'light' | 'dark' = 'light')` in `tests/design/resolve-token.ts`: with `'dark'` it resolves `--ds-*` names from the `:root[data-mode='dark']` block.

- [ ] **Step 1: Write the failing tests**

```ts
// theme.test.ts
it.each([
  ['paper-gold', 'charcoal'], ['graphite', 'charcoal'], ['midnight-navy', 'charcoal'],
  ['copper-sand', 'materialist'], ['sunset-amber', 'materialist'],
  ['teal-slate', 'mineral'], ['clear-sky', 'mineral'], ['royal-indigo', 'plum'],
  ['ruby-wine', 'pink'], ['rose-gold', 'pink'], ['sage-olive', 'vault'], ['deep-forest', 'vault'],
])('saved palette %s opens on %s', (palette, theme) => {
  expect(parseTheme({ palette, mode: 'dark' })).toEqual({ theme, mode: 'dark' });
});
it('reads the new shape', () => {
  expect(parseTheme({ theme: 'vault', mode: 'system', festive: 'on' })).toEqual({ theme: 'vault', mode: 'system', festive: 'on' });
});
it.each([
  null, undefined, 'vault', 42, [], {},
  { theme: 'nope', mode: 'light' }, { theme: 'vault' }, { theme: 'vault', mode: 'dim' },
  { palette: 'nope', mode: 'light' }, { theme: 'vault', mode: 'light', extra: 1 },
  { palette: 'teal-slate', mode: 'light', theme: 'vault' },
])('falls back to the default look for %j', (raw) => {
  expect(parseTheme(raw)).toEqual({ theme: 'charcoal', mode: 'light' });
});
it('parseStoredTheme survives broken JSON', () => {
  expect(parseStoredTheme('{"theme":')).toEqual({ theme: 'charcoal', mode: 'light' });
});
```

```ts
// dom.test.ts
it('the default look in light leaves <html> clean apart from data-chrome', () => {
  applyLook({ theme: 'charcoal', mode: 'light' });
  expect(document.documentElement.dataset).toMatchObject({ chrome: 'dark' });
  expect(document.documentElement.hasAttribute('data-theme')).toBe(false);
  expect(document.documentElement.hasAttribute('data-mode')).toBe(false);
});
it('a look in dark sets all three', () => {
  applyLook({ theme: 'mineral', mode: 'dark' });
  expect(document.documentElement.dataset).toMatchObject({ theme: 'mineral', mode: 'dark', chrome: 'dark' });
});
it('mineral in light has light chrome', () => { applyLook({ theme: 'mineral', mode: 'light' }); expect(document.documentElement.dataset.chrome).toBe('light'); });
it('clearLook removes all three', () => {});
```

Provider: an initial legacy-mapped pref paints its look and sends **no** PUT; `chooseTheme('plum')` sends one PUT with body `{ key: 'ui:theme', value: { theme: 'plum', mode: <current> } }`. Route: a PUT with `{ palette: 'teal-slate', mode: 'light' }` is rejected 400; with `{ theme: 'mineral', mode: 'light' }` accepted. `color-contrast.test.ts`: the palette-registry and per-palette blocks are replaced by the matrix of Task 3.1 (which is stricter); the dark-token assertions read `:root[data-mode='dark']` from the generated file through `resolveToken(name, 'dark')`; every other assertion stays.

- [ ] **Step 2: Run** `npx vitest run src/lib/theme src/components/providers src/components/layout tests/design` — FAIL.
- [ ] **Step 3: Implement.** `LookTiles` in this task is a plain radio list of `THEMES` (label only); Task 3.6 gives it previews. The popover's "Reset to Paper gold" footer and "Palette" heading go.
- [ ] **Step 4: Run** `npm test` — PASS. Harness:
  - default look, both modes, six widths vs `$PROOF/stage2/final` with `--map paper-gold=charcoal`: zero changed pixels except shots touched by a row of `gate-forced-changes.md`, each named in the report;
  - `drive --theme vault --mode dark`: pick, reload, still applied;
  - with a fixture preference `{ "palette": "ruby-wine", "mode": "dark" }`: the dashboard opens on Blush pink in dark and the fixture records no write.
- [ ] **Step 5: Commit** — `feat(theme): seven looks replace the palettes; saved palettes open on their mapped look`

---

### Task 3.5: Runtime behaviour

**Files:**
- Create: `src/lib/theme/boot.ts`, `src/app/(dashboard)/DashboardClientLayout.tsx` (the current `layout.tsx` body, unchanged in behaviour), `src/components/providers/useCachedTheme.ts`
- Rewrite: `src/app/(dashboard)/layout.tsx` (server component)
- Modify: `src/lib/theme/dom.ts`, `src/components/providers/ThemeProvider.tsx`, `useTheme.ts`, `src/app/theme/aliases.css`
- Delete: `src/components/providers/useCachedThemeMode.ts`, `useCachedThemeMode.test.tsx`
- Test: `src/lib/theme/boot.test.ts`, `dom.test.ts`, `ThemeProvider.test.tsx`, `src/app/(dashboard)/layout.test.tsx`

**Interfaces:**
- Cache: `THEME_CACHE_KEY = 'fleetops:theme'`, value `JSON.stringify(ThemePref)`. `cacheTheme(pref: ThemePref): void`, `readCachedTheme(): ThemePref | null` (junk or blocked storage → `null`; no throw). The old key `fleetops:theme-mode` is read only when the new one is absent (`'dark'` → `{ theme: 'charcoal', mode: 'dark' }`) and removed on the first write.
- `isTouchFirstDevice(): boolean` — `matchMedia('(pointer: coarse)').matches || (/Mac/.test(navigator.platform) && navigator.maxTouchPoints > 1)`.
- `effectiveTheme(pref: ThemePref, touchFirst: boolean): ThemeId` — a `desktopOnly` look on a touch-first device → `'charcoal'`.
- `THEME_BOOT_SOURCE: string` in `boot.ts` — an IIFE, ES5 syntax, wrapped in `try/catch`, that reads the cache, resolves `system` with `matchMedia('(prefers-color-scheme: dark)')`, applies the desktop-only rule and stamps `data-theme`, `data-mode`, `data-chrome` on `<html>`. The id lists inside it are built from `THEMES` and `themeChrome`, not typed twice.
- `layout.tsx`: `export default async function DashboardLayout({ children })` → `<script nonce={nonce} dangerouslySetInnerHTML={{ __html: THEME_BOOT_SOURCE }} />` then `<DashboardClientLayout>{children}</DashboardClientLayout>`; `nonce` from `(await headers()).get('x-nonce') ?? undefined`.
- `applyLook(look, options?: { animate?: boolean })`:
  - mode changes → set `data-theme-swapping` on `<html>`, swap, remove it after two `requestAnimationFrame`s;
  - same mode, different look, `animate !== false`, `document.startViewTransition` exists, no reduced motion → swap inside `document.startViewTransition`; a monotonic counter stops a superseded transition from overwriting a newer swap;
  - otherwise swap at once.
- `useTheme()` adds `chooseTheme(id, options?: { animate?: boolean; defer?: boolean })`, same for `chooseMode`, and `flush(): Promise<void>`. `defer: true` paints and caches at once and saves once, 400 ms after the last deferred call or when `flush()` runs (picker close, unmount, `pagehide`).
- Provider effects: `storage` event on `THEME_CACHE_KEY` → adopt the value without saving (`animate: false`); `beforeprint` → paint the user's look in light synchronously; `afterprint` → restore.
- `aliases.css`: `html[data-theme-swapping] *, html[data-theme-swapping] *::before, html[data-theme-swapping] *::after { transition: none !important; }`; `html:has([data-theme-panel]) { view-transition-name: none; }`; `html:has([data-theme-panel]) main { view-transition-name: theme-body; }`; `::view-transition-group(theme-body) { animation-duration: 160ms; }`; `html:has([data-theme-panel])::view-transition { pointer-events: none; }`.

- [ ] **Step 1: Write the failing tests**

```ts
// boot.test.ts — run THEME_BOOT_SOURCE with new Function against a jsdom document
const run = () => new Function(THEME_BOOT_SOURCE)();
it('stamps the cached look before paint', () => {
  localStorage.setItem('fleetops:theme', JSON.stringify({ theme: 'vault', mode: 'dark' }));
  run();
  expect(document.documentElement.dataset).toMatchObject({ theme: 'vault', mode: 'dark', chrome: 'dark' });
});
it('resolves system mode from the OS', () => { /* matchMedia stub dark → data-mode="dark" */ });
it('does nothing visible for the default look in light', () => { /* no data-theme, no data-mode, data-chrome="dark" */ });
it.each(['', 'not json', '{"theme":"nope","mode":"light"}', '[]', 'null'])('ignores junk %j', (value) => {
  localStorage.setItem('fleetops:theme', value);
  expect(run).not.toThrow();
  expect(document.documentElement.hasAttribute('data-theme')).toBe(false);
});
it('survives blocked storage', () => {
  vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new DOMException('denied', 'SecurityError'); });
  expect(run).not.toThrow();
});
it('honours the old dark-mode hint once', () => {
  localStorage.setItem('fleetops:theme-mode', 'dark');
  run();
  expect(document.documentElement.dataset.mode).toBe('dark');
});
it('is ES5 and self-contained', () => {
  expect(THEME_BOOT_SOURCE).not.toMatch(/=>|\bconst\b|\blet\b|import|require/);
});
```

```ts
// dom.test.ts
it('freezes transitions for two frames on a light↔dark switch', () => { /* attribute present after applyLook; gone after two rAF ticks */ });
it('cross-fades a same-mode look change and skips it when asked', () => { /* startViewTransition spy called once; with { animate: false } not called */ });
it('never cross-fades under reduced motion', () => {});
it('a superseded transition does not overwrite a newer look', () => {});
it('effectiveTheme keeps a desktop-only look off touch-first devices', () => {
  // with a THEMES entry flagged desktopOnly (inject one for the test): touchFirst true → 'charcoal'; false → the look
});
```

Provider tests: three `chooseTheme(id, { defer: true })` calls inside 400 ms → one PUT carrying the last id; `flush()` sends at once; a failed save after deferred picks reverts to the last server-confirmed pref and toasts exactly once; a `storage` event for the key changes the look and sends no PUT and does not re-render children that hold input state (assert an `<input>` rendered as a child keeps its typed value); a junk `storage` value is ignored; `beforeprint` paints light and `afterprint` restores dark; unmount calls `clearLook`. `layout.test.tsx`: the server layout renders a `<script>` with the given nonce whose text is `THEME_BOOT_SOURCE`.

- [ ] **Step 2: Run** `npx vitest run src/lib/theme src/components/providers "src/app/(dashboard)/layout.test.tsx"` — FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `npm test` — PASS. Harness: `drive --theme plum --mode dark`, then a hard reload with the fixture's `/api/auth/me` delayed by 1,500 ms: the first screenshot after reload already shows plum dark (no light frame); console has no CSP violation for the inline script.
- [ ] **Step 5: Commit** — `feat(theme): pre-paint boot, flash-free switching, cross-tab sync, coalesced saves`

---

### Task 3.6: The picker

**Files:** Rewrite `src/components/layout/topbar/ThemePicker.tsx`; Modify `LookTiles.tsx`, `ModeRadioGroup.tsx`; Create `MiniPage.tsx`, `src/app/theme/picker.css`; Test `ThemePicker.test.tsx`, `ModeRadioGroup.test.tsx`, `LookTiles.test.tsx` (new), `tests/design/polish-guards.test.ts`.

**Interfaces:**
- Panel: `<div role="dialog" aria-label="Appearance and theme" data-theme-panel tabIndex={-1}>`, non-modal: no backdrop, no focus trap, the page behind stays usable. Width 344px, `max-w-[calc(100vw-1rem)]`, kept inside the viewport on its right edge.
- Trigger: `aria-haspopup="dialog"`, `aria-expanded`, `aria-controls`, label `Theme: <look label>, <Light | Dark | Match system>. Choose a theme.`
- Sections, in order: Appearance (`Light`, `Dark`, `System`; the System radio's accessible name is "Match system"), Theme (standard looks, 4 columns), then — only if a special look is available on this device — a "Special" sub-label (`aria-hidden`) and its tiles. All look radios share one `name`, so they are one Tab stop and arrows cross from Theme into Special.
- `MiniPage({ preview }: { preview: ThemePreview })` — a 46px-tall miniature: chrome bar, sidebar rail, page, one card with an accent bar and two text lines; colours passed as CSS variables `--tp-chrome`, `--tp-page`, `--tp-surface`, `--tp-accent`, `--tp-line`, `--tp-radius` through `CspStyleProvider`'s mechanism (no inline `style` attribute outside it). Previews follow the resolved mode.
- Each tile: a native `<input type="radio">` laid over the tile (`position: absolute; inset: 0; opacity: 0`), never `display: none`.
- Selected tile: `outline: 2px solid var(--ds-text-primary); outline-offset: 2px` and a check badge. Never the accent. Keyboard focus: `outline: 2px dashed var(--ds-focus)`. Mini-page border `1px solid var(--ds-text-tertiary)`. Under `forced-colors: active`: `Highlight` for selection, `CanvasText` for focus.
- A change made with arrow keys or Space calls `chooseTheme(id, { animate: false, defer: true })`; a pointer change calls `chooseTheme(id)`. Closing calls `flush()`.
- Closes on Esc (focus returns to the trigger), on the trigger, on Tab leaving the panel, on a pointer-down outside. Opening focuses the checked Appearance radio. `ArrowDown` on the trigger opens it.

- [ ] **Step 1: Write the failing tests**

```tsx
it('opens as a non-modal dialog named "Appearance and theme" with focus on the checked mode', async () => {});
it('lists the seven looks in order, the saved one checked', () => {
  expect(screen.getAllByRole('radio', { name: /Goldbell charcoal|Materialist brass|Vault green|Blush pink|Flint ink|Mineral teal|Dusk plum/ })).toHaveLength(7);
});
it('look radios are one group: one name, one tab stop', () => {});
it('arrow keys change the look without animation and save once on close', async () => {
  // open, focus the checked look, ArrowRight ×3 → chooseTheme called 3× with { animate: false, defer: true }; Escape → flush called once; focus on the trigger
});
it('a click saves at once and keeps the panel open', async () => {});
it('stays open while the page behind is used; closes on outside pointer-down, Tab-out, Escape and the trigger', async () => {});
it('has no backdrop and no reset footer', () => {
  expect(screen.queryByText(/Reset to/)).toBeNull();
});
it('the trigger names the look and the mode', () => {
  expect(screen.getByRole('button', { name: 'Theme: Vault green, Dark. Choose a theme.' })).toBeInTheDocument();
});
it('mini-pages come from THEME_PREVIEWS for the resolved mode', () => {});
```

In `polish-guards.test.ts`, on `picker.css`: the radio rule has `opacity: 0` and `inset: 0` and neither `display: none` nor `visibility: hidden`; a `:checked` rule uses `--ds-text-primary` and no `:checked` rule mentions `--ds-accent`; focus rule uses `--ds-focus` dashed; a `forced-colors: active` block uses `Highlight`; `[data-theme-panel][hidden] { display: none !important; }` exists.

- [ ] **Step 2: Run** `npx vitest run src/components/layout/topbar tests/design` — FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** — PASS. Harness: `--screen picker` for all seven looks × light,dark × 320,375,768,1440: no overflow at any width (baseline: 64 px off-screen at 320, 9 px at 375); zero axe violations inside the panel. `drive`: open with the keyboard, cycle through every look with ArrowRight, Escape, reload — the last look is applied and the fixture recorded one write.
- [ ] **Step 5: Commit** — `feat(theme): stay-open picker with generated previews and keyboard cycling`

---

### Task 3.7: Per-look signatures, display font, row height

**Files:** Create `src/app/theme/signatures.css`, `src/app/theme/fonts.css`; Modify `src/app/globals.css` (imports; the `--font-display` pin at 284; the family rule at 293), `src/components/ui/table/tableClasses.ts`, `src/components/ui/Button.tsx`, `StatusBadge.tsx` and the segmented control (add `data-pill` hooks); Test `tests/design/polish-guards.test.ts`.

**Interfaces:**
- `fonts.css`: `@font-face { font-family: 'Fraunces'; src: url('../fonts/Fraunces-latin.woff2') format('woff2'); font-weight: 100 900; font-display: swap; }` and `:root { --font-fraunces: 'Fraunces'; }`. No `next/font` entry, no preload: the file is fetched only when a painted element uses it.
- `.dashboard-theme { --font-display: var(--ds-font-display); }` and `.dashboard-theme :is(.page-title, .crm-page-title, .signature-value) { font-family: var(--font-display); }`. Charcoal's `--ds-font-display` is `var(--font-sans)`.
- `signatures.css` (every selector starts with `html[data-theme='<id>']`, values are tokens or `color-mix()` of tokens only):
  - `materialist`: `.dashboard-header` bottom border `1px solid color-mix(in srgb, var(--ds-accent) 35%, var(--ds-header-border))`; table header bottom rule `color-mix(in srgb, var(--ds-accent) 30%, var(--ds-border))`
  - `vault`: `.dashboard-header` bottom border `color-mix(in srgb, var(--ds-chrome-mark) 45%, var(--ds-chrome-bg))`
  - `flint`, light only (`:not([data-mode='dark'])`): the sidebar brand glow is hidden
  - `pink`: `[data-pill]` (buttons, segments, badges) `border-radius: 999px`; first and last segment keep their outer rounding; table headers `background: var(--ds-accent-wash)`
- Default table rows in the kit: `min-height: var(--ds-row-height)`. `CHARCOAL_*['--ds-row-height']` is the kit's row height today, read from `tableClasses.ts`. Tables that set their own density are left alone.

- [ ] **Step 1: Write failing tests:** every selector in `signatures.css` begins with `html[data-theme='`; the file has no colour literal; `fonts.css` declares Fraunces from a relative URL and no `http`; `globals.css` no longer pins `--font-display: var(--font-sans)` inside `.dashboard-theme`.
- [ ] **Step 2: Run** — FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `npx vitest run tests/design src/components/ui` — PASS. Harness: default look vs the Task 3.4 capture: zero changed pixels; `--theme materialist,vault,flint,pink --screen command-center,record --width 1440`: the four signatures visible; the network log of a `charcoal` run has no request for `Fraunces`, a `materialist` run has one.
- [ ] **Step 5: Commit** — `feat(theme): per-look signatures, Fraunces titles on Materialist, per-look row height`

---

### Task 3.8: Gates for every look

**Files:** Modify `tests/design/dark-mode-guards.test.ts`, `tests/design/polish-guards.test.ts`, `tests/design/token-tier.test.ts`, and whatever CSS still holds a themable literal.

- [ ] **Step 1: Write the tests**

```ts
describe('colour literals live in the token files only', () => {
  const TOKEN_FILES = ['src/app/theme/themes.generated.css', 'src/lib/theme/pinned.ts', 'src/lib/theme/recipes.ts', 'src/lib/theme/resolve.ts', 'src/lib/theme/color.ts', 'src/lib/theme/previews.generated.ts'];
  it('no hex, rgb(), hsl() or oklch() elsewhere in dashboard CSS and TSX', () => {
    const hits = scanScope('dashboard', /#[0-9a-fA-F]{3,8}\b|\b(?:rgba?|hsla?|oklch|oklab)\(/, 'colour-literal')
      .filter((hit) => !TOKEN_FILES.some((file) => hit.startsWith(file)));
    expect(hits).toEqual([]);
  });
});
describe('print safety', () => {
  it("every [data-mode='dark'] rule in src/app sits inside @media screen", () => {});
});
```

`globals.css`'s stay-literal tokens (Stage 1, Task 1.2) carry `polish-allow:colour-literal pinned`. SVG `fill`/`stroke` attributes holding `#` values in TSX count as hits.

`dark-mode-guards.test.ts` is look-independent already (it bans classes, not values); it gains two bans so no page can bypass a look: `bg-chrome`, `text-chrome*` and `bg-header` outside `src/components/layout`, and `data-theme` / `data-palette` attribute selectors or reads outside `src/lib/theme`, `src/app/theme` and `src/components/providers`.

- [ ] **Step 2: Run** — FAIL with the remaining literals.
- [ ] **Step 3: Fix.** A literal that should follow the look becomes a token (new `--ds-*` name in `tokens.ts`, value in the resolver and both pinned sets, pinned values equal to the old literal). A literal that is a fixed identity gets the marker with its reason.
- [ ] **Step 4: Run** `npm test` — PASS, including the matrix of Task 3.1 and the no-undefined-token gate of Stage 1.
- [ ] **Step 5: Commit** — `test(theme): colour-literal and print-safety gates across the dashboard`

---

### Task 3.9: Stage proof (lead)

- [ ] **Step 1: Gates** — `npm run lint`, `npx tsc --noEmit`, `npm test`, `npm run build`.
- [ ] **Step 2: Full matrix** into `$PROOF/stage3/final`: 31 scenes × 7 looks × 2 modes × 6 widths (about 2,600 images, 45 minutes). Per look and mode: no page overflow the default look does not have; zero axe contrast violations on any look (the gate promised it; this is the rendered check).
- [ ] **Step 3: Default look** vs `$PROOF/stage2/final` with `--map paper-gold=charcoal`: zero changed pixels outside the shots named in `gate-forced-changes.md`.
- [ ] **Step 4: Driven as a user** — mouse: open, pick each look, switch mode, reload. Keyboard: Tab to the trigger, ArrowDown, cycle looks, Escape, reload. Recorded as a screen recording per run in `$PROOF/stage3/drive/`.
- [ ] **Step 5: Real server** — sign in, pick Vault green in dark, sign out, sign in, see it applied. This needs `E2E_EMAIL` / `E2E_PASSWORD` from the user and writes one `ui:theme` preference row for that account on the UAT database, which local dev shares. The lead asks the user before running it; without their go-ahead the step is reported as not proven.
- [ ] **Step 6:** Gemini 4 Neon (extra high) reviews the stage diff: a path that writes the preference without a user action; an attribute left on `<html>` outside the dashboard; a look whose rendered contrast depends on `color-mix()` the matrix does not cover.
- [ ] **Step 7:** Opus 5.5 rewrites the theme sections of `DESIGN_SYSTEM.md` (looks, tokens, chrome, picker, gates) and the theme lines of `AGENTS.md`. Lead commits: `docs: looks, chrome tokens and theme gates`.
- [ ] **Step 8: Report to the user** with a contact sheet of each look in light and dark, the gate-forced list, and what was not proven.
