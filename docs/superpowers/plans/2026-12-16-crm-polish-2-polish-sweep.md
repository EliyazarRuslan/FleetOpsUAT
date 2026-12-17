# Stage 2 — Polish Sweep — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Every dashboard screen follows the CRM polish rules: readable disabled and locked states, a 3:1 focus ring, sentence case, bounded dialogs, honest tables and KPIs, wrapping headers, reflowing toolbars, 44px touch targets, one money and date format, and errors that own their region.

**Architecture:** Shared kit first (`src/components/ui`, `src/components/layout`, global CSS), because one kit change fixes dozens of screens; then mechanical page sweeps. Each rule gets a source guard or a unit test so it cannot come back. Guards start scoped to the kit and are widened to the whole dashboard by the sweep that cleans it.

**Tech Stack:** React 19, Tailwind 4, vitest + Testing Library, the fixture harness.

**Spec:** `docs/superpowers/specs/2026-12-15-crm-polish-and-looks-design.md`, section "Stage 2: the polish rules". File-by-file offenders: `2026-12-15-crm-polish-appendix-rules.md` ("Rules R*n*").

## Global Constraints

`2026-12-16-crm-polish-0-overview.md`, section "Global Constraints", binds every task. For this stage in particular:

- This stage changes the default look on purpose. Every other visible change is a defect.
- Dark mode values added in this stage go into `src/app/dark.css` as literal `#RRGGBB` overrides of the `--color-*` name, like the tokens already there. `--ds-*` dark values arrive in stage 3.
- A sweep changes class names and markup only. It never changes what a control does, what a query fetches, or a label's words (casing aside).
- A hit that is a real exception keeps its code and gets the marker `polish-allow:<rule> <reason>` in a comment on the same line or the line above. Rule ids: `disabled-fade`, `focus-ring`, `text-400`, `uppercase`, `motion`, `money`, `date`. The false positives listed in the appendix are the expected exceptions; any other needs a reason the lead accepts.

## Review Focus

Overview item 5 (the money formatter given real API values) is tested in Task 2.15. Stage-local:

1. A sweep makes a control that was hidden-by-fade now look enabled while it is disabled (the fade was the only cue). → Tasks 2.3: every swept control keeps `disabled` or `aria-disabled` and gains the disabled tokens; the guard checks both.
2. A dialog with a very long body on a 320 px phone in landscape (568×320): footer must stay reachable. → Task 2.8.
3. A table with zero rows, one row, and 1,001 rows on a phone. → Task 2.9.

## Shared pieces created in this stage

| File | Responsibility |
|---|---|
| `tests/design/scan.ts` | `scanScope(scope, pattern, rule)` — the one scanner every guard uses |
| `tests/design/polish-guards.test.ts` | All source guards of this stage |
| `src/components/ui/controlStates.ts` | `FOCUS_RING`, `FOCUS_RING_INSET`, `DISABLED_CONTROL`, `LOCKED_FIELD` class constants |
| `src/components/ui/form/LockedAdornment.tsx` | The 14px lock in the fixed right slot |

## Wave proof (lead, after the last task of each wave)

```bash
export VISUAL_OUTPUT="$PROOF/stage2/wave<N>"
npm run visual -- start && caffeinate -i npm run visual -- capture --theme paper-gold --report-only && npm run visual -- stop
npm run visual -- compare "$PROOF/stage2/wave<N-1>/<run>" "$PROOF/stage2/wave<N>/<run>" --threshold 0 || true
```

`wave0` is the capture taken at the end of stage 1. The compare is expected to report changes; its `index.md` is the list of screens the wave touched. The lead checks that every changed image is explained by the wave's rule, that no shot's overflow, axe or console count went up, and shows the user the before/after pairs before the wave goes anywhere.

---

### Task 2.0: Harness checks this stage needs

**Files:**
- Modify: `scripts/visual/browser.ts`, `scripts/visual/screens.ts`, `scripts/visual/capture.ts`
- Test: `scripts/visual/visual.test.ts`

**Interfaces:**
- Produces, in each shot's JSON beside the existing overflow and axe entries:
  - `targets: { selector: string; width: number; height: number }[]` — at widths ≤ 767 only: visible `button`, `a`, `input`, `select`, `[role=button]`, `[role=tab]`, `[role=menuitem]` whose box is under 44×44
  - `clipped: string[]` — controls inside `[data-toolbar]` whose box leaves the toolbar's box
  - `stickyHeader: boolean | null` — after scrolling `main` by 400 px, whether the first `thead` is still at the top of its scroll container (`null` when the screen has no table)
  - `shift: number` — largest vertical move in px of `main h1` between first paint and data arrival
- Produces scenes: `assistant-open` (Command Center with the sidebar expanded and the assistant docked), `loading` (list page with every API response held), `record` (a record page), and the viewport `568x320` selectable with `--width 568x320`.
- Each new finding kind fails a strict run and is recorded under `--report-only`, like overflow and axe.

- [ ] **Step 1: Write failing tests** in `scripts/visual/visual.test.ts`: the scene registry contains `assistant-open`, `loading`, `record`; `parseWidths('568x320')` yields `{ width: 568, height: 320 }`; `classifyFindings()` counts `targets`, `clipped`, `shift > 24` and `stickyHeader === false` as findings.
- [ ] **Step 2: Run** `npx vitest run scripts/visual/visual.test.ts` — FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** the same command — PASS. Then `npm run visual -- start`, `npm run visual -- capture --screen assistant-open,loading,record --theme paper-gold --mode light --width 375,568x320,1440 --report-only`, `npm run visual -- stop`: nine images, each JSON carries the four new keys.
- [ ] **Step 5: Commit** — `test(ui): add target-size, clipping, sticky-header and shift checks to the visual harness`

---

## Wave 1 — disabled, locked, focus, text contrast

### Task 2.1: Disabled and focus tokens; kit controls

**Files:**
- Modify: `src/lib/theme/tokens.ts`, `src/lib/theme/pinned.ts`, `src/app/theme/themes.generated.css` (regenerated), `src/app/globals.css` (`@theme`; `.cc-btn:disabled` at 554; `.interactive:focus-visible` at 1007; `.state-disabled` at 1102–1106), `src/app/dark.css`, `src/app/table-views.css:61`
- Create: `src/components/ui/controlStates.ts`, `tests/design/scan.ts`, `tests/design/polish-guards.test.ts`
- Modify: `src/components/ui/Button.tsx`, `Select.tsx`, `MultiSelect.tsx`, `Input.tsx`, `textarea.tsx`, `form/controlStyles.ts`, `table/RowActions.tsx`, `Pagination.tsx`, `ExportButton.tsx`, `PhotoUpload.tsx`, `case/CaseHistory.tsx`, `SearchInput.tsx`, `ResponsiveTable.tsx:442-449`
- Test: `tests/design/color-contrast.test.ts`, `tests/design/polish-guards.test.ts`

**Interfaces:**
- Produces tokens (light value in `pinned.ts`; dark value as a literal in `dark.css`):

| `@theme` name | `--ds-*` | Light | Dark |
|---|---|---|---|
| `--color-disabled-bg` | `--ds-surface-disabled` | `#F5F0EB` | `#222327` |
| `--color-disabled-fg` | `--ds-text-disabled` | `hex(reach(#94A3B8, [#FFFFFF, #F5F0EB, #FCFAF7, #E8E0D8], 4.6, -1))` | `hex(reach(#6B7280, [#111214, #1A1B1E, #222327, #26282C], 4.6, 1))` |
| `--color-focus` | `--ds-focus` | `#1C1C1E` | `#ECEAE6` |
| `--color-focus-chrome` | `--ds-chrome-focus` | `#F5A623` | `#F5A623` |

- Produces in `controlStates.ts`:
  - `FOCUS_RING = 'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus'`
  - `FOCUS_RING_INSET = 'focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-focus'`
  - `DISABLED_CONTROL = 'disabled:cursor-not-allowed disabled:border-warm-border disabled:bg-disabled-bg disabled:text-disabled-fg aria-disabled:cursor-not-allowed aria-disabled:bg-disabled-bg aria-disabled:text-disabled-fg'`
- Produces in `tests/design/scan.ts`:
  - `scanScope(scope: 'kit' | 'dashboard', pattern: RegExp, rule: string): string[]` — returns `file:line: <trimmed line>` for each matching line of `.ts`, `.tsx`, `.css` (tests excluded) that carries no `polish-allow:<rule>` marker on that line or the one above. `kit` = `src/components/ui` and `src/components/layout`. `dashboard` = `src/app/(dashboard)`, `src/app/*.css`, `src/app/flat`, `src/app/theme`, `src/components` without `mobile` and `runner`.
  - `cssRules(scope: 'kit' | 'dashboard'): { file: string; selector: string; body: string }[]` — every style rule of the scope's `.css` files, at-rule wrappers flattened, comments removed.

- [ ] **Step 1: Write the failing tests**

In `tests/design/color-contrast.test.ts` (uses `resolveToken` for light; the file's existing dark-token reader for dark):

```ts
describe('disabled and focus tokens', () => {
  const lightSurfaces = ['--color-surface-raised', '--color-cream', '--color-muted-bg', '--color-disabled-bg'];
  for (const bg of lightSurfaces) {
    it(`disabled text on ${bg} meets 4.5:1 (light)`, () => expect(contrast('--color-disabled-fg', bg)).toBeGreaterThanOrEqual(4.5));
    it(`focus ring on ${bg} meets 3:1 (light)`, () => expect(contrast('--color-focus', bg)).toBeGreaterThanOrEqual(3));
  }
  it('disabled text stays quieter than caption text', () => {
    expect(contrast('--color-disabled-fg', '--color-surface-raised')).toBeLessThan(contrast('--color-neutral-500', '--color-surface-raised'));
  });
  it('chrome focus ring meets 3:1 on the sidebar', () => expect(contrast('--color-focus-chrome', '--color-charcoal')).toBeGreaterThanOrEqual(3));
  // the same four assertions against the dark values of dark.css, with dark surfaces
  // --color-surface-raised, --color-cream, --color-muted-bg, --color-disabled-bg, --color-surface-overlay
});
```

In `tests/design/polish-guards.test.ts`:

```ts
import { describe, expect, it } from 'vitest';
import { cssRules, scanScope } from './scan';

describe('disabled controls are never faded (kit)', () => {
  it('no disabled:opacity utility', () => {
    expect(scanScope('kit', /(?:aria-|group-|peer-)?disabled:opacity-/, 'disabled-fade')).toEqual([]);
  });
  it('no pale disabled ink', () => {
    expect(scanScope('kit', /disabled:text-neutral-[34]00/, 'disabled-fade')).toEqual([]);
  });
});
describe('focus ring (kit)', () => {
  it('no accent ring and no white ring offset', () => {
    expect(scanScope('kit', /focus-visible:ring-\[(?:var\(--color-primary\)|color-mix[^\]]*--color-primary)|focus-visible:ring-offset-white/, 'focus-ring')).toEqual([]);
  });
});
describe('CSS never fades a disabled control', () => {
  it('no :disabled rule with opacity below 1', () => {
    const faded = cssRules('dashboard')
      .filter((rule) => /:disabled|\[disabled\]|\[aria-disabled|-disabled\b/.test(rule.selector))
      .filter((rule) => /opacity:\s*(?:0?\.\d+|0)\s*(?:;|$)/.test(rule.body))
      .map((rule) => `${rule.file}: ${rule.selector}`);
    expect(faded).toEqual([]);
  });
});
```

- [ ] **Step 2: Run** `npx vitest run tests/design` — FAIL (tokens missing, guards report the kit hits listed in Rules R1.1 and R4.1).
- [ ] **Step 3: Implement.** Add the tokens, regenerate. In each kit file replace the disabled classes with `DISABLED_CONTROL` and the focus classes with `FOCUS_RING` (`FOCUS_RING_INSET` on the sortable `<th>` in `ResponsiveTable` and on anything inside an `overflow-hidden` wrapper). `.cc-btn:disabled`, `.state-disabled`: `opacity: 1; background: var(--color-disabled-bg); color: var(--color-disabled-fg);`. `.interactive:focus-visible` and `.fc-resize-handle:focus-visible`: `outline: 2px solid var(--color-focus); outline-offset: 2px; box-shadow: none;`. A composite control (input with a clear button, a segmented group) shows one ring: on the wrapper with `:focus-within` for text inputs, on the item for groups.
- [ ] **Step 4: Run** `npx vitest run tests/design src/components/ui` — PASS.
- [ ] **Step 5: Commit** — `feat(ui): readable disabled state and 3:1 focus ring across the kit`

### Task 2.2: Locked field shell

**Files:**
- Create: `src/components/ui/form/LockedAdornment.tsx`
- Modify: `src/components/ui/controlStates.ts`, `Input.tsx:52-60`, `textarea.tsx:31-38`, `Select.tsx:316-337`, `record/RecordField.tsx:43`, `form/controlStyles.ts:6`
- Test: `src/components/ui/Input.test.tsx` (new), `src/components/ui/Select.test.tsx` (new), `src/components/ui/record/RecordField.test.tsx`

**Interfaces:**
- Produces `LockedAdornment(): JSX.Element` — a 14×14 lock `<svg aria-hidden="true">` inside `<span data-locked-adornment className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-neutral-500">`.
- Produces `LOCKED_FIELD = 'cursor-default bg-muted-bg text-ink pr-9'` in `controlStates.ts`.
- A field is locked when `disabled` or `readOnly`. The wrapper carries `data-locked="true"`.

- [ ] **Step 1: Write failing tests**

```tsx
it('a disabled Input wears the locked shell', () => {
  const { container } = render(<Input aria-label="Plate" value="SGX1234A" disabled onChange={() => {}} />);
  expect(container.querySelector('[data-locked="true"]')).not.toBeNull();
  expect(container.querySelector('[data-locked-adornment]')).not.toBeNull();
  expect(screen.getByLabelText('Plate')).toHaveClass('text-ink', 'bg-muted-bg');
});
it('a read-only Input wears the same shell', () => { /* same three assertions with readOnly */ });
it('a disabled Select shows the lock and no chevron, value in full ink', () => {
  const { container } = render(<Select aria-label="Status" value="open" options={[{ value: 'open', label: 'Open' }]} disabled onChange={() => {}} />);
  expect(container.querySelector('[data-locked-adornment]')).not.toBeNull();
  expect(container.querySelector('[data-select-chevron]')).toBeNull();
  expect(screen.getByRole('combobox')).toHaveClass('text-ink');
});
it('RecordField read box is 40px', () => { /* the BOX element has class min-h-10 */ });
```

`Select`'s chevron gains `data-select-chevron`. Read `Select.tsx` for its real prop names before writing the render call.

- [ ] **Step 2: Run** `npx vitest run src/components/ui/Input.test.tsx src/components/ui/Select.test.tsx src/components/ui/record/RecordField.test.tsx` — FAIL.
- [ ] **Step 3: Implement.** Locked fields take `LOCKED_FIELD`, not `DISABLED_CONTROL` (that one stays for buttons and actions). A locked field narrower than 96px omits the lock.
- [ ] **Step 4: Run** the same command — PASS.
- [ ] **Step 5: Commit** — `feat(ui): one locked shell for read-only and disabled fields`

### Task 2.3: Sweep — faded disabled controls

**Files:** the 58 + 7 + 6 files of Rules R1.1 ("Page-level true offenders", three lists). Test: `tests/design/polish-guards.test.ts`.

- [ ] **Step 1: Widen the guards** — the two `disabled controls are never faded` tests switch from `'kit'` to `'dashboard'`; add:

```ts
it('no conditional fade on a disabled or busy control', () => {
  expect(scanScope('dashboard', /(?:disabled|busy|empty)\s*(?:\?|&&)[^\n]*opacity-(?:40|50|60)/, 'disabled-fade')).toEqual([]);
});
```

- [ ] **Step 2: Run** `npx vitest run tests/design/polish-guards.test.ts` — FAIL with the appendix's files.
- [ ] **Step 3: Sweep.** `disabled:opacity-*` → `DISABLED_CONTROL` (imported) on buttons and actions, `LOCKED_FIELD` on fields. A conditional fade on a disabled control → the same classes under the same condition, and the element keeps or gains `disabled` / `aria-disabled="true"`. The 12 false positives of R1.1 (drag, removing, passed-slot and hover-arrow dims) keep their code and get `polish-allow:disabled-fade <reason>`. `LtaTable.tsx:53` (`busy && 'opacity-60'` on `<tbody>`) becomes `aria-busy` on the table with no fade.
- [ ] **Step 4: Run** `npx vitest run tests/design` and `npx tsc --noEmit` — PASS.
- [ ] **Step 5: Commit** — `refactor(ui): replace faded disabled states across the dashboard`

### Task 2.4: Sweep — focus rings

**Files:** the 25 files of Rules R4.1 ("primary/offset-white focus rings"). Test: `tests/design/polish-guards.test.ts`.

- [ ] **Step 1: Widen** the `focus ring` guard to `'dashboard'`.
- [ ] **Step 2: Run** — FAIL with the 27 hits.
- [ ] **Step 3: Sweep** to `FOCUS_RING` / `FOCUS_RING_INSET`. On charcoal surfaces (`TvMode.tsx:135`, anything inside `.dashboard-shell`) use `focus-visible:outline-focus-chrome` in place of `outline-focus`.
- [ ] **Step 4: Run** `npx vitest run tests/design` — PASS.
- [ ] **Step 5: Commit** — `refactor(ui): one focus ring across dashboard pages`

### Task 2.5: Sweep — text below its tier

**Files:** `src/app/globals.css` (`@theme`), the 128 + 14 files of Rules R4.2, `src/app/(dashboard)/layout.tsx:139`. Test: `tests/design/polish-guards.test.ts`.

**Interfaces:**
- Produces `--color-decor: var(--color-neutral-400);` in `@theme`, hence the utility `text-decor`: for things that are not text — icons, dashes, bullet dots, ellipses.

- [ ] **Step 1: Write the guard**

```ts
describe('no text below its tier', () => {
  it('neutral-400 is not used for text or placeholders', () => {
    expect(scanScope('dashboard', /(?:^|[\s"'`:])(?:placeholder:)?text-neutral-400\b/, 'text-400')).toEqual([]);
  });
});
```

- [ ] **Step 2: Run** — FAIL (341 hits).
- [ ] **Step 3: Sweep.** Visible words and placeholders → `text-neutral-500` / `placeholder:text-neutral-500`. An icon, dash, dot or ellipsis → `text-decor`. Text on a charcoal surface → `text-sidebar-muted`. Nothing gets a marker in this task: every hit is one of those three.
- [ ] **Step 4: Run** `npx vitest run tests/design` — PASS. `tests/design/dark-mode-guards.test.ts` still passes unchanged.
- [ ] **Step 5: Commit** — `fix(ui): lift caption and placeholder text to the 7:1 tier`

**Wave 1 proof.** Besides the wave routine: in `$PROOF/stage2/wave1` the axe contrast count per screen is lower than or equal to `wave0` on every shot, and the seven screens the baseline lists with contrast failures (Command Center, Replacements, Maintenance, Customers, Incentives, Data Load, Settings) are reported one by one.

---

## Wave 2 — casing, type, motion

### Task 2.6: Sentence case and one page-title rule

**Files:**
- Modify: `src/app/flat/primitives.css:71-78`, `src/app/globals.css:373-375,1046-1066`, `src/components/ui/PageHeader.tsx:24-25` (description `text-base` → `text-sm`), `src/components/ui/record/RecordHeader.tsx:61`, `src/app/(dashboard)/inspections/[id]/_components/InspectionHeader.tsx:31`, `src/app/(dashboard)/settings/users/[id]/_components/UserDetailHeader.tsx:18`, `src/components/layout/AccessGuard.tsx:60`, and the 29 files of Rules R2.2
- Test: `tests/design/polish-guards.test.ts`

- [ ] **Step 1: Write the guards**

```ts
describe('casing and type', () => {
  it('no uppercase and no widened tracking on labels, headers, eyebrows or buttons', () => {
    expect(scanScope('dashboard', /\buppercase\b|tracking-(?:eyebrow|label|section|wide|wider|widest)|text-transform:\s*uppercase/, 'uppercase')).toEqual([]);
  });
  it('page titles use the page-title rule', () => {
    expect(scanScope('dashboard', /<h1[^>]*className="[^"]*\btext-(?:lg|xl|2xl|3xl)\b/, 'uppercase')).toEqual([]);
  });
});
```

- [ ] **Step 2: Run** — FAIL.
- [ ] **Step 3: Implement.** `.section-title`: `font-size: var(--text-base); font-weight: 600; text-transform: none; letter-spacing: normal;`. Base `.label-eyebrow`, `.label-th`, `.label-section`, `.signature-eyebrow`: no `uppercase`, `letter-spacing: normal`. `.signature-page-header h1`: `letter-spacing: -0.01em`. The four H1s and the `RecordHeader` dialog title take `page-title` (22/28, 600; defined at `globals.css:335`). Sweep the 29 files: drop `uppercase` and the tracking class; where the string was typed in capitals in the source, retype it in sentence case. The 10 false positives of R2.2 (plate and name inputs, tiny badges, NRIC reveal, TV mode) get `polish-allow:uppercase <reason>`.
- [ ] **Step 4: Run** `npx vitest run tests/design src/components/ui src/components/layout` — PASS (update text assertions in existing tests that expected capitals).
- [ ] **Step 5: Commit** — `fix(ui): sentence case and one page-title size`

### Task 2.7: Reduced motion and touch-action

**Files:** Modify `src/app/globals.css:513-515` and add one rule; Test `tests/design/polish-guards.test.ts`.

- [ ] **Step 1: Write the test**

```ts
describe('global CSS hygiene', () => {
  const css = readFileSync('src/app/globals.css', 'utf8');
  const block = css.match(/@media \(prefers-reduced-motion: reduce\)\s*\{([\s\S]*?)\n\}/)?.[1] ?? '';
  it('reduced motion stops animations and transitions everywhere', () => {
    expect(block).toMatch(/\*,\s*\*::before,\s*\*::after\s*\{/);
    expect(block).toMatch(/animation-duration:\s*0\.01ms\s*!important/);
    expect(block).toMatch(/animation-iteration-count:\s*1\s*!important/);
    expect(block).toMatch(/transition-duration:\s*0s\s*!important/);
    expect(block).toMatch(/scroll-behavior:\s*auto\s*!important/);
    expect(block).not.toMatch(/\.dashboard-theme/);
  });
  it('taps are not delayed', () => {
    expect(css).toMatch(/:where\(a, button, input, select, textarea, \[role="button"\]\)\s*\{\s*touch-action:\s*manipulation;/);
  });
  it('hover motion only where hover exists', () => {
    expect(scanScope('dashboard', /hover:(?:-?translate|scale)-/, 'motion').filter((hit) => !/motion-safe|@media \(hover: hover\)/.test(hit))).toEqual([]);
  });
});
```

`scanScope` returns `file:line: <line text>` so the filter can read the line.

- [ ] **Step 2: Run** — FAIL.
- [ ] **Step 3: Implement.** One global reduced-motion block (not inside `.dashboard-theme`); the `touch-action` rule; hover transforms move behind Tailwind's `[@media(hover:hover)]:` variant or are removed.
- [ ] **Step 4: Run** `npx vitest run tests/design` — PASS. Harness: `npm run visual -- capture --screen command-center,job-form --theme paper-gold --mode light --width 1440 --report-only` with `VISUAL_REDUCED_MOTION=1` (add this switch to `scripts/visual/browser.ts`: it sets `reducedMotion: 'reduce'` on the context and records `document.getAnimations().filter(a => a.playState === 'running').length` as `runningAnimations`); expected `runningAnimations: 0` in both JSON files.
- [ ] **Step 5: Commit** — `fix(ui): honour reduced motion for animations and remove tap delay`

---

## Wave 3 — dialogs

### Task 2.8: Dialogs never taller than the viewport

**Files:** Modify `src/components/ui/Dialog.tsx:46,79-88,210,239`, `src/components/ui/ConfirmDialog.tsx:73-74,96`, `src/components/ui/modal.tsx`; Test `src/components/ui/Dialog.test.tsx`, `src/components/ui/ConfirmDialog.test.tsx`.

- [ ] **Step 1: Write failing tests** in `Dialog.test.tsx`

```tsx
it('a bottom sheet is capped on phones and on desktop', () => {
  render(<Dialog open onClose={() => {}} title="Add job" variant="sheet-bottom"><p>Body</p></Dialog>);
  expect(screen.getByRole('dialog')).toHaveClass('max-h-[92dvh]', 'sm:max-h-[90dvh]', 'flex', 'flex-col');
});
it('the body scrolls inside the dialog and leaves room for focus rings', () => {
  render(<Dialog open onClose={() => {}} title="Add job"><p>Body</p></Dialog>);
  expect(screen.getByTestId('dialog-body')).toHaveClass('min-h-0', 'flex-1', 'overflow-y-auto', 'overscroll-contain', 'p-1', '-m-1');
});
it('the close target is 44px on touch and 36px on desktop', () => {
  render(<Dialog open onClose={() => {}} title="Add job"><p>Body</p></Dialog>);
  expect(screen.getByRole('button', { name: /close/i })).toHaveClass('size-11', 'sm:size-9');
});
it('uses the overlay shadow and the container radius', () => {
  render(<Dialog open onClose={() => {}} title="Add job"><p>Body</p></Dialog>);
  const dialog = screen.getByRole('dialog');
  expect(dialog.className).toContain('shadow-[var(--shadow-overlay)]');
  expect(dialog).toHaveClass('rounded-lg');
  expect(dialog.className).not.toMatch(/shadow-2xl|rounded-2xl/);
});
```

Read `Dialog.tsx` for the real prop names; the body element gains `data-testid="dialog-body"`.

- [ ] **Step 2: Run** `npx vitest run src/components/ui/Dialog.test.tsx` — FAIL.
- [ ] **Step 3: Implement.** Header and footer are `shrink-0`; only the body scrolls. `ConfirmDialog` input: `h-10`, border `border-[var(--color-control-border)]`.
- [ ] **Step 4: Run** `npx vitest run src/components/ui` — PASS. Harness: `npm run visual -- capture --screen job-form --theme paper-gold --mode light,dark --width 320,375,568x320,1440 --report-only`; expected: no `dialog below viewport` in any of the eight shots (baseline: `+1218` at 320 and 375), and the footer button's box is inside the viewport.
- [ ] **Step 5: Commit** — `fix(ui): cap dialogs to the viewport with a scrolling body`

---

## Wave 4 — tables, KPIs, phone lists

### Task 2.9: Tables

**Files:** Modify `src/components/ui/table/cells.tsx:17-24`, `src/components/ui/ResponsiveTable.tsx:109,150-172,348-405`, `src/components/ui/Pagination.tsx`, `src/components/ui/table/RowActions.tsx:160`, `src/components/ui/table/RowButtons.tsx:4`, `src/app/globals.css`; Test `src/components/ui/table/cells.test.tsx` (new), `ResponsiveTable.test.tsx`, `src/components/ui/Pagination.test.tsx` (new).

**Interfaces:**
- `TruncCell`: when its text overflows it gets `tabIndex={0}` and shows the full text in a tooltip on hover and on keyboard focus (`role="tooltip"`, linked with `aria-describedby`); when it does not overflow it is not focusable. Under `(pointer: coarse)` it wraps instead (`[@media(pointer:coarse)]:whitespace-normal`). A cell given `nowrap` (IDs, plates) never truncates and never wraps.
- `ResponsiveTable` gains `cardPageSize?: number` — phone cards per page; default `50`, and `5` when `variant="nested"`. Below the cards: "Showing 1–5 of 23" and Previous / Next at 44px.
- `Pagination` gains `countCapped?: boolean` (total prints as `1,000+`) and `scrollTargetRef?: RefObject<HTMLElement | null>` (on page change the target scrolls to its top; `behavior: 'auto'` under reduced motion, else `'smooth'`).

- [ ] **Step 1: Write failing tests**

```tsx
// cells.test.tsx — jsdom has no layout: stub scrollWidth/clientWidth on the cell
it('an overflowing TruncCell is focusable and names its full text', () => { /* tabIndex 0; focus → getByRole('tooltip') has the full text */ });
it('a fitting TruncCell is not focusable', () => { /* no tabindex attribute */ });
it('an id cell never truncates or wraps', () => { /* has whitespace-nowrap, lacks truncate */ });

// ResponsiveTable.test.tsx
it('the sticky header is not clipped by its wrapper', () => { /* wrapper has overflow-x-clip overflow-y-visible, not overflow-hidden */ });
it('a failed load shows ErrorState with Retry and no table', () => { /* role alert + button Retry; queryByRole('table') null */ });
it('nested phone cards page at 5', () => { /* 23 rows → 5 cards, text "Showing 1–5 of 23"; Next → "Showing 6–10 of 23" */ });
it('board phone cards cap at 50', () => { /* 1,001 rows → 50 cards */ });
it('zero rows shows the empty state, one row shows no pager', () => {});

// Pagination.test.tsx
it('a capped total is stated honestly', () => { /* total 1000, countCapped → text contains "1,000+" */ });
it('disabled Previous is readable, not faded', () => { /* has bg-disabled-bg, className has no "opacity" */ });
it('changing page scrolls the table to its top', () => { /* scrollTargetRef.current.scrollIntoView called with { block: 'start', behavior: 'smooth' } */ });
```

- [ ] **Step 2: Run** `npx vitest run src/components/ui/table src/components/ui/ResponsiveTable.test.tsx src/components/ui/Pagination.test.tsx` — FAIL.
- [ ] **Step 3: Implement.** Also: `RowActions` menu `bg-surface-overlay`; `RowButtons` and `ExpandToggle` `rounded-md`; in `.dashboard-theme`: `table { font-variant-numeric: tabular-nums; }` and `tfoot :is(td, th) { white-space: nowrap; }`. Page level: the seven raw `<td … truncate>` cells (`grep -rn "<td[^>]*truncate" "src/app/(dashboard)" src/components`) move to `TruncCell`.
- [ ] **Step 4: Run** the same command — PASS. Harness: a list screen at 1440 has `stickyHeader: true`; at 375 no list page is taller than 12,000 px.
- [ ] **Step 5: Commit** — `fix(ui): honest tables — truncation, sticky header, bounded phone lists, capped totals`

### Task 2.10: KPI strips

**Files:** Modify `src/components/ui/StatCard.tsx:70-83`, `src/components/ui/stat/StatStrip.tsx:24`, `src/lib/format/number.ts`; Test `src/components/ui/stat/StatCard.test.tsx`, `src/lib/format/number.test.ts`.

**Interfaces:**
- Produces `fmtMoneyCompact(value: number | string | null | undefined, fallback = '—'): string` in `number.ts`: below 100,000 the same as `fmtMoney`; then `SGD 123.5k`, `SGD 2.45M`, `SGD 1.20B`.
- `StatCard` gains `money?: number | null`. With `money` set it shows `fmtMoney(money)`; when that text overflows the card (measured with `ResizeObserver`) it shows `fmtMoneyCompact(money)` inside a `<button aria-expanded>` whose accessible name is the exact amount; pressing it toggles the exact amount in place.
- Loading: a skeleton bar where the value goes; never "—" and never `0`. `StatStrip` sets `aria-busy="true"` while any item loads.

- [ ] **Step 1: Write failing tests**

```ts
// number.test.ts
expect(fmtMoneyCompact(99999.5)).toBe('SGD 99,999.50');
expect(fmtMoneyCompact(123456)).toBe('SGD 123.5k');
expect(fmtMoneyCompact(2450000)).toBe('SGD 2.45M');
expect(fmtMoneyCompact(1.2e9)).toBe('SGD 1.20B');
expect(fmtMoneyCompact(-2450000)).toBe('-SGD 2.45M');
expect(fmtMoneyCompact(null)).toBe('—');
```

```tsx
// StatCard.test.tsx
it('shows a skeleton, not a dash, while loading', () => { /* queryByText('—') null; a [data-skeleton] element present */ });
it('StatStrip is aria-busy while loading', () => {});
it('an overflowing money value compacts and reveals the exact amount on press', async () => {
  // stub scrollWidth > clientWidth; value 2450000
  // button name "SGD 2,450,000.00", text "SGD 2.45M"; click → text "SGD 2,450,000.00", aria-expanded true
});
```

- [ ] **Step 2: Run** `npx vitest run src/lib/format/number.test.ts src/components/ui/stat` — FAIL. (`fmtMoney` still prints `$` until Task 2.15; `fmtMoneyCompact` is written against the SGD shape now, and its sub-100,000 branch formats with the `SGD ` prefix itself.)
- [ ] **Step 3: Implement.** Selected `StatCard`: `border-ink ring-1 ring-ink` replaces the charcoal pair.
- [ ] **Step 4: Run** — PASS.
- [ ] **Step 5: Commit** — `fix(ui): KPI skeletons, aria-busy and compact money with the exact amount one press away`

---

## Wave 5 — headers, toolbars, navigation, touch

### Task 2.11: Page and record headers

**Files:** Modify `src/components/ui/PageHeader.tsx`, `src/components/ui/record/RecordHeader.tsx`, `src/components/ui/SaveBar.tsx:23,59,64`; Test `src/components/ui/Page.test.tsx`, `record/RecordHeader.test.tsx`, `SaveBar.test.tsx`, `record/record-guards.test.ts`.

**Interfaces:** `PageHeader` gains `count?: number` (rendered after the title as `fmtInt(count)` in caption style). `RecordHeader` gains `loading?: boolean` (a skeleton with the same block heights as the loaded header) and renders its record id inside `<span className="whitespace-nowrap">`.

- [ ] **Step 1: Write failing tests:** the `PageHeader` H1 has no `truncate` and has `break-words`; description is `text-sm`; `count={1500}` renders `1,500`; `RecordHeader loading` renders `[data-skeleton]` nodes and no title text; the id span has `whitespace-nowrap`; `SaveBar` has `bg-surface-raised` and its className matches neither `/\/\d+/` on the background nor `backdrop-blur`; Save and Discard are `size="md"`. In `record-guards.test.ts`: no `truncate` on a `PageHeader` H1.
- [ ] **Step 2: Run** `npx vitest run src/components/ui` — FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** — PASS. Harness: `--screen record` at 320 and 1440: `shift` ≤ 24 in both.
- [ ] **Step 5: Commit** — `fix(ui): wrapping titles, stable record headers, opaque save bar`

### Task 2.12: Toolbars and search

**Files:** Modify `src/components/ui/Page.tsx`, `src/app/globals.css`, `src/components/ui/SearchInput.tsx:19,29,47,72`, `src/components/ui/Select.tsx:327-328`; Test `src/components/ui/Page.test.tsx`, `src/components/ui/SearchInput.test.tsx` (new), `Select.test.tsx`.

**Interfaces:**
- `<Page>` root: `[container:list-page/inline-size]`. A toolbar is any element with `data-toolbar`; CSS in `globals.css`: `.dashboard-theme [data-toolbar] { display: flex; flex-wrap: wrap; gap: 0.5rem; align-items: center; }` and `@container list-page (max-width: 40rem) { [data-toolbar] > * { flex: 1 1 100%; } [data-toolbar] > [data-toolbar-search] { order: -1; } }`.
- `SearchInput`: default `inputSize="md"` (40px; `min-h-11 sm:min-h-10`), `min-w-[180px]`, root carries `data-toolbar-search`, clear button `size-11 sm:size-8`.
- `Select` gains `facet?: boolean`: its placeholder ("All statuses") renders in `text-ink`.

- [ ] **Step 1: Write failing tests** for each bullet (class and attribute assertions as above).
- [ ] **Step 2: Run** — FAIL.
- [ ] **Step 3: Implement.** Add `data-toolbar` to the filter row of the kit list layout and of the command-center `SearchToolbar`; pages that hand-roll a filter row get `data-toolbar` on it (find them with `grep -rn "SearchInput" "src/app/(dashboard)"`), and filter `Select`s there get `facet`.
- [ ] **Step 4: Run** `npx vitest run src/components/ui` — PASS. Harness: `--screen assistant-open --width 1024,1280,1440` (add 1280 to the accepted widths): `clipped: []` on all three.
- [ ] **Step 5: Commit** — `fix(ui): toolbars reflow to their own width; 40px search`

### Task 2.13: Top bar and sidebar

**Files:** Modify `src/components/layout/topbar/TopBar.tsx:60-64`, `src/components/layout/NavItems.tsx`, `NavItemLink.tsx:38`, `Sidebar.tsx:26`, `src/app/(dashboard)/settings/users/[id]/_components/UserDetailHeader.tsx:30-32`; Create `src/components/layout/topbar/breadcrumbs.ts`; Test `TopBar.test.tsx`, `NavItems.test.tsx`, `breadcrumbs.test.ts` (new).

**Interfaces:**
- Produces `breadcrumbsFor(pathname: string): { label: string; href?: string }[]` — the trail from `nav-config.ts`: section, page, and "Details" for a segment that is an id; the last crumb has no `href`.
- `TopBar` renders `<nav aria-label="Breadcrumb">` in a `[container-type:inline-size]` wrapper; under 28rem only the last crumb shows; on a detail route under `sm` a "Back" link to the parent crumb replaces the trail.

- [ ] **Step 1: Write failing tests:** `breadcrumbsFor('/settings/users/42')` → `[{label:'Settings',href:'/settings'},{label:'Users',href:'/settings/users'},{label:'Details'}]`; `breadcrumbsFor('/command-center')` → one crumb, no href; unknown path → `[{label:'FleetOps'}]`. `NavItems`: on a pathname change the group holding the active item opens, and stays collapsible afterwards; the `[aria-current="page"]` link gets `scrollIntoView({ block: 'nearest' })`. `NavItemLink`: active and inactive both `font-medium`. `Sidebar` nav has `min-h-0 overscroll-contain`. `UserDetailHeader`: no `<button>` inside an `<a>`.
- [ ] **Step 2: Run** `npx vitest run src/components/layout` — FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** — PASS.
- [ ] **Step 5: Commit** — `feat(layout): real breadcrumbs, active nav item always in view`

### Task 2.14: Touch targets

**Files:** Modify `src/app/globals.css`, `src/components/ui/Input.tsx:25-26`, `Select.tsx:50-51`, `MultiSelect.tsx`, `table/RowActions.tsx:38-39`, `ErrorState.tsx:48`, `ResponsiveTable.tsx:166`; Test `tests/design/polish-guards.test.ts`.

- [ ] **Step 1: Write the test:** `globals.css` contains, inside `@media (max-width: 767px), (pointer: coarse)`, a rule giving `.dashboard-theme :is(.dashboard-control, .dashboard-button, [data-toolbar] :is(button, a))` `min-block-size: 2.75rem`; a rule giving `.dashboard-theme :is([role="combobox"], .dashboard-control)` `font-size: 16px` at `max-width: 767px`; and `.dashboard-theme main { scroll-padding-bottom: calc(var(--floating-bubble-gap) + 4rem); }`.
- [ ] **Step 2: Run** — FAIL.
- [ ] **Step 3: Implement.** Kit sizes: `Input`/`Select` `md` get `min-h-11 sm:min-h-10`, `lg` padding `px-4`; `RowActions` row buttons `min-h-11 min-w-11 sm:h-8 sm:w-8 sm:min-h-8 sm:min-w-8`; Retry buttons `size="md"`.
- [ ] **Step 4: Run** `npx vitest run tests/design src/components/ui` — PASS. Harness at 375, every scene: the lead reads `targets` in each JSON; kit controls must be absent from it, and what remains is listed in the wave report by screen.
- [ ] **Step 5: Commit** — `fix(ui): 44px touch targets and 16px phone controls`

---

## Wave 6 — formatters

### Task 2.15: Formatter kit

**Files:** Modify `src/lib/format/number.ts:42-46`, `src/lib/utils.ts:6`, `src/lib/format/date.ts`, `src/lib/status/statusTone.ts:143`, `src/server/money.ts`, and the five `src/app/v/jobs/[id]/_components/**` files that import `fmtMoney`; Test `number.test.ts`, `date.test.ts`, `statusTone.test.ts`, `src/lib/utils.test.ts`.

**Interfaces:**
- `fmtMoney(value, fallback = '—')`: `SGD 1,234.56`; negative `-SGD 1,234.56`; a negative that rounds to zero `SGD 0.00`.
- Produces `fmtMoneyLegacy(value, fallback = '—')`: today's `fmtMoney` body, unchanged, for surfaces outside the dashboard.
- `formatCurrency` fallback `'—'`.
- Date formatters in `date.ts` return their fallback for a year ≤ 1900.
- `statusLabel('EmailOutbound')` → `'Email outbound'`.

- [ ] **Step 1: Write failing tests**

```ts
// number.test.ts
expect(fmtMoney(1234.5)).toBe('SGD 1,234.50');
expect(fmtMoney(-250.25)).toBe('-SGD 250.25');
expect(fmtMoney(-0.001)).toBe('SGD 0.00');
expect(fmtMoney(1e12)).toBe('SGD 1,000,000,000,000.00');
for (const junk of [null, undefined, '', '  ', 'abc', Number.NaN, Number.POSITIVE_INFINITY]) expect(fmtMoney(junk as never)).toBe('—');
expect(fmtMoney('1234.5')).toBe('SGD 1,234.50');
// legacy stays byte-identical
expect(fmtMoneyLegacy(1234.5)).toBe('$1,234.50');
expect(fmtMoneyLegacy(-250.25)).toBe('-$250.25');
```

```ts
// date.test.ts — for each exported formatter that takes a date
expect(fmtDate('1900-01-01')).toBe('—');
expect(fmtDate('1900-01-01T00:00:00.000Z')).toBe('—');
expect(fmtDate('1899-12-31')).toBe('—');
// statusTone.test.ts
expect(statusLabel('EmailOutbound')).toBe('Email outbound');
expect(statusLabel('IN_PROGRESS')).toBe('In progress');
```

- [ ] **Step 2: Run** `npx vitest run src/lib/format src/lib/status src/lib/utils.test.ts` — FAIL.
- [ ] **Step 3: Implement.** First add `fmtMoneyLegacy` and switch `src/server/money.ts` and the five `/v` files to it; run the whole suite (`npm test`) and confirm nothing outside the dashboard changed its expected strings. Then change `fmtMoney`. Dashboard tests that asserted `$1,234.50` are updated to `SGD 1,234.50`; a test under `src/app/v`, `src/app/m`, `src/app/q`, `src/app/r`, `src/app/j` or about a voucher, PDF or export that fails is a defect in this task, not a test to update.
- [ ] **Step 4: Run** `npm test` — PASS.
- [ ] **Step 5: Commit** — `feat(format): SGD money on the dashboard, sentinel dates and code labels`

### Task 2.16: Formatter sweep

**Files:** the 14 + 5 + 6 files of Rules R12 (`S$`, hand-rolled `$`, raw `toLocale*String`). Test: `tests/design/polish-guards.test.ts`.

- [ ] **Step 1: Write the guards**

```ts
describe('one money and date format', () => {
  it('no S$ and no hand-rolled dollar formatting', () => {
    expect(scanScope('dashboard', /S\$|`\$\$\{|['"]\$['"]\s*\+/, 'money')).toEqual([]);
  });
  it('dates go through lib/format/date', () => {
    expect(scanScope('dashboard', /\.toLocale(?:Date|Time)String\(/, 'date')).toEqual([]);
  });
});
```

- [ ] **Step 2: Run** — FAIL.
- [ ] **Step 3: Sweep.** Displayed amounts → `fmtMoney`. An input adornment that shows the currency beside a number field reads `SGD`. `src/lib/format/date.ts` itself and `TvMode.tsx:153` (kiosk clock) get `polish-allow:date <reason>`. Anything that feeds an export, a PDF or a print view is left alone and marked `polish-allow:money export`.
- [ ] **Step 4: Run** `npm test` — PASS.
- [ ] **Step 5: Commit** — `refactor(ui): route money and dates through the formatters`

---

## Wave 7 — errors and report order

### Task 2.17: Errors own their region; report order

**Files:** the 14 files of Rules R10.2, `src/app/(dashboard)/reports/_components/ReportDashboardBody.tsx:18-25`, `src/app/(dashboard)/reports/[key]/page.tsx:51-73`, `src/components/ui/ExportButton.tsx`. Test: the page or section test beside each file where one exists; `src/app/(dashboard)/reports/_components/ReportDashboardBody.test.tsx` (new); `src/components/ui/ExportButton.test.tsx`.

**Interfaces:** `ExportButton` gains `loadedCount?: number` and `totalCount?: number`. When both are given and `totalCount > loadedCount` its label reads `Export loaded 1,000 of 4,210` (numbers through `fmtInt`); otherwise the label is unchanged. What the export contains does not change.

- [ ] **Step 1: Write failing tests.** For `ReportDashboardBody`: on a failed query it renders `role="alert"` with a Retry button that calls `refetch`, sets `aria-busy` while loading, and renders no table. For each of the 14 list sections that has a test file: on a failed load, `queryByRole('table')` and the empty-state text are both absent and Retry is present. For `ExportButton`: `loadedCount={1000} totalCount={4210}` → name "Export loaded 1,000 of 4,210"; equal counts or no counts → today's name.
- [ ] **Step 2: Run** — FAIL.
- [ ] **Step 3: Implement.** Each section moves onto `QueryState` (loading → skeleton, error → `ErrorState` with `onRetry`, empty → `EmptyState`, else the table); the inline alert above the table goes. `reports/[key]/page.tsx` order: header, KPI strip, 16px gap, date range and filters, content.
- [ ] **Step 4: Run** `npm test` — PASS. Harness: `--screen error,empty,loading --theme paper-gold --mode light,dark --width 375,1440`: the error shot has zero `th` elements and a Retry button; the empty shot has no alert.
- [ ] **Step 5: Commit** — `fix(ui): a failed load replaces the table and offers Retry; KPIs before filters on reports`

---

### Task 2.18: Stage proof (lead)

- [ ] **Step 1:** Wave 7 proof as above.
- [ ] **Step 2:** Gates: `npm run lint`, `npx tsc --noEmit`, `npm test`, `npm run build`.
- [ ] **Step 3:** Full default-look capture into `$PROOF/stage2/final` (`--theme paper-gold`, both modes, six widths): no shot with page overflow that `wave0` did not have; no new axe finding; the Add job dialog fits at 320 and 375.
- [ ] **Step 4:** Palette spot-check: `--theme ruby-wine,deep-forest,midnight-navy --screen command-center,job-form,picker` in both modes at 375 and 1440: disabled text and the focus ring are legible on tinted canvases (the contrast test covers the default look only; the palettes are retired in stage 3).
- [ ] **Step 5:** Gemini 4 Neon (extra high) reviews the stage diff for: a control whose behaviour changed, a guard that can be satisfied without fixing the rule, a marker without a real reason.
- [ ] **Step 6:** Opus 5.5 updates `DESIGN_SYSTEM.md` (disabled and locked states, focus token, casing, dialog, table, money rules; and the radius line that still says 4/6 where the tokens are 6/8). Lead commits it: `docs: record the polish rules in DESIGN_SYSTEM`.
- [ ] **Step 7:** Report to the user: before/after sheets per wave, gate results, what the harness could not prove (real data volumes; real phones).
