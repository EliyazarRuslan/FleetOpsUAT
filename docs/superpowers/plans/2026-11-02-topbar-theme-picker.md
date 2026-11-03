# Top Bar + Theme Picker Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace the dashboard `Header` with a CRM-style top bar (breadcrumb, ⌘K page search, live socket pill, AI button, theme picker, avatar menu) and let every user pick one of 12 colour palettes, saved to their account.

**Architecture:** Palettes are CSS custom-property override blocks keyed by `:root[data-palette="<id>"]` in a new `palettes.css`; the default (`paper-gold`) is the existing `@theme`. The user's choice lives in `fc_user_preferences` under key `ui:theme`, is returned by `GET /api/auth/me` (which the dashboard layout already awaits before rendering), and is applied to `<html>` by a `ThemeProvider`. The top bar is split into small components under `src/components/layout/topbar/`; popovers coordinate through the existing `OverlayProvider`.

**Tech Stack:** Next.js 16 App Router, React 19, Tailwind CSS v4 (`@theme` tokens), zod 4, mssql, socket.io-client, Vitest + Testing Library (jsdom), Playwright.

**Spec:** `docs/superpowers/specs/2026-11-02-topbar-theme-picker-design.md`

**Branch:** `feat/topbar-theme` (already created).

---

## Ground rules for every task

- **CSP:** production sets `style-src-attr 'none'`. **Never use the `style={…}` prop.** All colour/size must come from classes (Tailwind utilities or CSS in `globals.css` / `palettes.css`).
- **Tokens, not hex,** in components. Hex is allowed only in `globals.css` / `palettes.css`.
- Component tests start with `// @vitest-environment jsdom` and call `cleanup()` in `afterEach`.
- Run a single test file with `npx vitest run <path>`.
- Do **not** run `npm run build` while PM2 dev is up: `pm2 stop fleetops-web-4010` first, then `pm2 restart fleetops-web-4010` after.

## Spec deltas found while planning

1. `.dashboard-theme` already re-maps the `--color-command-*` ramp onto surface/cream/charcoal, so palettes **do not** override the command ramp (spec listed it).
2. `--color-sidebar-active` is defined but unused, so palettes do not override it.
3. Two new tokens: `--color-on-primary` (text on accent fills) and `--color-primary-on-dark` (accent used as text on charcoal). Defaults keep today's look.
4. Socket status has four states: `connecting` (initial, amber "Connecting…"), `connected`, `reconnecting`, `offline`.
5. Small screens: the search input stays visible (flex-1, narrow) instead of collapsing to a 🔍 icon, and the breadcrumb hides below `md` to make room. Avoids a second open/close state for no user benefit; revisit only if 320px screenshots (Task 12) overflow.

## File map

| File | Status | Responsibility |
|---|---|---|
| `src/lib/theme/palettes.ts` | create | Palette registry (ids, names) |
| `src/lib/theme/theme.ts` | create | `ui:theme` key, zod schema, defaults, parsers |
| `src/lib/theme/dom.ts` | create | Apply/clear `data-palette` on `<html>` |
| `src/lib/theme/theme.test.ts` | create | Schema + parser tests |
| `src/app/palettes.css` | create | 11 palette override blocks + swatch classes |
| `src/app/globals.css` | modify | import palettes.css, add 2 default tokens |
| `tests/design/color-contrast.test.ts` | modify | contrast loop per palette + registry/CSS parity |
| `src/app/api/auth/me/route.ts` | modify | return `theme` |
| `src/app/api/auth/me/route.test.ts` | create | `/me` theme tests |
| `src/app/api/user-preferences/route.ts` | modify | validate `ui:theme` on PUT |
| `src/app/api/user-preferences/route.test.ts` | create | PUT validation tests |
| `src/components/ui/Button.tsx` | modify | primary label uses `--color-on-primary` |
| 20 dashboard components (Task 5) | modify | accent-on-charcoal text → `--color-primary-on-dark` |
| `src/hooks/useSocketStatus.ts` | create | socket status store + hook |
| `src/hooks/useSocketStatus.test.ts` | create | store tests |
| `src/hooks/useSocketEvents.ts` | modify | publish connect/disconnect into the store |
| `src/components/providers/useTheme.ts` | create | theme context + hook |
| `src/components/providers/ThemeProvider.tsx` | create | theme state, apply, save with revert |
| `src/components/providers/ThemeProvider.test.tsx` | create | provider tests |
| `src/components/providers/useOverlay.ts` | modify | add `'theme'` and `'search'` overlay names |
| `src/components/layout/topbar/types.ts` | create | `TopBarUser` type |
| `src/components/layout/topbar/IconButton.tsx` | create | shared 36px trigger |
| `src/components/layout/topbar/LiveStatusPill.tsx` (+ test) | create | socket pill |
| `src/components/layout/topbar/PaletteGrid.tsx` | create | 4×3 roving-tabindex radio grid |
| `src/components/layout/topbar/ThemePicker.tsx` (+ test) | create | popover |
| `src/components/layout/topbar/page-search.ts` (+ test) | create | pure page filter |
| `src/components/layout/topbar/PageSearch.tsx` (+ test) | create | ⌘K combobox |
| `src/components/layout/topbar/AccountMenu.tsx` | create | avatar + menu (moved from Header) |
| `src/components/layout/topbar/TopBar.tsx` | create | composition |
| `src/components/layout/Header.tsx` | delete | replaced by TopBar |
| `src/app/(dashboard)/layout.tsx` | modify | ThemeProvider + TopBar, `theme` on user |
| `src/components/chat/ChatBubble.tsx` | modify | floating trigger hidden at `lg+` |
| `tests/e2e/topbar.spec.ts` | create | persistence + ⌘K + screenshots |
| `DESIGN_SYSTEM.md` | modify | document palettes + new tokens |

---

### Task 1: Palette registry and theme schema

**Files:**
- Create: `src/lib/theme/palettes.ts`, `src/lib/theme/theme.ts`, `src/lib/theme/dom.ts`
- Test: `src/lib/theme/theme.test.ts`

- [ ] **Step 1: Write the failing test** — `src/lib/theme/theme.test.ts`

```ts
import { describe, expect, it } from 'vitest';
import { PALETTES, DEFAULT_PALETTE } from './palettes';
import { DEFAULT_THEME, THEME_PREF_KEY, parseStoredTheme, parseTheme, themeSchema } from './theme';

describe('palette registry', () => {
  it('has 12 unique palettes with paper-gold first and default', () => {
    expect(PALETTES).toHaveLength(12);
    expect(new Set(PALETTES.map((p) => p.id)).size).toBe(12);
    expect(PALETTES[0].id).toBe('paper-gold');
    expect(DEFAULT_PALETTE).toBe('paper-gold');
  });
});

describe('theme schema', () => {
  it('uses the ui:theme preference key', () => {
    expect(THEME_PREF_KEY).toBe('ui:theme');
  });
  it('accepts a known palette in light mode', () => {
    expect(themeSchema.safeParse({ palette: 'teal-slate', mode: 'light' }).success).toBe(true);
  });
  it('rejects unknown palettes, dark mode (not shipped) and extra keys', () => {
    expect(themeSchema.safeParse({ palette: 'neon', mode: 'light' }).success).toBe(false);
    expect(themeSchema.safeParse({ palette: 'teal-slate', mode: 'dark' }).success).toBe(false);
    expect(themeSchema.safeParse({ palette: 'teal-slate', mode: 'light', x: 1 }).success).toBe(false);
  });
  it('parseTheme falls back to the default on bad input', () => {
    expect(parseTheme({ palette: 'neon' })).toEqual(DEFAULT_THEME);
    expect(parseTheme(null)).toEqual(DEFAULT_THEME);
    expect(parseTheme({ palette: 'ruby-wine', mode: 'light' })).toEqual({ palette: 'ruby-wine', mode: 'light' });
  });
  it('parseStoredTheme handles null, malformed JSON and valid JSON', () => {
    expect(parseStoredTheme(null)).toEqual(DEFAULT_THEME);
    expect(parseStoredTheme('{not json')).toEqual(DEFAULT_THEME);
    expect(parseStoredTheme('{"palette":"graphite","mode":"light"}')).toEqual({ palette: 'graphite', mode: 'light' });
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run src/lib/theme/theme.test.ts`
Expected: FAIL — `Failed to resolve import "./palettes"`.

- [ ] **Step 3: Implement** — `src/lib/theme/palettes.ts`

```ts
/**
 * Colour palettes a user can pick in the top-bar theme picker. Ids map 1:1 to
 * `:root[data-palette="<id>"]` blocks in src/app/palettes.css; `paper-gold`
 * has no block — it is the default @theme in globals.css.
 */
export const PALETTES = [
  { id: 'paper-gold', name: 'Paper gold' },
  { id: 'graphite', name: 'Graphite' },
  { id: 'copper-sand', name: 'Copper sand' },
  { id: 'teal-slate', name: 'Teal slate' },
  { id: 'royal-indigo', name: 'Royal indigo' },
  { id: 'ruby-wine', name: 'Ruby wine' },
  { id: 'sunset-amber', name: 'Sunset amber' },
  { id: 'midnight-navy', name: 'Midnight navy' },
  { id: 'sage-olive', name: 'Sage olive' },
  { id: 'rose-gold', name: 'Rose gold' },
  { id: 'clear-sky', name: 'Clear sky' },
  { id: 'deep-forest', name: 'Deep forest' },
] as const;

export type PaletteId = (typeof PALETTES)[number]['id'];

export const PALETTE_IDS = PALETTES.map((p) => p.id) as [PaletteId, ...PaletteId[]];

export const DEFAULT_PALETTE: PaletteId = 'paper-gold';

export function paletteName(id: PaletteId): string {
  return PALETTES.find((p) => p.id === id)?.name ?? 'Paper gold';
}
```

`src/lib/theme/theme.ts`

```ts
import { z } from 'zod';
import { DEFAULT_PALETTE, PALETTE_IDS } from './palettes';

/** fc_user_preferences.pref_key for the user's theme. */
export const THEME_PREF_KEY = 'ui:theme';

/** Dark/system modes are not shipped yet — only 'light' is accepted. */
export const themeSchema = z
  .object({
    palette: z.enum(PALETTE_IDS),
    mode: z.literal('light'),
  })
  .strict();

export type ThemePref = z.infer<typeof themeSchema>;

export const DEFAULT_THEME: ThemePref = { palette: DEFAULT_PALETTE, mode: 'light' };

export function parseTheme(raw: unknown): ThemePref {
  const result = themeSchema.safeParse(raw);
  return result.success ? result.data : DEFAULT_THEME;
}

/** Parse the JSON string stored in fc_user_preferences.value. */
export function parseStoredTheme(json: string | null | undefined): ThemePref {
  if (!json) return DEFAULT_THEME;
  try {
    return parseTheme(JSON.parse(json));
  } catch {
    return DEFAULT_THEME;
  }
}
```

`src/lib/theme/dom.ts`

```ts
import { DEFAULT_PALETTE, type PaletteId } from './palettes';

/**
 * Palette lives on <html> so body-level portals (dialogs, toasts) inherit it.
 * The default palette is "no attribute" — the base @theme.
 */
export function applyPalette(id: PaletteId): void {
  const root = document.documentElement;
  if (id === DEFAULT_PALETTE) delete root.dataset.palette;
  else root.dataset.palette = id;
}

export function clearPalette(): void {
  delete document.documentElement.dataset.palette;
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run src/lib/theme/theme.test.ts`
Expected: PASS (6 tests).

- [ ] **Step 5: Commit**

```bash
git add src/lib/theme
git commit -m "feat(theme): palette registry and ui:theme schema"
```

---

### Task 2: Palette CSS, new tokens, contrast tests

**Files:**
- Create: `src/app/palettes.css`
- Modify: `src/app/globals.css` (line 1 import; `@theme` primary block lines 9–17)
- Test: `tests/design/color-contrast.test.ts`

- [ ] **Step 1: Write the failing tests** — append to `tests/design/color-contrast.test.ts` (keep the existing content; add the import at the top with the others)

```ts
import { PALETTES } from '../../src/lib/theme/palettes';

const paletteCss = readFileSync('src/app/palettes.css', 'utf8');

function paletteBlock(id: string): string {
  const match = paletteCss.match(new RegExp(`:root\\[data-palette="${id}"\\]\\s*\\{([^}]+)\\}`));
  if (!match) throw new Error(`Missing palette block ${id}`);
  return match[1];
}
/** Token value inside a palette block, falling back to the base theme. */
function paletteToken(id: string, name: string): string {
  const own = paletteBlock(id).match(new RegExp(`${name}:\\s*([^;]+);`))?.[1].trim();
  return own ?? token(name);
}
function hexContrast(fgHex: string, bgHex: string): number {
  const a = luminance(fgHex);
  const b = luminance(bgHex);
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}

describe('palette registry ↔ palettes.css', () => {
  it('has a CSS block for every non-default palette and a swatch for every palette', () => {
    for (const { id } of PALETTES) {
      if (id !== 'paper-gold') expect(() => paletteBlock(id)).not.toThrow();
      expect(paletteCss).toContain(`.palette-swatch[data-swatch="${id}"]`);
    }
  });
  it('has no CSS block for an unknown palette', () => {
    const ids = [...paletteCss.matchAll(/:root\[data-palette="([\w-]+)"\]/g)].map((m) => m[1]);
    expect(ids.every((id) => PALETTES.some((p) => p.id === id))).toBe(true);
  });
});

describe('every palette keeps enhanced contrast', () => {
  const ink = ['--color-charcoal', '--color-primary-accessible', '--color-primary-accessible-hover', '--color-neutral-500', '--color-neutral-600'];
  const light = ['--color-surface-raised', '--color-cream', '--color-muted-bg', '--color-primary-50', '--color-primary-100'];
  for (const { id } of PALETTES.filter((p) => p.id !== 'paper-gold')) {
    for (const fg of ink) {
      for (const bg of light) {
        it(`${id}: ${fg} on ${bg} meets 7:1`, () => {
          expect(hexContrast(paletteToken(id, fg), paletteToken(id, bg))).toBeGreaterThanOrEqual(7);
        });
      }
    }
    it(`${id}: on-primary label on primary fill meets 4.5:1`, () => {
      expect(hexContrast(paletteToken(id, '--color-on-primary'), paletteToken(id, '--color-primary'))).toBeGreaterThanOrEqual(4.5);
    });
    it(`${id}: primary-on-dark on charcoal meets 7:1`, () => {
      expect(hexContrast(paletteToken(id, '--color-primary-on-dark'), token('--color-charcoal'))).toBeGreaterThanOrEqual(7);
    });
  }
  it('paper-gold on-primary and on-dark defaults are legible', () => {
    expect(contrast('--color-on-primary', '--color-primary')).toBeGreaterThanOrEqual(4.5);
    expect(contrast('--color-primary-on-dark', '--color-charcoal')).toBeGreaterThanOrEqual(7);
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run tests/design/color-contrast.test.ts`
Expected: FAIL — `ENOENT ... src/app/palettes.css`.

- [ ] **Step 3: Add default tokens** — in `src/app/globals.css` inside `@theme`, directly after `--color-primary-accessible-hover: #553600;` (line 17) add:

```css
  --color-on-primary: #1C1C1E;         /* label on accent fills (gold → charcoal) */
  --color-primary-on-dark: #F5A623;    /* accent used as text on charcoal */
```

and change line 1 from `@import "tailwindcss";` to:

```css
@import "tailwindcss";
@import "./palettes.css";
```

- [ ] **Step 4: Create** `src/app/palettes.css` (values pre-computed: every block passes the Step 1 checks)

```css
/*
 * User-selectable palettes (top-bar theme picker). Each block overrides the
 * accent ramp + canvas/border tint; charcoal sidebar, white cards, text
 * neutrals and status colours are never overridden. `paper-gold` is the base
 * @theme in globals.css and has no block. Ids must match
 * src/lib/theme/palettes.ts — tests/design/color-contrast.test.ts enforces
 * parity and 7:1 text contrast.
 */
:root[data-palette="graphite"] {
  --color-primary: #4B5563; --color-primary-light: #616976; --color-primary-lighter: #767E88;
  --color-primary-dark: #414955; --color-primary-hover: #414955;
  --color-primary-50: #F4F5F6; --color-primary-100: #E9EBEC;
  --color-primary-accessible: #454E5B; --color-primary-accessible-hover: #39404B;
  --color-on-primary: #FFFFFF; --color-primary-on-dark: #A1A7AE;
  --color-cream: #F2F3F5; --color-surface: #F2F3F5; --color-neutral-100: #F2F3F5;
  --color-warm-border: #D4D7DB; --color-neutral-200: #D4D7DB;
  --color-muted-bg: #FAFAFB; --color-neutral-50: #FAFAFB;
}
:root[data-palette="copper-sand"] {
  --color-primary: #B45F2C; --color-primary-light: #BD7245; --color-primary-lighter: #C6855F;
  --color-primary-dark: #9B5226; --color-primary-hover: #9B5226;
  --color-primary-50: #FBF5F2; --color-primary-100: #F5E9E1;
  --color-primary-accessible: #773F1D; --color-primary-accessible-hover: #623418;
  --color-on-primary: #FFFFFF; --color-primary-on-dark: #D19C7C;
  --color-cream: #F6F0EA; --color-surface: #F6F0EA; --color-neutral-100: #F6F0EA;
  --color-warm-border: #EAD6C8; --color-neutral-200: #EAD6C8;
  --color-muted-bg: #FBF9F7; --color-neutral-50: #FBF9F7;
}
:root[data-palette="teal-slate"] {
  --color-primary: #0E8579; --color-primary-light: #2B9489; --color-primary-lighter: #48A299;
  --color-primary-dark: #0C7268; --color-primary-hover: #0C7268;
  --color-primary-50: #F1F8F7; --color-primary-100: #DEEFED;
  --color-primary-accessible: #095850; --color-primary-accessible-hover: #074842;
  --color-on-primary: #FFFFFF; --color-primary-on-dark: #6AB3AC;
  --color-cream: #EEF4F3; --color-surface: #EEF4F3; --color-neutral-100: #EEF4F3;
  --color-warm-border: #C6E0DD; --color-neutral-200: #C6E0DD;
  --color-muted-bg: #F8FBFA; --color-neutral-50: #F8FBFA;
}
:root[data-palette="royal-indigo"] {
  --color-primary: #4F46E5; --color-primary-light: #645CE8; --color-primary-lighter: #7972EB;
  --color-primary-dark: #443CC5; --color-primary-hover: #443CC5;
  --color-primary-50: #F4F4FD; --color-primary-100: #EAE9FC;
  --color-primary-accessible: #3F38B7; --color-primary-accessible-hover: #342E96;
  --color-on-primary: #FFFFFF; --color-primary-on-dark: #A39FF1;
  --color-cream: #F1F1F9; --color-surface: #F1F1F9; --color-neutral-100: #F1F1F9;
  --color-warm-border: #D4D2F5; --color-neutral-200: #D4D2F5;
  --color-muted-bg: #F9F9FD; --color-neutral-50: #F9F9FD;
}
:root[data-palette="ruby-wine"] {
  --color-primary: #B4234A; --color-primary-light: #BD3D60; --color-primary-lighter: #C65875;
  --color-primary-dark: #9B1E40; --color-primary-hover: #9B1E40;
  --color-primary-50: #FBF2F4; --color-primary-100: #F7E7EB;
  --color-primary-accessible: #941D3D; --color-primary-accessible-hover: #791832;
  --color-on-primary: #FFFFFF; --color-primary-on-dark: #DB95A8;
  --color-cream: #F8EEF0; --color-surface: #F8EEF0; --color-neutral-100: #F8EEF0;
  --color-warm-border: #ECC9D2; --color-neutral-200: #ECC9D2;
  --color-muted-bg: #FCF8F9; --color-neutral-50: #FCF8F9;
}
:root[data-palette="sunset-amber"] {
  --color-primary: #D97706; --color-primary-light: #DE8724; --color-primary-lighter: #E29842;
  --color-primary-dark: #BB6605; --color-primary-hover: #BB6605;
  --color-primary-50: #FDF7F0; --color-primary-100: #F9E9D7;
  --color-primary-accessible: #754003; --color-primary-accessible-hover: #603402;
  --color-on-primary: #1C1C1E; --color-primary-on-dark: #E29842;
  --color-cream: #FBF1E6; --color-surface: #FBF1E6; --color-neutral-100: #FBF1E6;
  --color-warm-border: #F5DBBE; --color-neutral-200: #F5DBBE;
  --color-muted-bg: #FDF9F5; --color-neutral-50: #FDF9F5;
}
:root[data-palette="midnight-navy"] {
  --color-primary: #1D4ED8; --color-primary-light: #3863DD; --color-primary-lighter: #5378E1;
  --color-primary-dark: #1943BA; --color-primary-hover: #1943BA;
  --color-primary-50: #F1F4FD; --color-primary-100: #E5EBFB;
  --color-primary-accessible: #1842B5; --color-primary-accessible-hover: #143694;
  --color-on-primary: #FFFFFF; --color-primary-on-dark: #8EA7EC;
  --color-cream: #EEF2F9; --color-surface: #EEF2F9; --color-neutral-100: #EEF2F9;
  --color-warm-border: #C8D4F3; --color-neutral-200: #C8D4F3;
  --color-muted-bg: #F8FAFD; --color-neutral-50: #F8FAFD;
}
:root[data-palette="sage-olive"] {
  --color-primary: #4D7C0F; --color-primary-light: #628C2C; --color-primary-lighter: #789B49;
  --color-primary-dark: #426B0D; --color-primary-hover: #426B0D;
  --color-primary-50: #F4F7F1; --color-primary-100: #E7EDDF;
  --color-primary-accessible: #34540A; --color-primary-accessible-hover: #2B4508;
  --color-on-primary: #FFFFFF; --color-primary-on-dark: #94B06F;
  --color-cream: #F1F4EA; --color-surface: #F1F4EA; --color-neutral-100: #F1F4EA;
  --color-warm-border: #D3DEC3; --color-neutral-200: #D3DEC3;
  --color-muted-bg: #F9FBF7; --color-neutral-50: #F9FBF7;
}
:root[data-palette="rose-gold"] {
  --color-primary: #B8717C; --color-primary-light: #C1828C; --color-primary-lighter: #C9939B;
  --color-primary-dark: #9E616B; --color-primary-hover: #9E616B;
  --color-primary-50: #FBF6F7; --color-primary-100: #F4E8EA;
  --color-primary-accessible: #6B4248; --color-primary-accessible-hover: #58363B;
  --color-on-primary: #1C1C1E; --color-primary-on-dark: #CD9CA3;
  --color-cream: #F8EFEF; --color-surface: #F8EFEF; --color-neutral-100: #F8EFEF;
  --color-warm-border: #ECD8DA; --color-neutral-200: #ECD8DA;
  --color-muted-bg: #FCF9F9; --color-neutral-50: #FCF9F9;
}
:root[data-palette="clear-sky"] {
  --color-primary: #0891B2; --color-primary-light: #269EBB; --color-primary-lighter: #43ABC4;
  --color-primary-dark: #077D99; --color-primary-hover: #077D99;
  --color-primary-50: #F0F8FA; --color-primary-100: #DAEFF3;
  --color-primary-accessible: #055467; --color-primary-accessible-hover: #044554;
  --color-on-primary: #1C1C1E; --color-primary-on-dark: #57B4CB;
  --color-cream: #ECF6FA; --color-surface: #ECF6FA; --color-neutral-100: #ECF6FA;
  --color-warm-border: #C3E4ED; --color-neutral-200: #C3E4ED;
  --color-muted-bg: #F7FBFD; --color-neutral-50: #F7FBFD;
}
:root[data-palette="deep-forest"] {
  --color-primary: #166534; --color-primary-light: #32774C; --color-primary-lighter: #4E8A65;
  --color-primary-dark: #13572D; --color-primary-hover: #13572D;
  --color-primary-50: #F1F6F3; --color-primary-100: #E4EDE8;
  --color-primary-accessible: #13592E; --color-primary-accessible-hover: #104926;
  --color-on-primary: #FFFFFF; --color-primary-on-dark: #8BB29A;
  --color-cream: #EDF3EE; --color-surface: #EDF3EE; --color-neutral-100: #EDF3EE;
  --color-warm-border: #C6D9CD; --color-neutral-200: #C6D9CD;
  --color-muted-bg: #F8FAF8; --color-neutral-50: #F8FAF8;
}

/* Picker swatches: diagonal split of canvas + accent (static colours on purpose —
   each swatch previews its own palette regardless of the active one). */
.palette-swatch { background: linear-gradient(135deg, var(--swatch-canvas) 50%, var(--swatch-accent) 50%); }
.palette-swatch[data-swatch="paper-gold"]    { --swatch-canvas: #F5F0EB; --swatch-accent: #F5A623; }
.palette-swatch[data-swatch="graphite"]      { --swatch-canvas: #F2F3F5; --swatch-accent: #4B5563; }
.palette-swatch[data-swatch="copper-sand"]   { --swatch-canvas: #F6F0EA; --swatch-accent: #B45F2C; }
.palette-swatch[data-swatch="teal-slate"]    { --swatch-canvas: #EEF4F3; --swatch-accent: #0E8579; }
.palette-swatch[data-swatch="royal-indigo"]  { --swatch-canvas: #F1F1F9; --swatch-accent: #4F46E5; }
.palette-swatch[data-swatch="ruby-wine"]     { --swatch-canvas: #F8EEF0; --swatch-accent: #B4234A; }
.palette-swatch[data-swatch="sunset-amber"]  { --swatch-canvas: #FBF1E6; --swatch-accent: #D97706; }
.palette-swatch[data-swatch="midnight-navy"] { --swatch-canvas: #EEF2F9; --swatch-accent: #1D4ED8; }
.palette-swatch[data-swatch="sage-olive"]    { --swatch-canvas: #F1F4EA; --swatch-accent: #4D7C0F; }
.palette-swatch[data-swatch="rose-gold"]     { --swatch-canvas: #F8EFEF; --swatch-accent: #B8717C; }
.palette-swatch[data-swatch="clear-sky"]     { --swatch-canvas: #ECF6FA; --swatch-accent: #0891B2; }
.palette-swatch[data-swatch="deep-forest"]   { --swatch-canvas: #EDF3EE; --swatch-accent: #166534; }
```

- [ ] **Step 5: Run tests to verify they pass**

Run: `npx vitest run tests/design/color-contrast.test.ts`
Expected: PASS (existing 32 + new ~310 checks). If a single value fails, darken (for `-accessible`) or lighten (for `-100` / `-on-dark`) that one hex by ~2% and re-run — do not loosen the threshold.

- [ ] **Step 6: Commit**

```bash
git add src/app/palettes.css src/app/globals.css tests/design/color-contrast.test.ts
git commit -m "feat(theme): 11 contrast-checked palettes and on-primary/on-dark tokens"
```

---

### Task 3: `/api/auth/me` returns the user's theme

**Files:**
- Modify: `src/app/api/auth/me/route.ts`
- Test: `src/app/api/auth/me/route.test.ts`

- [ ] **Step 1: Write the failing test** — `src/app/api/auth/me/route.test.ts`

```ts
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

const m = vi.hoisted(() => ({
  getUserFromRequest: vi.fn(),
  userQuery: vi.fn(),
  prefQuery: vi.fn(),
}));

vi.mock('@/lib/auth', () => ({ getUserFromRequest: m.getUserFromRequest }));
vi.mock('@/lib/db', () => {
  const chain = (query: typeof m.userQuery) => {
    const req = { input: () => req, query };
    return req;
  };
  return {
    getPool: vi.fn(async () => ({ request: () => chain(m.userQuery) })),
    getReadPool: vi.fn(async () => ({ request: () => chain(m.prefQuery) })),
    sql: { Int: 'Int', NVarChar: () => 'NVarChar' },
  };
});

import { GET } from './route';

const row = {
  id: 2, email: 'e@x.sg', full_name: 'E', role: 'cce', roles: 'cce', branch_id: null,
  status: 'active', must_change_password: false, last_login_at: null,
};
const call = () => GET(new NextRequest('http://localhost/api/auth/me'));

beforeEach(() => {
  m.getUserFromRequest.mockReset().mockResolvedValue({ userId: 2 });
  m.userQuery.mockReset().mockResolvedValue({ recordset: [row] });
  m.prefQuery.mockReset().mockResolvedValue({ recordset: [] });
});

describe('GET /api/auth/me theme', () => {
  it('returns the default theme when no preference is stored', async () => {
    const body = await (await call()).json();
    expect(body.data.theme).toEqual({ palette: 'paper-gold', mode: 'light' });
  });
  it('returns the stored theme', async () => {
    m.prefQuery.mockResolvedValue({ recordset: [{ value: '{"palette":"teal-slate","mode":"light"}' }] });
    const body = await (await call()).json();
    expect(body.data.theme).toEqual({ palette: 'teal-slate', mode: 'light' });
  });
  it('returns the default for an unknown stored palette', async () => {
    m.prefQuery.mockResolvedValue({ recordset: [{ value: '{"palette":"neon","mode":"light"}' }] });
    const body = await (await call()).json();
    expect(body.data.theme.palette).toBe('paper-gold');
  });
  it('still returns the user when the theme read fails', async () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    m.prefQuery.mockRejectedValue(new Error('db down'));
    const res = await call();
    expect(res.status).toBe(200);
    expect((await res.json()).data.theme.palette).toBe('paper-gold');
    expect(spy).toHaveBeenCalled();
    spy.mockRestore();
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run src/app/api/auth/me/route.test.ts`
Expected: FAIL — `expected undefined to deeply equal { palette: 'paper-gold', mode: 'light' }`.

- [ ] **Step 3: Implement** — in `src/app/api/auth/me/route.ts`:

Replace the imports with:

```ts
import { NextRequest, NextResponse } from 'next/server';
import { getUserFromRequest } from '@/lib/auth';
import { getPool, getReadPool, sql } from '@/lib/db';
import { rolesOf, parseRolesCsv } from '@/types/auth';
import type { Role } from '@/types/auth';
import { DEFAULT_THEME, THEME_PREF_KEY, parseStoredTheme, type ThemePref } from '@/lib/theme/theme';

/** Display preference only — a failure must never block the session probe. */
async function readTheme(userId: number): Promise<ThemePref> {
  try {
    const pool = await getReadPool();
    const result = await pool
      .request()
      .input('uid', sql.Int, userId)
      .input('key', sql.NVarChar(100), THEME_PREF_KEY)
      .query('SELECT value FROM fc_user_preferences WHERE user_id = @uid AND pref_key = @key');
    return parseStoredTheme((result.recordset[0] as { value: string | null } | undefined)?.value);
  } catch (err) {
    console.error('[auth/me] theme read failed:', err);
    return DEFAULT_THEME;
  }
}
```

After `const roles = rolesOf(...)` add:

```ts
    const theme = await readTheme(user.id as number);
```

and add `theme,` as the last property of the returned `data` object (after `last_login_at: user.last_login_at,`).

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run src/app/api/auth/me/route.test.ts`
Expected: PASS (4 tests).

- [ ] **Step 5: Commit**

```bash
git add src/app/api/auth/me
git commit -m "feat(theme): return the user's theme from /api/auth/me"
```

---

### Task 4: Validate `ui:theme` on `PUT /api/user-preferences`

**Files:**
- Modify: `src/app/api/user-preferences/route.ts`
- Test: `src/app/api/user-preferences/route.test.ts`

- [ ] **Step 1: Write the failing test** — `src/app/api/user-preferences/route.test.ts`

```ts
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

const m = vi.hoisted(() => ({ getUserFromRequest: vi.fn(), query: vi.fn() }));

vi.mock('@/lib/auth', () => ({ getUserFromRequest: m.getUserFromRequest }));
vi.mock('@/lib/db', () => {
  const req = { input: () => req, query: m.query };
  return {
    getPool: vi.fn(async () => ({ request: () => req })),
    getReadPool: vi.fn(async () => ({ request: () => req })),
    sql: { Int: 'Int', NVarChar: () => 'NVarChar', MAX: 'MAX' },
  };
});

import { PUT } from './route';

const put = (body: unknown) =>
  PUT(new NextRequest('http://localhost/api/user-preferences', { method: 'PUT', body: JSON.stringify(body) }));

beforeEach(() => {
  m.getUserFromRequest.mockReset().mockResolvedValue({ userId: 2 });
  m.query.mockReset().mockResolvedValue({ rowsAffected: [1] });
});

describe('PUT /api/user-preferences — ui:theme', () => {
  it('saves a valid theme', async () => {
    const res = await put({ key: 'ui:theme', value: { palette: 'teal-slate', mode: 'light' } });
    expect(res.status).toBe(200);
    expect(m.query).toHaveBeenCalledTimes(1);
  });
  it('rejects an unknown palette without touching the DB', async () => {
    const res = await put({ key: 'ui:theme', value: { palette: 'neon', mode: 'light' } });
    expect(res.status).toBe(400);
    expect((await res.json()).error).toBe('Invalid theme');
    expect(m.query).not.toHaveBeenCalled();
  });
  it('rejects dark mode until it ships', async () => {
    expect((await put({ key: 'ui:theme', value: { palette: 'teal-slate', mode: 'dark' } })).status).toBe(400);
  });
  it('leaves other keys unvalidated', async () => {
    expect((await put({ key: 'replacements:collapsed', value: ['a'] })).status).toBe(200);
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run src/app/api/user-preferences/route.test.ts`
Expected: FAIL — "rejects an unknown palette" gets 200.

- [ ] **Step 3: Implement** — in `src/app/api/user-preferences/route.ts` add the import:

```ts
import { THEME_PREF_KEY, themeSchema } from '@/lib/theme/theme';
```

and in `PUT`, directly after `const { key, value } = parsed.data;` add:

```ts
    if (key === THEME_PREF_KEY && !themeSchema.safeParse(value).success) {
      return NextResponse.json({ success: false, error: 'Invalid theme' }, { status: 400 });
    }
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run src/app/api/user-preferences/route.test.ts`
Expected: PASS (4 tests).

- [ ] **Step 5: Commit**

```bash
git add src/app/api/user-preferences
git commit -m "feat(theme): validate ui:theme preference on save"
```

---

### Task 5: Make accent text and button labels palette-safe

Dark accents (indigo, navy, forest…) are unreadable as text on charcoal and need white labels on fills. This task routes those usages through the two new tokens. With the default palette nothing changes visually (`--color-on-primary` = charcoal, `--color-primary-on-dark` = gold).

**Files:**
- Modify: `src/components/ui/Button.tsx:68`
- Modify (accent text on charcoal): the files listed in Step 3

- [ ] **Step 1: Write the failing test** — append to `tests/design/color-contrast.test.ts`

```ts
describe('accent text routes through palette-safe tokens', () => {
  it('primary Button label uses --color-on-primary', () => {
    const button = readFileSync('src/components/ui/Button.tsx', 'utf8');
    expect(button).toContain('text-[var(--color-on-primary)]');
    expect(button).not.toMatch(/border-\[var\(--color-primary\)\] text-\[var\(--color-charcoal\)\]/);
  });
  it('dashboard eyebrow/group labels on charcoal use --color-primary-on-dark', () => {
    const files = [
      'src/components/layout/Sidebar.tsx',
      'src/components/command-center/JobExpandModal.tsx',
      'src/components/command-center/PromoteModal.tsx',
      'src/components/command-center/SendToRunnerModal.tsx',
      'src/app/(dashboard)/command-center/_components/AssignReplacementModal.tsx',
      'src/app/(dashboard)/open-rentals/_components/ExchangeButton.tsx',
      'src/components/fleet/DispatchModal.tsx',
      'src/components/recoveries/SrtFormModal.tsx',
      'src/components/recoveries/SendToBreakdownRunnerModal.tsx',
      'src/app/(dashboard)/management-dashboard/_components/TvMode.tsx',
      'src/components/incentives/time-record/DayReceiptRows.tsx',
    ];
    for (const file of files) {
      expect(readFileSync(file, 'utf8'), file).toContain('text-[var(--color-primary-on-dark)]');
    }
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run tests/design/color-contrast.test.ts -t "palette-safe"`
Expected: FAIL on both tests.

- [ ] **Step 3: Implement**

`src/components/ui/Button.tsx` line 68: change

```ts
    'border border-[var(--color-primary)] text-[var(--color-charcoal)] shadow-sm',
```

to

```ts
    'border border-[var(--color-primary)] text-[var(--color-on-primary)] shadow-sm',
```

For each file below, open it, confirm the element sits on a charcoal/dark surface (parent has `bg-charcoal`, `bg-[var(--color-charcoal)]`, a modal/band header with dark fill, or the sidebar), and replace **only that occurrence** of `text-[var(--color-primary)]` with `text-[var(--color-primary-on-dark)]`:

| File | Line | Element |
|---|---|---|
| `src/components/layout/Sidebar.tsx` | 20 | tenant name in sidebar |
| `src/components/command-center/JobExpandModal.tsx` | 147 | modal eyebrow |
| `src/components/command-center/PromoteModal.tsx` | 120 | modal eyebrow |
| `src/components/command-center/SendToRunnerModal.tsx` | 162 | modal eyebrow |
| `src/app/(dashboard)/command-center/_components/AssignReplacementModal.tsx` | 61 | modal eyebrow |
| `src/app/(dashboard)/open-rentals/_components/ExchangeButton.tsx` | 199 | modal eyebrow (not the checkbox at 349) |
| `src/components/fleet/DispatchModal.tsx` | 17 | modal eyebrow |
| `src/components/recoveries/SrtFormModal.tsx` | 174 | modal eyebrow |
| `src/components/recoveries/SendToBreakdownRunnerModal.tsx` | 275 | modal eyebrow |
| `src/app/(dashboard)/management-dashboard/_components/TvMode.tsx` | 108 | TV header brand |
| `src/components/incentives/time-record/DayReceiptRows.tsx` | 141 | chip on `bg-charcoal` |

If an eyebrow turns out to sit on a **light** surface, use `text-[var(--color-primary-accessible)]` instead and drop that file from the Step 1 list. Leave checkbox `text-[var(--color-primary)]` usages (they set the check accent, not text) and anything under `src/app/m/`, `src/app/q/`, `src/app/(auth)/` and `src/components/runner/` (no palette on those routes) unchanged.

The group-header labels in `PoolTableLg.tsx:39`, `BoardLayout.tsx:31`, `GroupedAccidentTable.tsx:183`, `GroupedAvailabilityTable.tsx:256`, `StandbyVehicleTab.tsx:91`, `TimesheetTab.tsx:264-265`, `EarningsPulse.tsx:32,80`, `LastServicingField.tsx:34`: check the surface the same way and apply the same rule (dark → `-on-dark`, light → `-accessible`).

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx vitest run tests/design/color-contrast.test.ts && npx tsc --noEmit`
Expected: PASS, no type errors.

- [ ] **Step 5: Commit**

```bash
git add -A src tests/design
git commit -m "feat(theme): route accent text and primary labels through palette-safe tokens"
```

---

### Task 6: Socket status store

**Files:**
- Create: `src/hooks/useSocketStatus.ts`
- Modify: `src/hooks/useSocketEvents.ts` (effect body + cleanup at line ~195)
- Test: `src/hooks/useSocketStatus.test.ts`

- [ ] **Step 1: Write the failing test** — `src/hooks/useSocketStatus.test.ts`

```ts
// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { getSocketStatus, setSocketStatus, useSocketStatus } from './useSocketStatus';

afterEach(() => setSocketStatus('connecting'));

describe('socket status store', () => {
  it('starts as connecting', () => {
    expect(getSocketStatus()).toBe('connecting');
  });
  it('notifies subscribers on change', () => {
    const { result } = renderHook(() => useSocketStatus());
    expect(result.current).toBe('connecting');
    act(() => setSocketStatus('connected'));
    expect(result.current).toBe('connected');
    act(() => setSocketStatus('reconnecting'));
    expect(result.current).toBe('reconnecting');
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run src/hooks/useSocketStatus.test.ts`
Expected: FAIL — cannot resolve `./useSocketStatus`.

- [ ] **Step 3: Implement** — `src/hooks/useSocketStatus.ts`

```ts
'use client';

import { useSyncExternalStore } from 'react';

export type SocketStatus = 'connecting' | 'connected' | 'reconnecting' | 'offline';

/**
 * Module-level store for the single Socket.io connection owned by
 * useSocketEvents. The top-bar Live pill reads it; no second socket.
 */
let status: SocketStatus = 'connecting';
const listeners = new Set<() => void>();

export function getSocketStatus(): SocketStatus {
  return status;
}

export function setSocketStatus(next: SocketStatus): void {
  if (next === status) return;
  status = next;
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function useSocketStatus(): SocketStatus {
  return useSyncExternalStore(subscribe, getSocketStatus, () => 'connecting');
}
```

In `src/hooks/useSocketEvents.ts` add the import:

```ts
import { setSocketStatus } from '@/hooks/useSocketStatus';
```

At the top of the `useEffect` body, right after `const s = getSocket();`, add:

```ts
    const onConnect = () => setSocketStatus('connected');
    const onDrop = () => setSocketStatus(navigator.onLine === false ? 'offline' : 'reconnecting');
    const onOffline = () => setSocketStatus('offline');
    s.on('connect', onConnect);
    s.on('disconnect', onDrop);
    s.on('connect_error', onDrop);
    window.addEventListener('offline', onOffline);
    if (s.connected) setSocketStatus('connected');
```

At the start of the returned cleanup function (line ~195, before `s.off('breakdown:new');`) add:

```ts
      s.off('connect', onConnect);
      s.off('disconnect', onDrop);
      s.off('connect_error', onDrop);
      window.removeEventListener('offline', onOffline);
```

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx vitest run src/hooks/useSocketStatus.test.ts src/hooks/useSocketEvents.test.ts`
Expected: PASS (existing socket tests unaffected — `fakeSocket.connected` is undefined).

- [ ] **Step 5: Commit**

```bash
git add src/hooks/useSocketStatus.ts src/hooks/useSocketStatus.test.ts src/hooks/useSocketEvents.ts
git commit -m "feat(topbar): expose socket connection status"
```

---

### Task 7: ThemeProvider and overlay names

**Files:**
- Create: `src/components/providers/useTheme.ts`, `src/components/providers/ThemeProvider.tsx`
- Modify: `src/components/providers/useOverlay.ts:7`
- Test: `src/components/providers/ThemeProvider.test.tsx`

- [ ] **Step 1: Write the failing test** — `src/components/providers/ThemeProvider.test.tsx`

```tsx
// @vitest-environment jsdom
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render, screen } from '@testing-library/react';
import { ThemeProvider } from './ThemeProvider';
import { useTheme } from './useTheme';

const toast = vi.fn();
vi.mock('@/components/ui/Toast', () => ({ toast: (...a: unknown[]) => toast(...a) }));

function Probe() {
  const { theme, choosePalette } = useTheme();
  return (
    <>
      <span data-testid="palette">{theme.palette}</span>
      <button type="button" onClick={() => void choosePalette('teal-slate')}>teal</button>
    </>
  );
}

const html = () => document.documentElement;

beforeEach(() => vi.stubGlobal('fetch', vi.fn(async () => new Response('{"success":true}', { status: 200 }))));
afterEach(() => { cleanup(); vi.unstubAllGlobals(); toast.mockReset(); delete html().dataset.palette; });

describe('ThemeProvider', () => {
  it('applies the initial palette to <html> and clears it on unmount', () => {
    const { unmount } = render(<ThemeProvider initial={{ palette: 'ruby-wine', mode: 'light' }}><Probe /></ThemeProvider>);
    expect(html().dataset.palette).toBe('ruby-wine');
    unmount();
    expect(html().dataset.palette).toBeUndefined();
  });
  it('sets no attribute for the default palette', () => {
    render(<ThemeProvider initial={{ palette: 'paper-gold', mode: 'light' }}><Probe /></ThemeProvider>);
    expect(html().dataset.palette).toBeUndefined();
  });
  it('applies instantly and saves', async () => {
    render(<ThemeProvider initial={{ palette: 'paper-gold', mode: 'light' }}><Probe /></ThemeProvider>);
    await act(async () => screen.getByText('teal').click());
    expect(html().dataset.palette).toBe('teal-slate');
    expect(fetch).toHaveBeenCalledWith('/api/user-preferences', expect.objectContaining({
      method: 'PUT',
      body: JSON.stringify({ key: 'ui:theme', value: { palette: 'teal-slate', mode: 'light' } }),
    }));
  });
  it('reverts and toasts when the save fails', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('{}', { status: 500 })));
    const err = vi.spyOn(console, 'error').mockImplementation(() => {});
    render(<ThemeProvider initial={{ palette: 'graphite', mode: 'light' }}><Probe /></ThemeProvider>);
    await act(async () => screen.getByText('teal').click());
    expect(screen.getByTestId('palette').textContent).toBe('graphite');
    expect(html().dataset.palette).toBe('graphite');
    expect(toast).toHaveBeenCalledWith("Couldn't save theme. Try again.", 'error');
    err.mockRestore();
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run src/components/providers/ThemeProvider.test.tsx`
Expected: FAIL — cannot resolve `./ThemeProvider`.

- [ ] **Step 3: Implement**

`src/components/providers/useTheme.ts`

```ts
/* Theme context + consumer hook — separate from ThemeProvider.tsx so the
 * provider file exports only a component (React Fast Refresh boundary). */

import { createContext, use } from 'react';
import { DEFAULT_THEME, type ThemePref } from '@/lib/theme/theme';
import type { PaletteId } from '@/lib/theme/palettes';

export interface ThemeContextValue {
  theme: ThemePref;
  choosePalette: (palette: PaletteId) => Promise<void>;
}

export const ThemeContext = createContext<ThemeContextValue>({
  theme: DEFAULT_THEME,
  choosePalette: async () => {},
});

export function useTheme(): ThemeContextValue {
  return use(ThemeContext);
}
```

`src/components/providers/ThemeProvider.tsx`

```tsx
'use client';

import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { toast } from '@/components/ui/Toast';
import { applyPalette, clearPalette } from '@/lib/theme/dom';
import { THEME_PREF_KEY, type ThemePref } from '@/lib/theme/theme';
import type { PaletteId } from '@/lib/theme/palettes';
import { ThemeContext } from './useTheme';

/**
 * Owns the signed-in user's theme. `initial` comes from /api/auth/me, which
 * the dashboard layout awaits before rendering — so the palette is on <html>
 * before the shell paints. Choosing a palette applies instantly, then saves;
 * a failed save reverts and toasts.
 */
export function ThemeProvider({ initial, children }: { initial: ThemePref; children: ReactNode }) {
  const [theme, setTheme] = useState<ThemePref>(initial);
  const themeRef = useRef(theme);

  useEffect(() => {
    themeRef.current = theme;
    applyPalette(theme.palette);
  }, [theme]);

  useEffect(() => clearPalette, []);

  const choosePalette = useCallback(async (palette: PaletteId) => {
    const previous = themeRef.current;
    if (previous.palette === palette) return;
    const next: ThemePref = { ...previous, palette };
    setTheme(next);
    try {
      const res = await fetch('/api/user-preferences', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ key: THEME_PREF_KEY, value: next }),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
    } catch (err) {
      console.error('[theme] save failed:', err);
      setTheme(previous);
      toast("Couldn't save theme. Try again.", 'error');
    }
  }, []);

  const value = useMemo(() => ({ theme, choosePalette }), [theme, choosePalette]);
  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}
```

`src/components/providers/useOverlay.ts` line 7: change

```ts
export type OverlayName = 'chat' | 'account' | 'backlog' | null;
```

to

```ts
export type OverlayName = 'chat' | 'account' | 'backlog' | 'theme' | 'search' | null;
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run src/components/providers/ThemeProvider.test.tsx && npx tsc --noEmit`
Expected: PASS (4 tests), no type errors.

- [ ] **Step 5: Commit**

```bash
git add src/components/providers
git commit -m "feat(theme): ThemeProvider with instant apply and revert-on-failure"
```

---

### Task 8: IconButton and LiveStatusPill

**Files:**
- Create: `src/components/layout/topbar/types.ts`, `src/components/layout/topbar/IconButton.tsx`, `src/components/layout/topbar/LiveStatusPill.tsx`
- Test: `src/components/layout/topbar/LiveStatusPill.test.tsx`

- [ ] **Step 1: Write the failing test** — `src/components/layout/topbar/LiveStatusPill.test.tsx`

```tsx
// @vitest-environment jsdom
import React from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { act, cleanup, render, screen } from '@testing-library/react';
import { LiveStatusPill } from './LiveStatusPill';
import { setSocketStatus } from '@/hooks/useSocketStatus';

afterEach(() => { cleanup(); setSocketStatus('connecting'); });

describe('LiveStatusPill', () => {
  it.each([
    ['connecting', 'Connecting…'],
    ['connected', 'Live'],
    ['reconnecting', 'Reconnecting…'],
    ['offline', 'Offline'],
  ] as const)('%s → %s', (status, label) => {
    render(<LiveStatusPill />);
    act(() => setSocketStatus(status));
    const pill = screen.getByRole('status');
    expect(pill.textContent).toContain(label);
    expect(pill.getAttribute('data-status')).toBe(status);
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run src/components/layout/topbar/LiveStatusPill.test.tsx`
Expected: FAIL — cannot resolve `./LiveStatusPill`.

- [ ] **Step 3: Implement**

`src/components/layout/topbar/types.ts`

```ts
import type { Role } from '@/types/auth';

export interface TopBarUser {
  full_name: string;
  email: string;
  role: string;
  roles?: Role[];
}
```

`src/components/layout/topbar/IconButton.tsx`

```tsx
'use client';

import type { ButtonHTMLAttributes, ReactNode, Ref } from 'react';

interface IconButtonProps extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'aria-label'> {
  label: string;
  active?: boolean;
  children: ReactNode;
  ref?: Ref<HTMLButtonElement>;
}

/** 36px square top-bar trigger. `label` is both the accessible name and tooltip. */
export function IconButton({ label, active = false, className = '', children, ref, ...rest }: IconButtonProps) {
  return (
    <button
      ref={ref}
      type="button"
      aria-label={label}
      title={label}
      data-active={active ? 'true' : undefined}
      className={`inline-flex size-9 shrink-0 items-center justify-center rounded-md border border-warm-border bg-surface-raised text-charcoal transition-colors hover:border-[var(--color-primary)] hover:bg-[var(--color-primary-50)] data-[active=true]:border-[var(--color-primary)] data-[active=true]:bg-[var(--color-primary-50)] data-[active=true]:text-[var(--color-primary-accessible)] ${className}`}
      {...rest}
    >
      {children}
    </button>
  );
}
```

`src/components/layout/topbar/LiveStatusPill.tsx`

```tsx
'use client';

import { useSocketStatus, type SocketStatus } from '@/hooks/useSocketStatus';

const LABEL: Record<SocketStatus, string> = {
  connecting: 'Connecting…',
  connected: 'Live',
  reconnecting: 'Reconnecting…',
  offline: 'Offline',
};

/** Real Socket.io state so ops staff can trust the screen is live. */
export function LiveStatusPill() {
  const status = useSocketStatus();
  return (
    <span
      role="status"
      aria-live="polite"
      data-status={status}
      className="group hidden shrink-0 items-center gap-1.5 rounded-full px-2.5 py-1 text-2xs font-semibold md:inline-flex bg-[var(--status-neutral-bg)] text-[var(--status-neutral-fg)] data-[status=connected]:bg-[var(--status-success-bg)] data-[status=connected]:text-[var(--status-success-fg)] data-[status=connecting]:bg-[var(--status-warning-bg)] data-[status=connecting]:text-[var(--status-warning-fg)] data-[status=reconnecting]:bg-[var(--status-warning-bg)] data-[status=reconnecting]:text-[var(--status-warning-fg)]"
    >
      <span aria-hidden="true" className="size-1.5 rounded-full bg-current group-data-[status=connected]:animate-pulse motion-reduce:animate-none" />
      {LABEL[status]}
    </span>
  );
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run src/components/layout/topbar/LiveStatusPill.test.tsx`
Expected: PASS (4 tests).

- [ ] **Step 5: Commit**

```bash
git add src/components/layout/topbar
git commit -m "feat(topbar): IconButton and live socket status pill"
```

---

### Task 9: Theme picker popover

**Files:**
- Create: `src/components/layout/topbar/PaletteGrid.tsx`, `src/components/layout/topbar/ThemePicker.tsx`
- Test: `src/components/layout/topbar/ThemePicker.test.tsx`

- [ ] **Step 1: Write the failing test** — `src/components/layout/topbar/ThemePicker.test.tsx`

```tsx
// @vitest-environment jsdom
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { OverlayProvider } from '@/components/providers/OverlayProvider';
import { ThemeContext } from '@/components/providers/useTheme';
import { ThemePicker } from './ThemePicker';

afterEach(cleanup);

function setup(palette: 'paper-gold' | 'teal-slate' = 'paper-gold') {
  const choosePalette = vi.fn(async () => {});
  render(
    <OverlayProvider>
      <ThemeContext.Provider value={{ theme: { palette, mode: 'light' }, choosePalette }}>
        <ThemePicker />
      </ThemeContext.Provider>
    </OverlayProvider>,
  );
  return { choosePalette };
}

describe('ThemePicker', () => {
  it('labels the trigger with the current palette and opens a dialog', () => {
    setup('teal-slate');
    fireEvent.click(screen.getByRole('button', { name: 'Theme: Teal slate' }));
    expect(screen.getByRole('dialog', { name: 'Theme' })).toBeTruthy();
    expect(screen.getAllByRole('radio', { name: /./ }).filter((r) => r.closest('[aria-label="Palette"]'))).toHaveLength(12);
  });
  it('marks the current palette checked and chooses on click', () => {
    const { choosePalette } = setup();
    fireEvent.click(screen.getByRole('button', { name: 'Theme: Paper gold' }));
    expect(screen.getByRole('radio', { name: 'Paper gold' }).getAttribute('aria-checked')).toBe('true');
    fireEvent.click(screen.getByRole('radio', { name: 'Ruby wine' }));
    expect(choosePalette).toHaveBeenCalledWith('ruby-wine');
  });
  it('moves focus with arrow keys across the 4-column grid', () => {
    setup();
    fireEvent.click(screen.getByRole('button', { name: 'Theme: Paper gold' }));
    const first = screen.getByRole('radio', { name: 'Paper gold' });
    first.focus();
    fireEvent.keyDown(first, { key: 'ArrowRight' });
    expect(document.activeElement).toBe(screen.getByRole('radio', { name: 'Graphite' }));
    fireEvent.keyDown(document.activeElement!, { key: 'ArrowDown' });
    expect(document.activeElement).toBe(screen.getByRole('radio', { name: 'Ruby wine' }));
  });
  it('disables dark and system modes for now', () => {
    setup();
    fireEvent.click(screen.getByRole('button', { name: 'Theme: Paper gold' }));
    expect(screen.getByRole('radio', { name: /Dark/ }).getAttribute('aria-disabled')).toBe('true');
    expect(screen.getByRole('radio', { name: /System/ }).getAttribute('aria-disabled')).toBe('true');
  });
  it('resets to paper gold and closes on Escape', () => {
    const { choosePalette } = setup('teal-slate');
    fireEvent.click(screen.getByRole('button', { name: 'Theme: Teal slate' }));
    fireEvent.click(screen.getByRole('button', { name: 'Reset to Paper gold' }));
    expect(choosePalette).toHaveBeenCalledWith('paper-gold');
    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' });
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run src/components/layout/topbar/ThemePicker.test.tsx`
Expected: FAIL — cannot resolve `./ThemePicker`.

- [ ] **Step 3: Implement**

`src/components/layout/topbar/PaletteGrid.tsx`

```tsx
'use client';

import { useRef, useState, type KeyboardEvent } from 'react';
import { PALETTES, type PaletteId } from '@/lib/theme/palettes';

const COLS = 4;
const MOVES: Record<string, number> = { ArrowRight: 1, ArrowLeft: -1, ArrowDown: COLS, ArrowUp: -COLS };

/** 4×3 radio grid with roving tabindex; Enter/Space select via native button click. */
export function PaletteGrid({ value, onChange }: { value: PaletteId; onChange: (id: PaletteId) => void }) {
  const refs = useRef<Array<HTMLButtonElement | null>>([]);
  const selected = Math.max(0, PALETTES.findIndex((p) => p.id === value));
  const [focusIndex, setFocusIndex] = useState(selected);

  function onKeyDown(event: KeyboardEvent<HTMLButtonElement>, index: number) {
    const delta = MOVES[event.key];
    if (delta === undefined) return;
    event.preventDefault();
    const next = (index + delta + PALETTES.length) % PALETTES.length;
    setFocusIndex(next);
    refs.current[next]?.focus();
  }

  return (
    <div role="radiogroup" aria-label="Palette" className="grid grid-cols-4 gap-2">
      {PALETTES.map((palette, index) => {
        const checked = palette.id === value;
        return (
          <button
            key={palette.id}
            ref={(el) => { refs.current[index] = el; }}
            type="button"
            role="radio"
            aria-checked={checked}
            aria-label={palette.name}
            tabIndex={index === focusIndex ? 0 : -1}
            onClick={() => onChange(palette.id)}
            onFocus={() => setFocusIndex(index)}
            onKeyDown={(event) => onKeyDown(event, index)}
            className="group flex flex-col items-center gap-1 rounded-sm p-1 hover:bg-muted-bg"
          >
            <span
              aria-hidden="true"
              data-swatch={palette.id}
              className="palette-swatch h-10 w-full rounded-sm border border-warm-border group-aria-checked:ring-2 group-aria-checked:ring-charcoal group-aria-checked:ring-offset-2"
            />
            <span aria-hidden="true" className="text-3xs leading-tight text-neutral-600 group-aria-checked:font-semibold group-aria-checked:text-charcoal">
              {palette.name}
            </span>
          </button>
        );
      })}
    </div>
  );
}
```

`src/components/layout/topbar/ThemePicker.tsx`

```tsx
'use client';

import { useRef } from 'react';
import { useOverlay } from '@/components/providers/useOverlay';
import { useTheme } from '@/components/providers/useTheme';
import { useFocusTrap } from '@/hooks/useFocusTrap';
import { DEFAULT_PALETTE, paletteName } from '@/lib/theme/palettes';
import { IconButton } from './IconButton';
import { PaletteGrid } from './PaletteGrid';

const MODES = [
  { id: 'light', label: 'Light', available: true },
  { id: 'dark', label: 'Dark', available: false },
  { id: 'system', label: 'System', available: false },
] as const;

export function ThemePicker() {
  const { theme, choosePalette } = useTheme();
  const { activeOverlay, setActiveOverlay } = useOverlay();
  const open = activeOverlay === 'theme';
  const panelRef = useRef<HTMLDivElement>(null);
  const close = () => setActiveOverlay(null);
  useFocusTrap(open, panelRef, { onEscape: close });

  return (
    <div className="relative">
      <IconButton
        label={`Theme: ${paletteName(theme.palette)}`}
        active={open}
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => setActiveOverlay(open ? null : 'theme')}
      >
        <svg className="size-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5} aria-hidden="true">
          <path strokeLinecap="round" strokeLinejoin="round" d="M4.098 19.902a3.75 3.75 0 005.304 0l6.401-6.402M6.75 21A3.75 3.75 0 013 17.25V4.125C3 3.504 3.504 3 4.125 3h5.25c.621 0 1.125.504 1.125 1.125v4.072M6.75 21a3.75 3.75 0 003.75-3.75V8.197M6.75 21h13.125c.621 0 1.125-.504 1.125-1.125v-5.25c0-.621-.504-1.125-1.125-1.125h-4.072M10.5 8.197l2.88-2.88c.438-.439 1.15-.439 1.59 0l3.712 3.713c.44.44.44 1.152 0 1.59l-2.879 2.88M6.75 17.25h.008v.008H6.75v-.008z" />
        </svg>
      </IconButton>

      {open && (
        <>
          <div className="fixed inset-0 z-40" onClick={close} aria-hidden="true" />
          <div
            ref={panelRef}
            role="dialog"
            aria-label="Theme"
            className="absolute right-0 top-full z-50 mt-2 w-80 overflow-hidden rounded-lg border border-warm-border bg-surface-raised text-charcoal shadow-[var(--shadow-overlay)]"
          >
            <div className="flex items-center justify-between border-b border-warm-border px-4 py-3">
              <p className="text-sm font-semibold">Theme</p>
              <p className="text-2xs text-neutral-500">Saved to your account</p>
            </div>

            <div className="px-4 pt-3">
              <p className="text-3xs font-semibold uppercase tracking-[var(--tracking-label)] text-neutral-500">Mode</p>
              <div role="radiogroup" aria-label="Mode" className="mt-1.5 flex overflow-hidden rounded-md border border-warm-border text-xs">
                {MODES.map((mode) => (
                  <button
                    key={mode.id}
                    type="button"
                    role="radio"
                    aria-checked={mode.id === theme.mode}
                    aria-disabled={!mode.available}
                    tabIndex={mode.available ? 0 : -1}
                    onClick={(event) => { if (!mode.available) event.preventDefault(); }}
                    className="flex-1 py-1.5 text-center aria-checked:bg-[var(--color-primary-50)] aria-checked:font-semibold aria-disabled:cursor-not-allowed aria-disabled:text-neutral-500"
                  >
                    {mode.label}
                    {!mode.available && <span className="ml-1 text-3xs">soon</span>}
                  </button>
                ))}
              </div>
            </div>

            <div className="px-4 pb-4 pt-3">
              <p className="mb-1.5 text-3xs font-semibold uppercase tracking-[var(--tracking-label)] text-neutral-500">Palette</p>
              <PaletteGrid value={theme.palette} onChange={(id) => void choosePalette(id)} />
            </div>

            <div className="border-t border-warm-border px-4 py-2.5">
              <button
                type="button"
                onClick={() => void choosePalette(DEFAULT_PALETTE)}
                className="text-xs font-medium text-neutral-600 hover:text-charcoal"
              >
                Reset to Paper gold
              </button>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run src/components/layout/topbar/ThemePicker.test.tsx`
Expected: PASS (5 tests). If the Escape test fails because `useFocusTrap` listens on `document`, change the test's `fireEvent.keyDown(screen.getByRole('dialog'), …)` to `fireEvent.keyDown(document, …)` — check `src/hooks/useFocusTrap.ts` for where the listener is attached and match it.

- [ ] **Step 5: Commit**

```bash
git add src/components/layout/topbar/PaletteGrid.tsx src/components/layout/topbar/ThemePicker.tsx src/components/layout/topbar/ThemePicker.test.tsx
git commit -m "feat(topbar): theme picker popover with palette grid"
```

---

### Task 10: ⌘K page search

**Files:**
- Create: `src/components/layout/topbar/page-search.ts`, `src/components/layout/topbar/PageSearch.tsx`
- Test: `src/components/layout/topbar/page-search.test.ts`, `src/components/layout/topbar/PageSearch.test.tsx`

- [ ] **Step 1: Write the failing tests**

`src/components/layout/topbar/page-search.test.ts`

```ts
import { describe, expect, it } from 'vitest';
import { filterPages, MAX_RESULTS } from './page-search';
import type { NavItem } from '../nav-config';

const items: NavItem[] = [
  { href: '/recoveries', label: 'Recovery & Breakdown', icon: '' },
  { href: '/breakdown-roster', label: 'Breakdown Roster', icon: '' },
  { href: '/fleet', label: 'Fleet', icon: '' },
];

describe('filterPages', () => {
  it('returns nothing for a blank query', () => {
    expect(filterPages(items, '   ')).toEqual([]);
  });
  it('matches case-insensitively and ranks prefix matches first', () => {
    expect(filterPages(items, ' BREA ').map((i) => i.href)).toEqual(['/breakdown-roster', '/recoveries']);
  });
  it('caps results', () => {
    const many = Array.from({ length: 20 }, (_, n) => ({ href: `/p${n}`, label: `Page ${n}`, icon: '' }));
    expect(filterPages(many, 'page')).toHaveLength(MAX_RESULTS);
  });
});
```

`src/components/layout/topbar/PageSearch.test.tsx`

```tsx
// @vitest-environment jsdom
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { OverlayProvider } from '@/components/providers/OverlayProvider';
import { PageSearch } from './PageSearch';

const push = vi.fn();
vi.mock('next/navigation', () => ({ useRouter: () => ({ push }) }));
vi.mock('../useVisibleNav', () => ({
  useVisibleNav: () => [
    { href: '/fleet', label: 'Fleet', icon: '' },
    { href: '/breakdown-roster', label: 'Breakdown Roster', icon: '' },
    { href: '/recoveries', label: 'Recovery & Breakdown', icon: '' },
  ],
}));

afterEach(() => { cleanup(); push.mockReset(); });

const renderSearch = () => render(<OverlayProvider><PageSearch userRoles={[]} /></OverlayProvider>);

describe('PageSearch', () => {
  it('focuses on Cmd/Ctrl+K', () => {
    renderSearch();
    fireEvent.keyDown(window, { key: 'k', metaKey: true });
    expect(document.activeElement).toBe(screen.getByRole('combobox', { name: 'Search pages' }));
  });
  it('shows only visible pages and navigates on Enter', () => {
    renderSearch();
    const box = screen.getByRole('combobox', { name: 'Search pages' });
    fireEvent.focus(box);
    fireEvent.change(box, { target: { value: 'brea' } });
    expect(screen.getAllByRole('option').map((o) => o.textContent)).toEqual(['Breakdown Roster', 'Recovery & Breakdown']);
    fireEvent.keyDown(box, { key: 'ArrowDown' });
    fireEvent.keyDown(box, { key: 'Enter' });
    expect(push).toHaveBeenCalledWith('/recoveries');
  });
  it('shows an empty state and clears on Escape', () => {
    renderSearch();
    const box = screen.getByRole('combobox', { name: 'Search pages' }) as HTMLInputElement;
    fireEvent.focus(box);
    fireEvent.change(box, { target: { value: 'zzz' } });
    expect(screen.getByText('No matching pages')).toBeTruthy();
    fireEvent.keyDown(box, { key: 'Escape' });
    expect(box.value).toBe('');
    expect(screen.queryByRole('listbox')).toBeNull();
  });
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run src/components/layout/topbar/page-search.test.ts src/components/layout/topbar/PageSearch.test.tsx`
Expected: FAIL — cannot resolve `./page-search` / `./PageSearch`.

- [ ] **Step 3: Implement**

`src/components/layout/topbar/page-search.ts`

```ts
import type { NavItem } from '../nav-config';

export const MAX_RESULTS = 8;

/** Case-insensitive label match; prefix matches rank first, nav order otherwise. */
export function filterPages(items: NavItem[], query: string): NavItem[] {
  const q = query.trim().toLowerCase();
  if (!q) return [];
  const matches = items.filter((item) => item.label.toLowerCase().includes(q));
  const prefix = matches.filter((item) => item.label.toLowerCase().startsWith(q));
  const rest = matches.filter((item) => !item.label.toLowerCase().startsWith(q));
  return [...prefix, ...rest].slice(0, MAX_RESULTS);
}
```

`src/components/layout/topbar/PageSearch.tsx`

```tsx
'use client';

import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { useRouter } from 'next/navigation';
import { useOverlay } from '@/components/providers/useOverlay';
import type { Role } from '@/types/auth';
import { useVisibleNav } from '../useVisibleNav';
import { filterPages } from './page-search';

/**
 * ⌘K / Ctrl+K page jump over the pages this user can see. Sub-project 4
 * extends the same box to records (vehicles, jobs, customers).
 */
export function PageSearch({ userRoles }: { userRoles: Role[] }) {
  const items = useVisibleNav(userRoles);
  const router = useRouter();
  const { activeOverlay, setActiveOverlay } = useOverlay();
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const listId = useId();
  const results = useMemo(() => filterPages(items, query), [items, query]);
  const open = activeOverlay === 'search' && query.trim().length > 0;

  useEffect(() => {
    const onKey = (event: globalThis.KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        inputRef.current?.focus();
        setActiveOverlay('search');
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [setActiveOverlay]);

  function reset() {
    setQuery('');
    setActiveIndex(0);
    setActiveOverlay(null);
  }

  function go(href: string) {
    reset();
    inputRef.current?.blur();
    router.push(href);
  }

  function onKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === 'ArrowDown' && results.length) {
      event.preventDefault();
      setActiveIndex((i) => (i + 1) % results.length);
    } else if (event.key === 'ArrowUp' && results.length) {
      event.preventDefault();
      setActiveIndex((i) => (i - 1 + results.length) % results.length);
    } else if (event.key === 'Enter' && results[activeIndex]) {
      event.preventDefault();
      go(results[activeIndex].href);
    } else if (event.key === 'Escape') {
      reset();
    }
  }

  return (
    <div className="relative min-w-0 flex-1 sm:max-w-md">
      <label className="flex h-10 items-center gap-2 rounded-md border border-[var(--color-primary-100)] bg-surface-raised px-3 text-sm focus-within:border-[var(--color-primary)]">
        <svg className="size-4 shrink-0 text-neutral-500" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5} aria-hidden="true">
          <path strokeLinecap="round" strokeLinejoin="round" d="M21 21l-5.197-5.197m0 0A7.5 7.5 0 105.196 5.196a7.5 7.5 0 0010.607 10.607z" />
        </svg>
        <input
          ref={inputRef}
          role="combobox"
          aria-label="Search pages"
          aria-expanded={open}
          aria-controls={listId}
          aria-activedescendant={open && results[activeIndex] ? `${listId}-${activeIndex}` : undefined}
          aria-autocomplete="list"
          value={query}
          placeholder="Search pages…"
          onFocus={() => setActiveOverlay('search')}
          onChange={(event) => { setQuery(event.target.value); setActiveIndex(0); }}
          onKeyDown={onKeyDown}
          className="min-w-0 flex-1 bg-transparent text-charcoal placeholder:text-neutral-500 focus:outline-none"
        />
        <kbd className="hidden rounded-sm border border-warm-border px-1.5 text-3xs text-neutral-500 sm:inline">⌘K</kbd>
      </label>

      {open && (
        <ul
          id={listId}
          role="listbox"
          aria-label="Pages"
          className="absolute inset-x-0 top-full z-50 mt-1 overflow-hidden rounded-md border border-warm-border bg-surface-raised py-1 shadow-[var(--shadow-raised)]"
        >
          {results.length === 0 ? (
            <li className="px-3 py-2 text-sm text-neutral-500">No matching pages</li>
          ) : (
            results.map((item, index) => (
              <li
                key={item.href}
                id={`${listId}-${index}`}
                role="option"
                aria-selected={index === activeIndex}
                onMouseDown={(event) => { event.preventDefault(); go(item.href); }}
                onMouseEnter={() => setActiveIndex(index)}
                className="cursor-pointer px-3 py-2 text-sm text-charcoal aria-selected:bg-[var(--color-primary-50)] aria-selected:text-[var(--color-primary-accessible)]"
              >
                {item.label}
              </li>
            ))
          )}
        </ul>
      )}
    </div>
  );
}
```

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx vitest run src/components/layout/topbar/page-search.test.ts src/components/layout/topbar/PageSearch.test.tsx`
Expected: PASS (6 tests).

- [ ] **Step 5: Commit**

```bash
git add src/components/layout/topbar/page-search.ts src/components/layout/topbar/page-search.test.ts src/components/layout/topbar/PageSearch.tsx src/components/layout/topbar/PageSearch.test.tsx
git commit -m "feat(topbar): Cmd/Ctrl+K page search over visible pages"
```

---

### Task 11: AccountMenu, TopBar, wire into the dashboard

**Files:**
- Create: `src/components/layout/topbar/AccountMenu.tsx`, `src/components/layout/topbar/TopBar.tsx`
- Delete: `src/components/layout/Header.tsx`
- Modify: `src/app/(dashboard)/layout.tsx`, `src/components/chat/ChatBubble.tsx:129`
- Test: `src/components/layout/topbar/TopBar.test.tsx`

- [ ] **Step 1: Write the failing test** — `src/components/layout/topbar/TopBar.test.tsx`

```tsx
// @vitest-environment jsdom
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { OverlayProvider } from '@/components/providers/OverlayProvider';
import { useOverlay } from '@/components/providers/useOverlay';
import TopBar from './TopBar';

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn() }), usePathname: () => '/fleet' }));
vi.mock('../useVisibleNav', () => ({ useVisibleNav: () => [] }));
vi.mock('../MobileNav', () => ({ default: () => null }));

afterEach(cleanup);

function OverlayProbe() {
  return <span data-testid="overlay">{useOverlay().activeOverlay ?? 'none'}</span>;
}

const user = { full_name: 'Mohd Eliyazar', email: 'e@x.sg', role: 'cce', roles: ['cce' as const] };

describe('TopBar', () => {
  it('renders breadcrumb, search, live pill, assistant, theme and account', () => {
    render(<OverlayProvider><TopBar user={user} /><OverlayProbe /></OverlayProvider>);
    expect(screen.getByText('Fleet')).toBeTruthy();
    expect(screen.getByRole('combobox', { name: 'Search pages' })).toBeTruthy();
    expect(screen.getByRole('status')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Ask FleetOps Assistant' })).toBeTruthy();
    expect(screen.getByRole('button', { name: /^Theme:/ })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Account menu' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: /notification/i })).toBeNull();
  });
  it('assistant button toggles the chat overlay', () => {
    render(<OverlayProvider><TopBar user={user} /><OverlayProbe /></OverlayProvider>);
    fireEvent.click(screen.getByRole('button', { name: 'Ask FleetOps Assistant' }));
    expect(screen.getByTestId('overlay').textContent).toBe('chat');
  });
  it('account menu shows name, role and email', () => {
    render(<OverlayProvider><TopBar user={user} /></OverlayProvider>);
    fireEvent.click(screen.getByRole('button', { name: 'Account menu' }));
    const menu = screen.getByRole('menu', { name: 'Account' });
    expect(menu.textContent).toContain('Mohd Eliyazar');
    expect(menu.textContent).toContain('Cce');
    expect(menu.textContent).toContain('e@x.sg');
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run src/components/layout/topbar/TopBar.test.tsx`
Expected: FAIL — cannot resolve `./TopBar`.

- [ ] **Step 3: Implement**

`src/components/layout/topbar/AccountMenu.tsx`

```tsx
'use client';

import { useRouter } from 'next/navigation';
import { useOverlay } from '@/components/providers/useOverlay';
import type { TopBarUser } from './types';

export function AccountMenu({ user }: { user: TopBarUser }) {
  const router = useRouter();
  const { activeOverlay, setActiveOverlay } = useOverlay();
  const open = activeOverlay === 'account';
  const close = () => setActiveOverlay(null);

  const initials = user.full_name.split(' ').map((n) => n[0]).join('').slice(0, 2).toUpperCase();
  const roleLabel = user.role.replace(/_/g, ' ').replace(/\b\w/g, (l) => l.toUpperCase());

  async function handleLogout() {
    try {
      await fetch('/api/auth/logout', { method: 'POST' });
    } catch (err) {
      console.error('[account] logout request failed:', err);
    }
    router.push('/login');
  }

  return (
    <div className="relative">
      <button
        type="button"
        onClick={() => setActiveOverlay(open ? null : 'account')}
        aria-label="Account menu"
        aria-haspopup="menu"
        aria-expanded={open}
        className="flex size-10 items-center justify-center rounded-full bg-charcoal text-xs font-bold text-white ring-2 ring-[var(--color-primary)] ring-offset-2 ring-offset-[var(--color-surface-raised)]"
      >
        {initials}
      </button>

      {open && (
        <>
          <div className="fixed inset-0 z-40" onClick={close} aria-hidden="true" />
          <div
            role="menu"
            tabIndex={-1}
            aria-label="Account"
            onKeyDown={(event) => { if (event.key === 'Escape') close(); }}
            className="account-menu absolute right-0 top-full z-50 mt-2 w-60 rounded-lg border border-warm-border py-1"
          >
            <div className="border-b border-warm-border px-4 py-3">
              <p className="truncate text-sm font-semibold text-charcoal">{user.full_name}</p>
              <p className="text-xs text-neutral-600">{roleLabel}</p>
              <p className="truncate text-xs text-neutral-600">{user.email}</p>
            </div>
            <a
              href="/user-guide.html"
              target="_blank"
              rel="noopener noreferrer"
              role="menuitem"
              onClick={close}
              className="flex min-h-[40px] w-full items-center gap-2 px-4 py-2 text-sm text-charcoal hover:bg-muted-bg"
            >
              User Guide
            </a>
            <button
              type="button"
              role="menuitem"
              onClick={handleLogout}
              className="flex min-h-[40px] w-full items-center gap-2 px-4 py-2 text-sm text-[var(--status-danger-fg)] hover:bg-[var(--status-danger-bg)]"
            >
              Sign Out
            </button>
          </div>
        </>
      )}
    </div>
  );
}
```

`src/components/layout/topbar/TopBar.tsx`

```tsx
'use client';

import { usePathname } from 'next/navigation';
import { useMemo, useState } from 'react';
import { useOverlay } from '@/components/providers/useOverlay';
import type { Role } from '@/types/auth';
import MobileNav from '../MobileNav';
import { NAV_ITEMS } from '../nav-config';
import { AccountMenu } from './AccountMenu';
import { IconButton } from './IconButton';
import { LiveStatusPill } from './LiveStatusPill';
import { PageSearch } from './PageSearch';
import { ThemePicker } from './ThemePicker';
import type { TopBarUser } from './types';

const SORTED_NAV = NAV_ITEMS.toSorted((a, b) => b.href.length - a.href.length);

interface TopBarProps {
  user: TopBarUser;
  sidebarCollapsed?: boolean;
  onToggleSidebar?: () => void;
}

export default function TopBar({ user, sidebarCollapsed, onToggleSidebar }: TopBarProps) {
  const pathname = usePathname();
  const { activeOverlay, setActiveOverlay } = useOverlay();
  const [navOpen, setNavOpen] = useState(false);
  const roles = user.roles ?? [user.role as Role];
  const chatOpen = activeOverlay === 'chat';
  const title = useMemo(
    () => SORTED_NAV.find((item) => pathname.startsWith(item.href))?.label ?? 'FleetOps',
    [pathname],
  );

  return (
    <>
      <header className="dashboard-header relative flex h-16 shrink-0 items-center gap-3 border-b px-4 shadow-[inset_0_2px_0_var(--color-primary)] sm:px-6 csp-static-799a0552b1b9">
        <button
          type="button"
          onClick={() => setNavOpen(true)}
          className="shell-control inline-flex min-h-[44px] min-w-[44px] items-center justify-center lg:hidden"
          aria-label="Open navigation"
        >
          <svg className="size-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5} aria-hidden="true">
            <path strokeLinecap="round" strokeLinejoin="round" d="M4 6h16M4 12h16M4 18h16" />
          </svg>
        </button>
        {onToggleSidebar && (
          <button
            type="button"
            onClick={onToggleSidebar}
            className="shell-control hidden size-9 items-center justify-center lg:inline-flex"
            aria-label={sidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            title={sidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          >
            <svg className={`size-4 transition-transform ${sidebarCollapsed ? 'rotate-180' : ''}`} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5} aria-hidden="true">
              <path strokeLinecap="round" strokeLinejoin="round" d="M15.75 19.5L8.25 12l7.5-7.5" />
            </svg>
          </button>
        )}
        <p className="hidden min-w-0 shrink-0 items-center gap-2 text-sm text-neutral-500 md:flex">
          <span>FleetOps</span>
          <span aria-hidden="true">/</span>
          <span className="truncate font-medium text-charcoal">{title}</span>
        </p>

        <PageSearch userRoles={roles} />

        <div className="ml-auto flex shrink-0 items-center gap-2">
          <LiveStatusPill />
          <IconButton
            label="Ask FleetOps Assistant"
            active={chatOpen}
            aria-expanded={chatOpen}
            className="hidden lg:inline-flex"
            onClick={() => setActiveOverlay(chatOpen ? null : 'chat')}
          >
            <svg className="size-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5} aria-hidden="true">
              <path strokeLinecap="round" strokeLinejoin="round" d="M9.813 15.904L9 18.75l-.813-2.846a4.5 4.5 0 00-3.09-3.09L2.25 12l2.846-.813a4.5 4.5 0 003.09-3.09L9 5.25l.813 2.846a4.5 4.5 0 003.09 3.09L15.75 12l-2.846.813a4.5 4.5 0 00-3.09 3.09zM18.259 8.715L18 9.75l-.259-1.035a3.375 3.375 0 00-2.455-2.456L14.25 6l1.036-.259a3.375 3.375 0 002.455-2.456L18 2.25l.259 1.035a3.375 3.375 0 002.456 2.456L21.75 6l-1.035.259a3.375 3.375 0 00-2.456 2.456z" />
            </svg>
          </IconButton>
          <ThemePicker />
          <AccountMenu user={user} />
        </div>
      </header>

      <MobileNav userRoles={roles} isOpen={navOpen} onClose={() => setNavOpen(false)} />
    </>
  );
}
```

`src/app/(dashboard)/layout.tsx`:
- Replace `import Header from '@/components/layout/Header';` with
  ```ts
  import TopBar from '@/components/layout/topbar/TopBar';
  import { ThemeProvider } from '@/components/providers/ThemeProvider';
  import { DEFAULT_THEME, type ThemePref } from '@/lib/theme/theme';
  ```
- Add `theme?: ThemePref;` as the last field of `interface UserData`.
- Wrap the shell: change `<OverlayProvider>` … `</OverlayProvider>` to
  ```tsx
      <ThemeProvider initial={user.theme ?? DEFAULT_THEME}>
        <OverlayProvider>
          …unchanged children…
        </OverlayProvider>
      </ThemeProvider>
  ```
- Replace `<Header user={user} sidebarCollapsed={sidebarCollapsed} onToggleSidebar={() => setSidebarCollapsed((c) => !c)} />` with
  ```tsx
  <TopBar user={user} sidebarCollapsed={sidebarCollapsed} onToggleSidebar={() => setSidebarCollapsed((c) => !c)} />
  ```

`src/components/chat/ChatBubble.tsx` line 129: add `lg:hidden` to the floating trigger's className (the top-bar button replaces it on desktop):

```tsx
        className="fixed z-[1100] flex size-12 items-center justify-center rounded-full bg-charcoal text-white shadow-lg transition-transform hover:scale-105 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-charcoal/40 focus-visible:ring-offset-2 lg:hidden csp-static-af8156a863c4"
```

Delete the old header and find stale imports:

```bash
git rm src/components/layout/Header.tsx
grep -rn "layout/Header'" src || echo "no stale imports"
```

Expected: `no stale imports`. If `src/components/layout/control-room.test.ts` reads `Header.tsx`, point its path at `src/components/layout/topbar/TopBar.tsx` and keep its assertions.

- [ ] **Step 4: Run tests, typecheck, lint**

Run: `npx vitest run src/components/layout && npx tsc --noEmit && npm run lint`
Expected: PASS, no type errors, no lint errors.

- [ ] **Step 5: Commit**

```bash
git add -A src/components/layout src/app/'(dashboard)'/layout.tsx src/components/chat/ChatBubble.tsx
git commit -m "feat(topbar): replace Header with TopBar and apply user theme"
```

---

### Task 12: E2E, docs, full gates

**Files:**
- Create: `tests/e2e/topbar.spec.ts`
- Modify: `DESIGN_SYSTEM.md`

- [ ] **Step 1: Write the E2E spec** — `tests/e2e/topbar.spec.ts`

```ts
import { authedTest, expect, skipWithoutCredentials } from './fixtures';

authedTest.describe('top bar', () => {
  authedTest.beforeEach(({}, testInfo) => skipWithoutCredentials(testInfo));

  authedTest('palette persists across reload, then resets', async ({ page }) => {
    await page.goto('/command-center');
    await page.getByRole('button', { name: /^Theme:/ }).click();
    await page.getByRole('radio', { name: 'Teal slate' }).click();
    await expect(page.locator('html')).toHaveAttribute('data-palette', 'teal-slate');
    await page.waitForResponse((r) => r.url().includes('/api/user-preferences') && r.request().method() === 'PUT');
    await page.reload();
    await expect(page.locator('html')).toHaveAttribute('data-palette', 'teal-slate');
    await page.getByRole('button', { name: 'Theme: Teal slate' }).click();
    await page.getByRole('button', { name: 'Reset to Paper gold' }).click();
    await expect(page.locator('html')).not.toHaveAttribute('data-palette', /.+/);
  });

  authedTest('Cmd/Ctrl+K jumps to a page', async ({ page }) => {
    await page.goto('/command-center');
    await page.keyboard.press('ControlOrMeta+k');
    await page.keyboard.type('fleet');
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(/\/fleet/);
  });

  for (const width of [320, 768, 1024, 1440]) {
    authedTest(`screenshot at ${width}px`, async ({ page }, testInfo) => {
      await page.setViewportSize({ width, height: 800 });
      await page.goto('/command-center');
      await expect(page.getByRole('banner')).toBeVisible();
      await page.getByRole('banner').screenshot({ path: testInfo.outputPath(`topbar-${width}.png`) });
    });
  }
});
```

- [ ] **Step 2: Run E2E against the dev server**

Run: `E2E_EMAIL=<super_admin email> E2E_PASSWORD=<password> npx playwright test tests/e2e/topbar.spec.ts`
Expected: 6 passed (or 6 skipped if credentials are not supplied — then ask the user for a test account rather than using a personal one). Review the four `topbar-*.png` files under `test-results/` for overflow at 320px.

- [ ] **Step 3: Document** — add to `DESIGN_SYSTEM.md` after §2 Color Tokens:

```markdown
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

Adding a palette: add the id to `palettes.ts`, a block + `.palette-swatch`
rule to `palettes.css`, then run `npx vitest run tests/design/color-contrast.test.ts`
— it enforces parity and 7:1 / 4.5:1 contrast for every palette.
```

- [ ] **Step 4: Full gates (dev server stopped for build)**

```bash
npm run lint
npx tsc --noEmit
npm test
pm2 stop fleetops-web-4010
npm run build
pm2 restart fleetops-web-4010
```

Expected: all four succeed. Then open http://localhost:4010, pick a palette, and check the Command Center, a modal (Job expand), the sidebar and a table in that palette.

- [ ] **Step 5: Commit**

```bash
git add tests/e2e/topbar.spec.ts DESIGN_SYSTEM.md
git commit -m "test(topbar): e2e for theme persistence and page search; document palettes"
```

---

## Out of scope (next sub-projects)

- Dark mode: token sweep of `bg-white` / pastel status classes, then enable Dark/System in `ThemePicker` `MODES` and widen `themeSchema.mode`.
- Notifications bell (sub-project 2), AI panel redesign (sub-project 3), record search in `PageSearch` (sub-project 4).
