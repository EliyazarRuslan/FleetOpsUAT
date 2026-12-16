# Stage 1 — Token Tier Under Today's Look — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Put a `--ds-*` token tier under every colour, shadow and radius token the dashboard uses, with no visible change on any screen, palette, mode or width.

**Architecture:** A zero-dependency OKLCH engine and a generator write `src/app/theme/themes.generated.css`. In this stage the file holds one block, `:root`, whose values are today's exact hex values. The declarations in `globals.css` then read `var(--ds-*)` instead of literals. `palettes.css` and `dark.css` keep overriding the old names directly, so the 12 palettes and dark mode behave exactly as before.

**Tech Stack:** TypeScript, tsx, vitest, Tailwind 4 `@theme`.

**Spec:** `docs/superpowers/specs/2026-12-15-crm-polish-and-looks-design.md`, sections "Design 1. Token tier", "8. Gates added", "Stages" row 1.

## Global Constraints

`2026-12-16-crm-polish-0-overview.md`, section "Global Constraints", binds every task. For this stage in particular:

- **No visible change.** Acceptance is a zero-pixel diff. A change that "looks the same" is not accepted.
- `dark.css` and `palettes.css` are not edited in this stage. Dark mode moves onto `--ds-*` in stage 3, together with the removal of the palettes: converting it earlier would let a palette's light canvas win over the dark canvas.
- Light mode only gets `--ds-*` values in this stage.

## Review Focus

The stage adds no behaviour a user can reach, so the overview's five items belong to later stages. Two stage-local risks, both pinned by tests below:

1. A Tailwind opacity utility (`bg-surface-raised/85`, `border-warm-border/60`) stops compiling or changes colour once its token is a `var()` chain. → Task 1.4.
2. A token that used to be a literal now resolves to a different literal through a mistyped alias. → Task 1.3, `tokens-925428aa` equality test.

## File structure

| File | Responsibility |
|---|---|
| `src/lib/theme/color.ts` (new) | Colour maths: OKLCH ↔ sRGB, gamut mapping, WCAG contrast, mix, hex, the `reach()` solver |
| `src/lib/theme/tokens.ts` (new) | The list of `--ds-*` token names emitted in this stage, as a const tuple |
| `src/lib/theme/pinned.ts` (new) | The default look's values: `CHARCOAL_LIGHT` |
| `src/lib/theme/build.ts` (new) | `buildThemeCss()`: turns token maps into the CSS text |
| `scripts/generate-theme-css.ts` (new) | Writes the generated file; `npm run theme:generate` |
| `src/app/theme/themes.generated.css` (new, generated, committed) | `:root { --ds-…: … }` |
| `src/app/globals.css` (modify) | Imports the generated file; token declarations read `var(--ds-*)` |
| `tests/design/fixtures/tokens-925428aa.json` (new) | Every token's value at `925428aa`, the reference for "nothing changed" |
| `tests/design/token-tier.test.ts` (new) | Equality with the fixture, freshness, no undefined `--ds-*`, opacity utilities compile |
| `tests/design/color-contrast.test.ts` (modify) | Its `token()` helper follows aliases into the generated file |

---

### Task 1.1: Colour engine

**Files:**
- Create: `src/lib/theme/color.ts`
- Test: `src/lib/theme/color.test.ts`

**Interfaces:**
- Consumes: nothing.
- Produces:
  - `type Rgb = readonly [number, number, number]` (0–255 integers)
  - `oklch(l: number, c: number, h: number): Rgb` — out-of-gamut input lowers chroma in steps of 0.002 until in gamut, keeping `l` and `h`
  - `toOklch(rgb: Rgb): { l: number; c: number; h: number }`
  - `contrast(a: Rgb, b: Rgb): number` — WCAG 2.x ratio
  - `mix(top: Rgb, bottom: Rgb, alpha: number): Rgb`
  - `hex(rgb: Rgb): string` — `#RRGGBB`, upper case
  - `parseHex(value: string): Rgb` — throws `Error('Not a hex colour: <value>')` on anything but `#RRGGBB`
  - `reach(color: Rgb, backgrounds: readonly Rgb[], ratio: number, direction: 1 | -1): Rgb`

Source to port: CRM `src/theme/themeColor.ts` (82 lines, whole file) and `reach` from CRM `src/theme/themeRecipes.ts:240-249`. `hex` and `parseHex` are new; CRM's `rgbString` and `parseRgb` are not ported.

- [ ] **Step 1: Write the failing tests**

```ts
import { describe, expect, it } from 'vitest';
import { contrast, hex, mix, oklch, parseHex, reach, toOklch } from './color';

const WHITE = parseHex('#FFFFFF');
const BLACK = parseHex('#000000');

describe('colour engine', () => {
  it('measures WCAG contrast', () => {
    expect(contrast(WHITE, BLACK)).toBeCloseTo(21, 5);
    expect(contrast(parseHex('#94A3B8'), WHITE)).toBeCloseTo(2.56, 2);
    expect(contrast(parseHex('#F5A623'), WHITE)).toBeCloseTo(2.03, 2);
    expect(contrast(parseHex('#404E63'), WHITE)).toBeGreaterThanOrEqual(7);
  });
  it('round-trips sRGB through OKLCH', () => {
    for (const value of ['#F5A623', '#1C1C1E', '#0C747C', '#DB2777']) {
      const { l, c, h } = toOklch(parseHex(value));
      expect(hex(oklch(l, c, h))).toBe(value);
    }
  });
  it('maps an out-of-gamut colour by lowering chroma only', () => {
    const mapped = toOklch(oklch(0.7, 0.4, 150));
    expect(mapped.l).toBeCloseTo(0.7, 2);
    expect(mapped.c).toBeLessThan(0.4);
  });
  it('mixes and formats', () => {
    expect(hex(mix(WHITE, BLACK, 0.5))).toBe('#808080');
    expect(() => parseHex('rgb(0,0,0)')).toThrow('Not a hex colour: rgb(0,0,0)');
  });
  it('reach() meets the ratio on every background', () => {
    const backgrounds = ['#FFFFFF', '#F5F0EB', '#FCFAF7'].map(parseHex);
    const solved = reach(parseHex('#94A3B8'), backgrounds, 4.6, -1);
    for (const bg of backgrounds) expect(contrast(solved, bg)).toBeGreaterThanOrEqual(4.6);
  });
  it('reach() returns the input when it already passes', () => {
    expect(hex(reach(parseHex('#1C1C1E'), [WHITE], 7, -1))).toBe('#1C1C1E');
  });
  it('reach() stops inside the lightness clamp', () => {
    const solved = toOklch(reach(parseHex('#777777'), [parseHex('#777777')], 21, 1));
    expect(solved.l).toBeLessThanOrEqual(0.99);
  });
});
```

- [ ] **Step 2: Run them and see them fail**

Run: `npx vitest run src/lib/theme/color.test.ts`
Expected: FAIL, cannot resolve `./color`.

- [ ] **Step 3: Implement `src/lib/theme/color.ts`** with the signatures above.

`reach`: convert `color` to OKLCH, step `l` by `direction * 0.01`, clamp to `[0.05, 0.99]`, at most 80 steps, stop at the first step where `contrast(current, bg) >= ratio` for every background.

- [ ] **Step 4: Run the tests**

Run: `npx vitest run src/lib/theme/color.test.ts`
Expected: PASS, 7 tests.

- [ ] **Step 5: Commit**

```bash
git add src/lib/theme/color.ts src/lib/theme/color.test.ts
git commit -m "feat(theme): add OKLCH colour engine with contrast solver"
```

---

### Task 1.2: Pinned default look, generator, generated CSS (not yet used)

**Files:**
- Create: `src/lib/theme/tokens.ts`, `src/lib/theme/pinned.ts`, `src/lib/theme/build.ts`, `scripts/generate-theme-css.ts`, `src/app/theme/themes.generated.css`, `tests/design/fixtures/tokens-925428aa.json`
- Modify: `package.json` (script `"theme:generate": "tsx scripts/generate-theme-css.ts"`)
- Test: `tests/design/token-tier.test.ts`

**Interfaces:**
- Consumes: `hex`, `parseHex` from Task 1.1.
- Produces:
  - `DS_TOKENS: readonly string[]` and `type DsToken = (typeof DS_TOKENS)[number]` in `tokens.ts`
  - `CHARCOAL_LIGHT: Readonly<Record<DsToken, string>>` in `pinned.ts`
  - `buildThemeCss(): string` in `build.ts` — deterministic, ends with a newline, first line `/* Generated by scripts/generate-theme-css.ts. Do not edit. */`
  - `tests/design/fixtures/tokens-925428aa.json`: `{ "<token name>": "<declared value>" }` for every custom property declared in the `@theme` block and the first `:root` block of `src/app/globals.css` at commit `925428aa`

**Which tokens get a `--ds-*` twin.** Every custom property in `globals.css` `@theme` and `:root` whose value is a colour or a `box-shadow`, plus `--radius-control` and `--radius-container`. The name comes from the mapping table in Theme §8.1. Where several FleetOps tokens hold one value for one meaning, they share one `--ds-*` token (cream, surface, neutral-100 and gb-surface are all `--ds-bg-page`). Decisions that table leaves open:

| FleetOps tokens | `--ds-*` token |
|---|---|
| `--color-muted-bg`, `--color-neutral-50` | `--ds-surface-subtle` |
| `--color-inverse-hover` | `--ds-surface-inverse-hover` |
| `--color-primary-accessible` / `-accessible-hover` | `--ds-accent-text` / `--ds-accent-strong` |
| `--color-primary-light`, `--color-primary-lighter` | `--ds-accent-grad-1`, `--ds-accent-grad-2` |
| `--color-primary-on-dark`, `--color-sidebar-active` | `--ds-chrome-mark` |
| `--color-sidebar`, `--color-sidebar-bg` | `--ds-chrome-bg` |
| `--color-sidebar-hover` | `--ds-chrome-hover` |
| `--color-sidebar-fg` / `-muted` / `-border` | `--ds-chrome-text` / `--ds-chrome-text-secondary` / `--ds-chrome-border` |
| `--color-pastel-action-bg` / `-hover-bg` / `-border` | `--ds-accent-pastel` / `-pastel-hover` / `-pastel-line` |
| `--color-command-*` | `--ds-command-bg`, `-text`, `-hover`, `-active`, `-active-text` |
| `--status-caution-*`, `--status-violet-*`, `--status-indigo-*`, `--status-teal-*` | `--ds-status-<tone>-bg`, `-text`, `-border` (same suffixes as the other tones) |
| `--status-*-fg` | `--ds-status-*-text` |
| `--gbcr-table-header-*`, `--gbcr-subgrid-thead-*` | `--ds-table-head-bg`, `-text`, `-border`; `--ds-subgrid-head-bg`, `-text`, `-border`, `-hover` |
| `--color-band-bg` / `-fg` / `-fg-muted` | `--ds-band-bg`, `-text`, `-text-muted` |
| `--color-success`, `--color-warning`, `--color-danger` | `--ds-tone-success`, `--ds-tone-warning`, `--ds-tone-danger` |
| `--chart-cat-1..6` | `--ds-chart-1..6` |
| `--shadow-card` / `-raised` / `-overlay` | `--ds-shadow-card` / `-raised` / `-overlay` |
| `--radius-control` / `--radius-container` | `--ds-radius-control` / `--ds-radius-card` |

**Stay literal, no twin:** `--color-white`, `--color-charcoal`, `--color-charcoal-light`, `--color-charcoal-dark`, `--color-gb-dark`, `--color-gb-dark-2`, `--color-gb-dark-3`, `--color-avatar-bg`, `--color-avatar-fg`, `--color-rank-silver`, `--color-rank-bronze`, `--color-neutral-800`, `--color-neutral-900`, `--status-success-solid`, `--status-info-solid`, `--color-overlay-ring`, every `--text-*`, `--font-*`, `--tracking-*`, `--radius-badge`, `--radius-xs` and every length. They are dark surfaces, fixed identities or not themable.

- [ ] **Step 1: Write the fixture**

Read `git show 925428aa:src/app/globals.css`, take the `@theme { … }` block and the first `:root { … }` block, and write every `--name: value;` pair (comments stripped, value trimmed) to `tests/design/fixtures/tokens-925428aa.json`, keys in source order. This file is written once and never regenerated.

- [ ] **Step 2: Write the failing tests** in `tests/design/token-tier.test.ts`

```ts
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { buildThemeCss } from '../../src/lib/theme/build';
import { CHARCOAL_LIGHT } from '../../src/lib/theme/pinned';
import { DS_TOKENS } from '../../src/lib/theme/tokens';

const generated = readFileSync('src/app/theme/themes.generated.css', 'utf8');

describe('generated theme CSS', () => {
  it('is fresh: the committed file equals the generator output', () => {
    expect(generated).toBe(buildThemeCss());
  });
  it('declares every token exactly once in :root', () => {
    for (const name of DS_TOKENS) {
      expect(generated.split(`${name}:`).length - 1, name).toBe(1);
    }
    expect(generated).toMatch(/^\/\* Generated by scripts\/generate-theme-css\.ts\. Do not edit\. \*\/\n:root \{/);
  });
  it('pins a value for every token and nothing else', () => {
    expect(Object.keys(CHARCOAL_LIGHT).sort()).toEqual([...DS_TOKENS].sort());
  });
  it("pins today's values", () => {
    expect(CHARCOAL_LIGHT['--ds-accent']).toBe('#F5A623');
    expect(CHARCOAL_LIGHT['--ds-bg-page']).toBe('#F5F0EB');
    expect(CHARCOAL_LIGHT['--ds-surface']).toBe('#FFFFFF');
    expect(CHARCOAL_LIGHT['--ds-text-primary']).toBe('#1C1C1E');
    expect(CHARCOAL_LIGHT['--ds-chrome-bg']).toBe('#1C1C1E');
    expect(CHARCOAL_LIGHT['--ds-radius-control']).toBe('0.375rem');
    expect(CHARCOAL_LIGHT['--ds-radius-card']).toBe('0.5rem');
    expect(CHARCOAL_LIGHT['--ds-shadow-card']).toBe('0 1px 2px rgba(16, 24, 40, 0.05)');
  });
});
```

- [ ] **Step 3: Run them and see them fail**

Run: `npx vitest run tests/design/token-tier.test.ts`
Expected: FAIL, cannot resolve `build`.

- [ ] **Step 4: Implement** `tokens.ts`, `pinned.ts`, `build.ts`, `scripts/generate-theme-css.ts`; add the npm script; run `npm run theme:generate`.

Values in `pinned.ts` are copied character for character from the fixture, including the original spacing inside `rgba(...)`.

- [ ] **Step 5: Run the tests**

Run: `npx vitest run tests/design/token-tier.test.ts`
Expected: PASS, 4 tests.

- [ ] **Step 6: Commit**

```bash
git add src/lib/theme/tokens.ts src/lib/theme/pinned.ts src/lib/theme/build.ts scripts/generate-theme-css.ts src/app/theme/themes.generated.css tests/design/fixtures/tokens-925428aa.json tests/design/token-tier.test.ts package.json
git commit -m "feat(theme): generate --ds tokens for the pinned default look"
```

---

### Task 1.3: Existing tokens become aliases

**Files:**
- Modify: `src/app/globals.css` (the `@import` list at lines 1–14; the `@theme` block at 16–182; the `:root` block at 184–259)
- Modify: `tests/design/color-contrast.test.ts:7-13` (the `token()` helper)
- Test: `tests/design/token-tier.test.ts`

**Interfaces:**
- Consumes: `themes.generated.css`, the fixture and the mapping from Task 1.2.
- Produces: `resolveToken(name: string): string` exported from `tests/design/resolve-token.ts` — reads `globals.css` and `themes.generated.css`, follows `var(--x)` chains to a literal, throws `Error('Missing color token <name>')` when a name is not declared. Later stages' tests use it.

- [ ] **Step 1: Write the failing test** (append to `tests/design/token-tier.test.ts`)

```ts
import fixture from './fixtures/tokens-925428aa.json';
import { resolveToken } from './resolve-token';

describe('alias layer', () => {
  it('every token that existed at 925428aa resolves to the value it had', () => {
    for (const [name, value] of Object.entries(fixture as Record<string, string>)) {
      if (value.includes('var(')) continue; // an alias then, still an alias now; its target is checked on its own row
      expect(resolveToken(name), name).toBe(value);
    }
  });
  it('colour tokens are aliases, not literals', () => {
    const css = readFileSync('src/app/globals.css', 'utf8');
    expect(css).toMatch(/--color-primary:\s*var\(--ds-accent\);/);
    expect(css).toMatch(/--color-cream:\s*var\(--ds-bg-page\);/);
    expect(css).toMatch(/--status-danger-fg:\s*var\(--ds-status-danger-text\);/);
    expect(css).toMatch(/--shadow-card:\s*var\(--ds-shadow-card\);/);
    expect(css).toMatch(/--radius-control:\s*var\(--ds-radius-control\);/);
  });
  it('imports the generated tokens first, before palettes and dark mode', () => {
    const css = readFileSync('src/app/globals.css', 'utf8');
    const at = (needle: string) => css.indexOf(needle);
    expect(at('@import "./theme/themes.generated.css"')).toBeGreaterThan(at('@import "tailwindcss"'));
    expect(at('@import "./theme/themes.generated.css"')).toBeLessThan(at('@import "./palettes.css"'));
  });
});
```

- [ ] **Step 2: Run it and see it fail**

Run: `npx vitest run tests/design/token-tier.test.ts`
Expected: FAIL, cannot resolve `./resolve-token`.

- [ ] **Step 3: Implement**

1. `tests/design/resolve-token.ts` with `resolveToken`.
2. `globals.css`: add `@import "./theme/themes.generated.css";` directly after `@import "tailwindcss";`. Replace the value of each token that has a twin with `var(--ds-<name>)`. Comments stay. Tokens on the stay-literal list are not touched.
3. `color-contrast.test.ts`: its local `token()` delegates to `resolveToken`. No assertion changes.

- [ ] **Step 4: Run the design tests**

Run: `npx vitest run tests/design`
Expected: PASS — every pre-existing assertion in `color-contrast.test.ts` and `dark-mode-guards.test.ts`, plus the three new ones.

- [ ] **Step 5: Commit**

```bash
git add src/app/globals.css tests/design/resolve-token.ts tests/design/token-tier.test.ts tests/design/color-contrast.test.ts
git commit -m "refactor(theme): point existing tokens at the --ds tier"
```

---

### Task 1.4: Gates for the tier

**Files:**
- Test: `tests/design/token-tier.test.ts`

**Interfaces:**
- Consumes: `DS_TOKENS`.
- Produces: `listSourceFiles(roots: string[], extensions: string[]): string[]` exported from `tests/design/source-files.ts` (skips `node_modules`, `.next`, `*.test.*`), reused by the stage 2 and 3 guards.

- [ ] **Step 1: Write the tests** (append)

```ts
import postcss from 'postcss';
import tailwind from '@tailwindcss/postcss';
import { listSourceFiles } from './source-files';

describe('tier gates', () => {
  it('no source file references a --ds token that is not generated', () => {
    const known = new Set(DS_TOKENS);
    const unknown: string[] = [];
    for (const file of listSourceFiles(['src'], ['.css', '.ts', '.tsx'])) {
      for (const match of readFileSync(file, 'utf8').matchAll(/var\((--ds-[\w-]+)/g)) {
        if (!known.has(match[1])) unknown.push(`${file}: ${match[1]}`);
      }
    }
    expect(unknown).toEqual([]);
  });
  it('opacity utilities still compile when the colour is a var() chain', async () => {
    const input = '@import "tailwindcss" source(none); @import "./src/app/theme/themes.generated.css"; @theme { --color-surface-raised: var(--ds-surface); --color-warm-border: var(--ds-border); } @source inline("bg-surface-raised/85 border-warm-border/60");';
    const { css } = await postcss([tailwind()]).process(input, { from: 'tier-gate.css' });
    expect(css).toMatch(/\.bg-surface-raised\\\/85\s*\{[^}]*color-mix\(in (?:oklab|srgb), var\(--color-surface-raised\) 85%, transparent\)/);
    expect(css).toMatch(/\.border-warm-border\\\/60\s*\{[^}]*color-mix\(in (?:oklab|srgb), var\(--color-warm-border\) 60%, transparent\)/);
  });
});
```

- [ ] **Step 2: Run them**

Run: `npx vitest run tests/design/token-tier.test.ts`
Expected: PASS, 9 tests in the file. The build's plugin is `@tailwindcss/postcss` (`postcss.config.mjs`); `postcss` comes with it, so nothing is added to `package.json`. If the installed Tailwind does not support `@source inline(...)`, write the two class names into a file under `os.tmpdir()` and point `@source` at that file.

- [ ] **Step 3: Commit**

```bash
git add tests/design/token-tier.test.ts tests/design/source-files.ts
git commit -m "test(theme): gate undefined --ds tokens and opacity utilities"
```

---

### Task 1.5: Stage proof (lead)

**Files:** none in the repo. Output in `$PROOF/stage1/`.

- [ ] **Step 1: Before run.** With `HEAD` at the last commit before Task 1.3 (the generated file exists but nothing imports it), capture the full matrix:

```bash
export VISUAL_OUTPUT="$PROOF/stage1/before"
npm run visual -- start && caffeinate -i npm run visual -- capture --report-only && npm run visual -- stop
```

Expected: 4,464 images (31 scenes × 12 palettes × 2 modes × 6 widths), about 75 minutes.

- [ ] **Step 2: After run.** With `HEAD` at Task 1.4, the same command into `$PROOF/stage1/after`.

- [ ] **Step 3: Compare**

Run: `npm run visual -- compare "$PROOF/stage1/before/<run>" "$PROOF/stage1/after/<run>" --threshold 0`
Expected: exit 0, `0 changed pixels`, 4,464 pairs, none missing.

- [ ] **Step 4: Gates.** `npm run lint`, `npx tsc --noEmit`, `npm test`, `npm run build`: all pass.

- [ ] **Step 5: Second opinion.** Gemini 4 Neon (extra high) reads the stage diff and answers: is any token mapped to the wrong meaning, and is anything in `globals.css` still a themable literal? Findings come back to the lead; fixes re-run steps 2–4.

- [ ] **Step 6: Report to the user** with the compare index, the four gate results and what was not proven (real sign-in and server storage are untouched by this stage and were not exercised).
