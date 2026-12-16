# Stage 4 — Special Looks: Pixel Quest and Year of the Goat — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add the Pixel quest look (desktop only, the look alone) and the opt-in Year of the Goat overlay with its lanterns, available 20 Jan – 20 Feb 2027 Singapore time behind an administrator kill switch.

**Architecture:** Pixel quest is an eighth recipe plus one stylesheet scoped to `html[data-theme='pixel']`. Year of the Goat is not a look: it is a painted theme `cny` that the provider substitutes for the user's own look while their `festive` choice is on, the date is inside the window and the administrator has not switched it off. It never rewrites the saved look or mode.

**Tech Stack:** as stage 3, plus `next/dynamic` for the festive decorations and one enum key in `fc_app_settings`.

**Spec:** `docs/superpowers/specs/2026-12-15-crm-polish-and-looks-design.md`, section "Design 7. Special looks", "Stages" row 4. CRM reference: `2026-12-15-crm-polish-appendix-theme-system.md` §6.

## Global Constraints

`2026-12-16-crm-polish-0-overview.md`, section "Global Constraints", binds every task. For this stage in particular:

- **Not ported (user decisions):** the Goldie mascot, the win moment, the CNY login hero, and the red-envelope moment. No file, asset, class or event from them enters the repo. Nothing is wired into job, approval or record screens.
- **Also not ported** (outside the spec's list of what the overlay dresses): header greeting, daily blessing, drifting petals, coin loader, modal header bands, button sheen.
- **With the overlay off and a standard look selected, the dashboard is pixel-identical to `$PROOF/stage3/final`.**
- Decoration is `aria-hidden="true"`, `pointer-events: none`, never overlaps a control, and does not animate under reduced motion.
- Licences travel with the fonts: each `.woff2` sits beside its SIL OFL 1.1 text file.
- Festive window: `2027-01-20` to `2027-02-20`, inclusive, Singapore calendar dates.
- The festive overlay is light only. A dark-mode user who turns it on sees it in light; their mode preference is untouched.

## Review Focus

Overview item 3 (Pixel quest on a touch-first device) is tested in Task 4.1 and item 4 (the overlay's edges) in Task 4.3. Stage-local:

1. `festive: 'on'` saved in 2027 and the user signs in after 20 Feb. Expected: their own look, no error, the picker shows no festive row, the stored value is left alone. → Task 4.3.
2. The `fc_app_settings` table is absent on a database. Expected: the option is available; the administrator's switch shows "Settings storage is not set up yet" and saves nothing. → Task 4.2.
3. A long navigation label beside the selection lantern in a 240px sidebar. Expected: the lantern shrinks beside the icon and the label is not clipped further than it is today. → Task 4.4.

---

### Task 4.1: Pixel quest

**Files:**
- Modify: `src/lib/theme/recipes.ts`, `src/app/globals.css` (import), `scripts/visual/browser.ts`
- Create: `src/app/theme/pixel.css`; `public/pixel/jersey-20-latin.woff2`, `public/pixel/OFL-Jersey20.txt`, `public/pixel/clouds-header-light.svg`, `clouds-header-dark.svg`, `clouds-sidebar-light.svg`, `clouds-sidebar-dark.svg` (copied byte for byte from CRM `public/pixel/`)
- Regenerated: `themes.generated.css`, `previews.generated.ts`
- Test: `src/lib/theme/resolve.test.ts`, `src/components/layout/topbar/ThemePicker.test.tsx`, `tests/design/polish-guards.test.ts`

**Interfaces:**
- `THEME_IDS` gains `'pixel'` (last). `THEMES` gains `{ id: 'pixel', label: 'Pixel quest', summary: <CRM's>, special: true, desktopOnly: true }`.
- Recipe: `accent: [24, 106, 214]`, `neutral: { h: 235, c: 0.014 }`, `chrome: 'tinted'`, `header: 'chrome'`, `radius: { control: 0, card: 0 }`, `elevation: 'flat'`, `displayFont: '"FleetOps Pixel", var(--font-sans)'`, `chartHues: [255, 85, 150, 195, 322, 55]`, `chartChroma: [0.12, 0.14, 0.13, 0.1, 0.12, 0.13]`, `rowHeight: 44`.
- `pixel.css`: port of CRM `src/theme/pixelTheme.css` lines 21–438 only (font face, lettering, notched buttons, square controls, cards and overlays, sky chrome). Lines 453–761 (mascot, win toast) are not read into the port. Every selector starts with `html[data-theme='pixel']`; values are tokens and `color-mix()` of tokens; AntD selectors are re-targeted onto FleetOps hooks: `.dashboard-button`, `.dashboard-control`, `.card`, `.crm-card`, `[role='dialog']`, `[role='menu']`, `.dashboard-shell`, `.dashboard-header`, `.nav-link`, `[role='tab']`, `table th`.
- Font face: `font-family: 'FleetOps Pixel'; src: url('/pixel/jersey-20-latin.woff2') format('woff2'); font-weight: 400 700; font-display: swap; size-adjust: 122%; ascent-override: 90%; descent-override: 22%; line-gap-override: 0%;`
- Lettering: pixel face on headings, buttons, navigation, tabs, labels, table headers — at 12px and up. Inter Tight stays on table cells, inputs, selects, money, KPI figures, record ids, status badges.
- Geometry: 2px frames are drawn as `1px` border plus `1px` inset shadow, so no control changes size. `border-radius: 0 !important` everywhere under the look except the picker's mini-pages and spinners.
- Harness: each shot's JSON gains `controls: { selector: string; x: number; y: number; width: number; height: number }[]` for visible buttons, inputs and selects.

- [ ] **Step 1: Write the failing tests**

```ts
// resolve.test.ts
it('pixel is special and desktop only', () => {
  expect(THEMES.find((t) => t.id === 'pixel')).toMatchObject({ label: 'Pixel quest', special: true, desktopOnly: true });
  expect(byId('pixel').radius).toEqual({ control: 0, card: 0 });
  expect(THEME_PREVIEWS.pixel.light.radius).toBe(0);
});
it('a saved pixel look falls back on a touch-first device without being rewritten', () => {
  const pref = { theme: 'pixel', mode: 'light' } as const;
  expect(effectiveTheme(pref, true)).toBe('charcoal');
  expect(effectiveTheme(pref, false)).toBe('pixel');
  expect(pref.theme).toBe('pixel');
});
```

```tsx
// ThemePicker.test.tsx
it('lists Pixel quest under Special on a desktop', () => { /* "Special" sub-label present; radio "Pixel quest" in the same radio group as the standard looks */ });
it('does not offer Pixel quest on a touch-first device', () => { /* matchMedia('(pointer: coarse)') → true: no "Special", no "Pixel quest" */ });
it('a touch-first device with pixel saved shows Goldbell charcoal checked and sends no save', () => {});
```

```ts
// polish-guards.test.ts
describe('Pixel quest stylesheet', () => {
  const css = readFileSync('src/app/theme/pixel.css', 'utf8');
  it('is scoped to the look', () => {
    for (const selector of topLevelSelectors(css)) expect(selector.startsWith("html[data-theme='pixel']"), selector).toBe(true);
  });
  it('carries no mascot, no win moment and no colour literal', () => {
    expect(css).not.toMatch(/goldie|mascot|pixel-win|confetti/i);
    expect(css).not.toMatch(/#[0-9a-fA-F]{3,8}\b|\brgba?\(/);
  });
  it('ships the font with its licence and no mascot art', () => {
    expect(statSync('public/pixel/jersey-20-latin.woff2').size).toBe(5956);
    expect(readFileSync('public/pixel/OFL-Jersey20.txt', 'utf8')).toMatch(/SIL OPEN FONT LICENSE Version 1\.1/i);
    expect(readdirSync('public/pixel').sort()).toEqual(['OFL-Jersey20.txt', 'clouds-header-dark.svg', 'clouds-header-light.svg', 'clouds-sidebar-dark.svg', 'clouds-sidebar-light.svg', 'jersey-20-latin.woff2']);
  });
});
```

`topLevelSelectors(css: string): string[]` is added to `tests/design/scan.ts` (selectors of style rules, `@font-face` and at-rule preludes skipped, comma lists split).

- [ ] **Step 2: Run** `npx vitest run src/lib/theme src/components/layout/topbar tests/design` — FAIL.
- [ ] **Step 3: Implement.** The contrast matrix now runs `pixel/light` and `pixel/dark` with no code change; fix the recipe-driven values, never the floors.
- [ ] **Step 4: Run** `npm test` — PASS. Harness:
  - `--theme pixel --mode light,dark --screen command-center,job-form,record,picker,empty --width 1024,1440,1920`: zero axe contrast violations; no overflow the default look lacks;
  - geometry: for `job-form` at 1440, every entry of `controls` has the same `width` and `height` in the `pixel` run as in the `charcoal` run;
  - network: a `charcoal` run requests nothing under `/pixel/`; a `pixel` run requests the font once;
  - a run with `hasTouch: true` and a coarse pointer and a fixture preference of `pixel`: the dashboard shows the default look and the fixture records no write.
- [ ] **Step 5: Commit** — `feat(theme): Pixel quest look (desktop only)`

---

### Task 4.2: Festive policy — window, kill switch, endpoint

**Files:**
- Create: `src/lib/theme/festive.ts`, `src/app/api/settings/festive/route.ts`, `src/app/(dashboard)/settings/_components/FestiveThemeSetting.tsx`, `src/components/providers/useFestivePolicy.ts`
- Modify: `src/server/appSettings.ts` (`ENUM_SETTINGS`), the Settings → System section component that mounts `LegacyQuotationLinkSetting`
- Test: `src/lib/theme/festive.test.ts`, `src/app/api/settings/festive/route.test.ts`, `src/app/(dashboard)/settings/_components/FestiveThemeSetting.test.tsx`

**Interfaces:**
- `festive.ts`:
  - `FESTIVE_WINDOW = { start: '2027-01-20', end: '2027-02-20' } as const`
  - `type FestivePolicy = 'available' | 'off'`; `FESTIVE_POLICIES = ['available', 'off'] as const`
  - `dayInSingapore(now: number = Date.now()): string` — `YYYY-MM-DD`
  - `msUntilSingaporeMidnight(now: number = Date.now()): number`
  - `festiveOffered(policy: FestivePolicy, day: string): boolean` — `policy === 'available'` and `start <= day <= end`
  - `festiveActive(pref: ThemePref, policy: FestivePolicy, day: string): boolean` — offered and `pref.festive === 'on'`
  - `FESTIVE_POLICY_CACHE_KEY = 'fleetops:festive-policy'`
- `ENUM_SETTINGS['theme.cny_2027'] = { default: 'available', values: FESTIVE_POLICIES }`.
- `GET /api/settings/festive` — any signed-in user → `{ success: true, data: { cny2027: FestivePolicy } }`. `PUT` with `{ cny2027: FestivePolicy }` — the same permission and the same error envelope as the PUT of `src/app/api/settings/preopen-qc/route.ts` (it writes an enum setting today): 400 on a value outside the enum, 403 without the permission, 503 with `AppSettingsUnavailable`'s message when the table is absent.
- `useFestivePolicy(): FestivePolicy` — a query on `['festive-policy']`, `staleTime` 5 minutes, refetch on window focus; initial value from `FESTIVE_POLICY_CACHE_KEY`, else `'available'`; writes the cache on success. A failed fetch keeps the last known value.
- `FestiveThemeSetting`: a switch labelled "Chinese New Year 2027 theme" with the hint "Lets people turn on the festive look from 20 Jan to 20 Feb 2027. Off removes the option for everyone." — modelled on `LegacyQuotationLinkSetting.tsx`.

- [ ] **Step 1: Write the failing tests**

```ts
// festive.test.ts
it('uses Singapore calendar dates', () => {
  expect(dayInSingapore(Date.UTC(2027, 0, 19, 15, 59, 59))).toBe('2027-01-19');
  expect(dayInSingapore(Date.UTC(2027, 0, 19, 16, 0, 0))).toBe('2027-01-20');
});
it('the window is inclusive at both ends', () => {
  expect(festiveOffered('available', '2027-01-19')).toBe(false);
  expect(festiveOffered('available', '2027-01-20')).toBe(true);
  expect(festiveOffered('available', '2027-02-20')).toBe(true);
  expect(festiveOffered('available', '2027-02-21')).toBe(false);
});
it('the kill switch wins', () => expect(festiveOffered('off', '2027-02-01')).toBe(false));
it('is opt-in', () => {
  expect(festiveActive({ theme: 'vault', mode: 'dark' }, 'available', '2027-02-01')).toBe(false);
  expect(festiveActive({ theme: 'vault', mode: 'dark', festive: 'off' }, 'available', '2027-02-01')).toBe(false);
  expect(festiveActive({ theme: 'vault', mode: 'dark', festive: 'on' }, 'available', '2027-02-01')).toBe(true);
  expect(festiveActive({ theme: 'vault', mode: 'dark', festive: 'on' }, 'available', '2027-03-01')).toBe(false);
  expect(festiveActive({ theme: 'vault', mode: 'dark', festive: 'on' }, 'off', '2027-02-01')).toBe(false);
});
it('counts down to Singapore midnight', () => {
  expect(msUntilSingaporeMidnight(Date.UTC(2027, 1, 20, 15, 59, 59))).toBe(1000);
});
```

Route tests: GET returns `available` when the table is absent (the pool mock returns a null row); PUT `{ cny2027: 'off' }` with the permission → 200 and the setting written; without → 403; `{ cny2027: 'maybe' }` → 400; table absent → 503. Component: reflects the fetched value; toggling sends one PUT; a 503 shows the message and leaves the switch where it was.

- [ ] **Step 2: Run** `npx vitest run src/lib/theme/festive.test.ts src/app/api/settings/festive "src/app/(dashboard)/settings/_components/FestiveThemeSetting.test.tsx"` — FAIL.
- [ ] **Step 3: Implement.** No SQL script. The route uses the existing enum read and write helpers of `appSettings.ts`.
- [ ] **Step 4: Run** — PASS.
- [ ] **Step 5: Commit** — `feat(theme): festive window, administrator kill switch and policy endpoint`

---

### Task 4.3: The festive overlay — tokens and when it paints

**Files:**
- Create: `src/lib/theme/cny.ts`
- Modify: `src/lib/theme/pinned.ts` (`resolvedLooks`), `build.ts`, `dom.ts`, `boot.ts`, `src/components/providers/ThemeProvider.tsx`, `useTheme.ts`, `scripts/visual/browser.ts`
- Regenerated: `themes.generated.css`
- Test: `src/lib/theme/contrast-matrix.test.ts`, `boot.test.ts`, `dom.test.ts`, `src/components/providers/ThemeProvider.test.tsx`

**Interfaces:**
- `type PaintedTheme = ThemeId | 'cny'` in `recipes.ts`. `applyLook({ theme: PaintedTheme, mode })`; `themeChrome('cny', 'light') === 'dark'`.
- `CNY_TOKENS: Readonly<Record<DsToken, string>>` in `cny.ts` — CRM's `cnyTokens` (CRM `src/themes/cny/tokens.ts:24-63`) completed to the full token set: `--ds-header-*` equal the chrome tokens; the four FleetOps status tones come from `statusTokens()` over the festive neutrals; tokens CRM omits take `CHARCOAL_LIGHT`'s value. Where a CRM value misses a FleetOps floor it is moved with `reach()` and the CRM original is kept in a comment on that line.
- `resolvedLooks()` returns one more entry: `{ id: 'cny', mode: 'light', … }`. The matrix test's coverage assertion becomes the eight looks in both modes plus `cny/light`.
- `buildThemeCss()` appends `html[data-theme='cny'] { … }`. There is no dark block.
- Provider: `painted = festiveActive(pref, policy, day) && !printing ? { theme: 'cny', mode: 'light' } : { theme: effectiveTheme(pref, touchFirst), mode: printing ? 'light' : resolvedMode }`. `day` is state, refreshed by a timer set to `msUntilSingaporeMidnight() + 20` and on `visibilitychange`. Entering or leaving the overlay applies with `animate: false`.
- `useTheme()` adds `festive: { offered: boolean; active: boolean }` and `chooseFestive(value: 'off' | 'on'): Promise<void>` (saves `{ ...pref, festive: value }` through the same save chain).
- `boot.ts`: the script also reads `festive` from the theme cache and the policy cache, computes the Singapore date and stamps `cny` / light / dark chrome when active. The window dates are interpolated from `FESTIVE_WINDOW`.
- Harness: `VISUAL_NOW=<ISO time>` sets the frozen clock (default unchanged).

- [ ] **Step 1: Write the failing tests**

Provider, with `vi.useFakeTimers()` and `vi.setSystemTime`:

```tsx
it('paints the overlay in light for a dark-mode user who opted in, and leaves their preference alone', () => {
  // now 2027-02-01 SGT, initial { theme: 'vault', mode: 'dark', festive: 'on' }, policy available
  // <html> dataset: theme cny, chrome dark, no data-mode; useTheme().theme still { theme: 'vault', mode: 'dark', festive: 'on' }; no PUT
});
it('returns to their own look and mode at midnight after 20 Feb without a reload', () => {
  // now 2027-02-20T15:59:59Z; advance 1,020 ms → dataset theme vault, mode dark; no PUT
});
it('returns at once when the administrator switches it off', () => { /* policy query data → 'off' */ });
it('prints in their own look, in light', () => { /* beforeprint → theme vault, no data-mode; afterprint → cny */ });
it('turning it off restores their look; turning it on outside the window paints nothing', () => {});
it('a preference with festive on, read after the window, paints their look and is not rewritten', () => {});
it('does nothing for a user who never opted in', () => { /* inside the window: dataset equals the stage 3 result */ });
```

`boot.test.ts`: cache `{ theme: 'vault', mode: 'dark', festive: 'on' }`, clock inside the window, no policy cache → `cny`; policy cache `'off'` → `vault` dark; clock on `2027-02-21` SGT → `vault` dark; junk policy cache → treated as `'available'`, no throw.

- [ ] **Step 2: Run** `npx vitest run src/lib/theme src/components/providers` — FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `npm test` — PASS. Harness with `VISUAL_NOW=2027-02-01T04:00:00Z`: a fixture preference without `festive` → full default-look capture equals `$PROOF/stage3/final` (zero changed pixels); with `festive: 'on'` → `command-center` at 1440 shows the festive tokens, zero axe contrast violations.
- [ ] **Step 5: Commit** — `feat(theme): opt-in Year of the Goat overlay with window, print and rollover handling`

---

### Task 4.4: Festive decorations

**Files:**
- Create: `src/app/theme/cny.css`; `src/components/theme/cny/FestiveDecor.tsx`, `Lanterns.tsx`, `SelectionLantern.tsx`, `Goat.tsx`; `public/cny/lattice.svg`, `ruyi.svg`, `display.woff2`, `brush.woff2`, `OFL-Cormorant.txt`, `OFL-MaShanZheng.txt` (copied byte for byte from CRM `src/themes/cny/motifs/` and `src/themes/cny/fonts/`)
- Modify: `src/app/globals.css` (import), `src/components/layout/topbar/TopBar.tsx`, `src/components/layout/NavItemLink.tsx`, `src/components/ui/tabs/TabButton.tsx`, `src/components/ui/EmptyState.tsx`, `scripts/visual/browser.ts`
- Test: `src/components/theme/cny/FestiveDecor.test.tsx`, `tests/design/polish-guards.test.ts`

**Interfaces:**
- `FestiveSlot({ kind }: { kind: 'header' | 'nav' | 'tab' | 'empty' })` exported from `FestiveDecor.tsx`: renders `null` unless `useTheme().festive.active`; when active it loads the motif with `next/dynamic` (`ssr: false`) so a user without the overlay downloads none of it. Its root is `<span data-festive-decor aria-hidden="true" className="pointer-events-none …">`.
- Mount points: `header` in `TopBar` beside the theme trigger (the lantern pair); `nav` inside the active `NavItemLink`; `tab` inside the active `TabButton`; `empty` in `EmptyState`'s illustration slot (the goat).
- `SelectionLantern` uses `useId()` for its gradient ids. Its slot is a size container (`container: festive-slot / inline-size`); under 26px it shrinks and sits beside the icon.
- `cny.css`, every selector under `html[data-theme='cny']`: lacquer chrome with the lattice as a 4.5% gold mask on `.dashboard-shell` and `.dashboard-header`; gold hairlines under the header and table headers; ruyi corner masks on `.card` and `.crm-card`; the display face `'CNY Display'` on `.page-title` and section headings only; money, ids, inputs, table cells and KPI figures stay `var(--font-sans)` with tabular numerals. Settle animations (`680ms` lantern, `720ms` tassel, `520ms` light-up) sit inside `@media (prefers-reduced-motion: no-preference)` and animate `transform` and `opacity` only. A `forced-colors: active` block uses `ButtonText` strokes.
- Font faces: `'CNY Display'` → `/cny/display.woff2` (Cormorant Garamond 600), `'CNY Brush'` → `/cny/brush.woff2` (Ma Shan Zheng subset); `font-display: swap`; fetched only while the overlay paints.
- Harness: each shot's JSON gains `decorOverlap: string[]` — selectors of visible interactive controls whose box intersects a `[data-festive-decor]` box. Any entry is a finding.

- [ ] **Step 1: Write the failing tests**

```tsx
it('renders nothing when the overlay is off', () => { /* each kind → container empty; the dynamic import was not requested */ });
it('renders a hidden, inert decoration when the overlay is on', async () => {
  // root has data-festive-decor, aria-hidden="true", class pointer-events-none
});
it('two selection lanterns on one page have distinct gradient ids', async () => {});
```

```ts
describe('festive stylesheet and assets', () => {
  it('is scoped to the overlay and has no colour literal', () => { /* topLevelSelectors all start with html[data-theme='cny']; no hex or rgb( */ });
  it('animates only inside a no-preference motion query, and only transform and opacity', () => {});
  it('has no login, petal, envelope, greeting or blessing rule', () => {
    expect(css).not.toMatch(/login|petal|envelope|moment|greeting|blessing|coin/i);
  });
  it('ships each font with its licence', () => {
    expect(statSync('public/cny/display.woff2').size).toBe(16648);
    expect(statSync('public/cny/brush.woff2').size).toBe(13408);
    for (const file of ['OFL-Cormorant.txt', 'OFL-MaShanZheng.txt']) expect(readFileSync(`public/cny/${file}`, 'utf8')).toMatch(/SIL OPEN FONT LICENSE Version 1\.1/i);
  });
});
```

- [ ] **Step 2: Run** — FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `npm test` — PASS. Harness with `VISUAL_NOW=2027-02-01T04:00:00Z` and a fixture preference with `festive: 'on'`:
  - all 31 scenes × 320,375,768,1024,1440,1920: `decorOverlap: []` everywhere; no overflow the default look lacks; zero axe contrast violations;
  - the same with `VISUAL_REDUCED_MOTION=1` for `command-center`, `record`, `empty` at 1440: `runningAnimations: 0`;
  - sidebar at 1024 with the longest navigation label active: the label's rendered width equals its width in the default look minus at most the lantern's 26px;
  - network: with the overlay off nothing under `/cny/` is requested.
- [ ] **Step 5: Commit** — `feat(theme): festive lanterns, lattice chrome, ruyi corners and the goat`

---

### Task 4.5: The picker's festive row

**Files:** Modify `src/components/layout/topbar/ThemePicker.tsx`, `src/app/theme/picker.css`; Test `ThemePicker.test.tsx`.

**Interfaces:**
- When `festive.offered`: the panel's first section is `<fieldset>` with legend "Chinese New Year 2027" and two radios, `Off` and `On`, in a two-segment control. Opening the panel focuses its checked radio.
- While `festive.active`, Appearance and Theme stay enabled and a line under them reads: "Chinese New Year is on, in light mode. Your theme and appearance come back when you turn it off, or on 21 Feb." Mini-pages follow the user's own resolved mode.
- Trigger label while active: `Theme: Chinese New Year 2027. Choose a theme.`
- When not offered there is no festive row, whatever `pref.festive` holds.

- [ ] **Step 1: Write failing tests:** inside the window with policy `available` the row is first and `Off` is checked for a user who never chose; choosing `On` calls `chooseFestive('on')` once and the panel stays open; the helper line appears only while active; outside the window, and with policy `off`, there is no element named "Chinese New Year 2027"; the trigger label switches while active.
- [ ] **Step 2: Run** `npx vitest run src/components/layout/topbar` — FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** — PASS. Harness `drive` with `VISUAL_NOW=2027-02-01T04:00:00Z`: open the picker, choose On, see the overlay, reload (still on), choose Off, the saved look is back; the fixture recorded two writes, each `{ theme, mode, festive }` with `theme` and `mode` unchanged.
- [ ] **Step 5: Commit** — `feat(theme): opt-in Chinese New Year row in the theme picker`

---

### Task 4.6: Stage proof (lead)

- [ ] **Step 1: Gates** — `npm run lint`, `npx tsc --noEmit`, `npm test`, `npm run build`.
- [ ] **Step 2: Nothing changed for everyone else.** Full matrix of the seven standard looks with the default clock into `$PROOF/stage4/standard`, compared with `$PROOF/stage3/final`: zero changed pixels. The same with `VISUAL_NOW=2027-02-01T04:00:00Z` and no `festive` in the fixture preference: zero changed pixels except the picker scene (it gains the festive row).
- [ ] **Step 3: Pixel quest** — the Task 4.1 harness runs, repeated on the final commit.
- [ ] **Step 4: Year of the Goat** — the Task 4.4 harness runs on the final commit, plus `VISUAL_NOW=2027-02-20T15:59:30Z` with a 60-second idle: the last screenshot shows the user's own look.
- [ ] **Step 5: Kill switch on a real server.** Toggling it writes one row to `fc_app_settings` on the UAT database, which local dev shares. The lead asks the user before doing it and reports it as not proven otherwise; the fixture run of Task 4.2 stands in the meantime.
- [ ] **Step 6:** Gemini 4 Neon (extra high) reviews the stage diff: any path where the overlay rewrites `theme` or `mode`; any decoration reachable by Tab or pointer; anything from the not-ported lists that came across.
- [ ] **Step 7:** Opus 5.5 adds the special looks to `DESIGN_SYSTEM.md` and a "Festive theme" operations note (window, kill switch, how to turn it off) to `AGENTS.md`. Lead commits: `docs: special looks and the festive kill switch`.
- [ ] **Step 8: Report to the user** — contact sheets of Pixel quest and Year of the Goat, the reduced-motion and overlap results, what was not proven.
