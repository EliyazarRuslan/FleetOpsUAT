# CRM UI Polish Rules & FleetOps Target Audit

- **Source repo:** `/Users/eliyazar/.t3/scratch/2026-12-15-access-this-repo-https-github-6ccc5054/CRMAPP01V_DEV` (Vite + React + antd + Tailwind 3; audited `DESIGN_SYSTEM.md` and UI polish commits from 6 Nov 2026 to 13 Dec 2026)
- **Target repo:** `/Users/eliyazar/Documents/MX Project/FleetOps/fleetops-crm-polish` (Next 16 + React 19 + Tailwind 4, custom UI kit; scanned 1,357 dashboard TS/TSX files and 18 CSS files; excluded `src/components/mobile`, `src/components/runner`, `/m`, `/q`, `/r`, `/j`, `/v`)
- **Theme system scope:** Full-look theme architecture (recipes, picker, special themes) is covered separately; this report covers cross-cutting UI polish rules that apply to every look.

---

## Part 1 — Source Rule Catalogue

### 1. Disabled and read-only states

- **R1.1 — Neutral disabled contract, never opacity fade.** Disabled controls (buttons, primary included, checkboxes, radios, switches, segmented items, chips, command bar actions) use `--color-disabled-bg` (`--ds-surface-hover`) + `--color-disabled-text` (`--ds-text-disabled`), never accent fill and never `opacity < 1` or `disabled:opacity-*`.
  - **Exact numbers:** `opacity: 1`; disabled text ≥ **4.5:1** on disabled fill and every plain surface (`--ds-surface-hover`, `--ds-surface`, `--ds-bg-page`, `--ds-surface-subtle`, `--ds-surface-overlay`), strictly quieter than `--ds-text-tertiary` (≥ 5.25:1); disabled chrome actions ≥ **4.5:1** via `--ds-chrome-text-faint`; disabled switch handle uses `--color-disabled-text` (no 65% fade); pressed disabled toggles (`aria-pressed` / checked disabled `Radio.Button`) use `--ds-text-tertiary` on `--ds-surface-hover` (≥ 4.5:1).
  - **Source implementation:** `src/theme/antdTheme.ts` (`colorTextDisabled`, `colorBgContainerDisabled`, `Radio.buttonCheckedBgDisabled/ColorDisabled`), `src/styles/design-system.css:130–140`, `src/components/editorial/ActionBar.module.css` (`.button:disabled`, `.button[data-variant='primary']:disabled`), `src/index.css` (`html .ant-switch.ant-switch-disabled`, `.crm-detail-sticky-band`), `src/styles/toggle-group.css` (`.ant-segmented-item-disabled`). Commits `b600ef7c`, `65bb0a67`.
  - **Source guard:** `src/theme/themeTokens.test.ts:272–382,409–463` (static regex scan banning `disabled:opacity-*`, `aria-disabled:opacity-*`, CSS `:disabled { opacity: <1 }`, plus computed contrast assertions across all themes × light/dark) and `src/test/states/a11y.pw.ts:333–351` (runtime contrast floor).

- **R1.2 — Read-only and disabled form fields wear the `LockedField` shell with a visible right-edge lock.** Read-only inputs and disabled inputs/selects/pickers/native selects inside detail and admin forms keep full-contrast secondary/body text, warm muted fill, theme control radius, default cursor, no select chevron, and a 14px lock (or calculator) icon in a fixed right-edge slot (omitted inside narrow phone country-code pickers so `SG +65` does not clip).
  - **Exact numbers:** Field height `min-h-[40px]`; icon **14px** (`--ds-text-tertiary`, ≥ 5.25:1 light / ≥ 7:1 dark), `inset-inline-end: 12px`, `padding-inline-end: 34px` on disabled selects (`11px` inside phone country picker); multiline icon `margin-top: 3px` (first-line aligned); `-webkit-text-fill-color: var(--color-charcoal)` so disabled selects never wash out grey.
  - **Source implementation:** `src/components/common/LockedField.tsx:80–113`, `src/styles/design-system.css:228–237`, `src/index.css:4120–4175,4240–4250`. Commits `b600ef7c`, `4642ab22`, `c963155a`, `3e40058f`, `3f79be30`, `4e10362d`, `99267d01`.
  - **Source guard:** `src/architectureGuards.test.ts:503–516` (vertical alignment of links inside `LockedField`); `src/test/states/a11y.pw.ts` (contrast on contract/account detail forms).

---

### 2. Type and casing

- **R2.1 — One page-title tier and strict type scale (no `text-base`, no `text-2xl` non-H1).** Every list page, create page, record hero, and error page (403/404) uses one `<h1>` rule (`crm-page-title`), with fixed tiers for sections, body, table cells, and labels.
  - **Exact numbers:** Page title `22px/28px` weight `600` (`letter-spacing: normal`); section heading `16px/24px` weight `600`; body `14px/20px`; detail form inputs `15px`; table cell `13px/18px`; label/caption/table header/status badge `12px/16px` weight `500` (`600` on `th` and sidebar group labels); KPI hero `30px` (`text-3xl`), report KPI tile `24px–28px` (`1.5rem sm:1.75rem`). Floor `12px` for UI copy (`10px` only on cramped phone tab labels down to `44px` tabs).
  - **Source implementation:** `DESIGN_SYSTEM.md` §0, §4; `src/styles/design-system.css:74–85,93–110,245–258,288–293,323–327`; `src/index.css:4177–4179,4274–4281`. Commits `b600ef7c`, `c963155a`, `17d570a1`, `a302f8e6`.
  - **Source guard:** `scripts/design-lint.mjs:106–132` (`text-base` error, `text-2xl-usage` warning, `hard-coded-typography-px` warning); `src/architectureGuards.test.ts:285–288`.

- **R2.2 — Sentence case with normal tracking everywhere except tiny badges.** No `uppercase` or widened `letter-spacing` on labels, column headers, eyebrows, nav groups, tabs, role badges, or buttons; acronyms stay uppercase via an allowlist.
  - **Exact numbers:** `text-transform: none; letter-spacing: normal;` on `.crm-caption-text`, `.crm-surface-kicker`, `.crm-form-label`, `th`, `.ds-status`, `.crm-sidebar-section-label`.
  - **Source implementation:** `DESIGN_SYSTEM.md` §0; `src/styles/design-system.css:74–85,93–103,249,257,326–327`; `src/utils/sentenceCase.ts:1–21`. Commits `a302f8e6`, `23eefe5b`, `8d4db4e9`.
  - **Source guard:** `src/utils/sentenceCase.test.ts`; `src/components/common/statusTone.test.ts`.

- **R2.3 — Required asterisk immediately after label text.** Required marks sit after the label text, not before, so vertical label columns stay left-aligned.
  - **Exact numbers:** `2px` gap (`margin-inline: 2px 0`), max `4px` measured gap; `11px` weight `600`, colour `--ds-status-danger-text`; antd's hidden colon `::after` ordered after `::before` (`order: 1` vs `order: 2`).
  - **Source implementation:** `DESIGN_SYSTEM.md` §8; `src/index.css:4321–4337`. Commits `7c2c880a`, `15a9d337`.
  - **Source guard:** `src/test/states/settings.pw.ts:147–164,184–187` (asserts measured star gap ≤ `4px` in rendered modal forms); `src/theme/themeTokens.test.ts:438–440` (readable danger ink in Bloom).

---

### 3. Buttons and controls

- **R3.1 — Button height & family contract (flat primary, outlined secondary, uniform control heights).** Two families only (flat theme primary without gradient/glow/lift; outlined secondary visible at rest). Every single-line form control and toolbar control shares one height tier per role.
  - **Exact numbers:** Default `40px` (`--ds-btn-height`, also all form inputs, selects, date pickers, card-header Save buttons); record command bar `36px` (`--ds-btn-height-command`); touch/phone `44px` (`--ds-btn-height-touch`); desktop row actions `32px` (`44px` on mobile).
  - **Source implementation:** `DESIGN_SYSTEM.md` §3; `src/styles/design-system.css:129–154`; `src/index.css:4227–4264`; `src/constants/tableActionButtons.ts`. Commits `b600ef7c`, `c963155a`, `a302f8e6`, `34cf8d3b`, `355bfce5`, `007aa7a2`, `5927ee83`.
  - **Source guard:** `src/test/states/settings.pw.ts:131–140,180–183,205–207` (asserts every visible input/select/picker in editors is exactly `40px`); `src/test/states/phone.pw.ts:45–49` (search cluster and toolbar actions heights match within `1px`).

- **R3.2 — Consistent control radius across every boxed control.** Every boxed button, input, select, dropdown trigger, header/sidebar icon button, and locked shell uses `--ds-radius-control`; pills/round icon buttons are fully rounded; tile buttons (`≥ 64px` tall) use `--ds-radius-card`.
  - **Exact numbers:** `--ds-radius-control` per theme (`0 / 3 / 6 / 8px`); tolerance `±0.5px` in runtime test.
  - **Source implementation:** `DESIGN_SYSTEM.md` §3; `src/styles/design-system.css:40–44,141–145,265`; `src/index.css:4135,4172`. Commits `c963155a`, `3e40058f`, `7c2c880a`, `42986eec`.
  - **Source guard:** `src/test/states/radius.pw.ts:20–60` (checks every visible painted button across list, record, and report in 4 themes).

- **R3.3 — Outlined toggle groups, danger text buttons, and readable switches.** Selected segments use `--color-gold-soft` with body ink (never light tint near white or accent-on-white); danger text/link buttons use `--ds-status-danger-text` with `--ds-status-danger-bg` hover; off switches meet 3:1 edge contrast in light mode and both switch labels meet 4.5:1 on their track.
  - **Exact numbers:** Selected toggle contrast ≥ **4.5:1**; danger text button ≥ **4.5:1** on every surface; off switch track ≥ **3:1** vs page/card/hover in light mode; white handle ≥ **3:1** on off track; switch labels ≥ **4.5:1** on/off/hover.
  - **Source implementation:** `DESIGN_SYSTEM.md` §3, "Toggle group standard"; `src/styles/toggle-group.css`; `src/index.css` (switch & danger text button rules); `src/styles/design-system.css:198–204`. Commits `a302f8e6`, `65bb0a67`.
  - **Source guard:** `src/theme/themeTokens.test.ts:183–220,293–300,441–462`.

---

### 4. Focus and contrast

- **R4.1 — Visible 2px focus ring on every Tab stop, including clipped containers and dark chrome.** Every focusable control draws a 2px `--ds-focus` outline (`outline-offset: 2px`), switching to `--ds-chrome-focus` on dark chrome and an inset outline on sortable table headers / clipped cells; composite controls (search cluster, composer, toolbar selects) paint one ring on the outer control without double rings or shadow-reset leaks.
  - **Exact numbers:** `2px` outline, `2px` offset (inset on `th` / edge-clipped controls); focus ring ≥ **3:1** on surfaces and on chrome.
  - **Source implementation:** `src/styles/design-system.css:156–194`; `src/index.css` (sortable `th` inset outline, composer single ring). Commits `4642ab22`, `5548d843`, `5927ee83`.
  - **Source guard:** `src/test/states/a11y.pw.ts:372–432` (tabs through chrome + body across 8 themes × light/dark and asserts every Tab stop visibly changes computed style).

- **R4.2 — WCAG AA/AAA text & interactive contrast floors across all surfaces and modes.** No colour literals or uncompiled `/opacity` token leaks (which silently fall back to Tailwind default blue rings); placeholders and secondary text stay readable; avatars use inverse surface/ink pairs that never collide in dark mode.
  - **Exact numbers:** Primary text ≥ **7:1**, secondary ≥ **6:1**, tertiary ≥ **5.25:1**, link ≥ **5:1**, disabled ≥ **4.5:1**, status text on status bg ≥ **4.5:1**, chart series ≥ **3:1**, RAG text on white ≥ **4.5:1** (amber-700 `5.02:1`, red-700 `6.47:1`). Placeholders in detail forms use `--color-slate-600` (not faint tertiary).
  - **Source implementation:** `DESIGN_SYSTEM.md` §0, §14.3; `src/index.css:4283–4288`; `src/theme/themeRecipes.ts`. Commits `17d570a1`, `5548d843`, `65bb0a67`, `cfe4b1d0`.
  - **Source guard:** `scripts/design-lint.mjs` (`hex-outside-tokens`, `css-color-literal`, `tailwind-palette-class`, `brand-rgb-literal`); `src/theme/themeTokens.test.ts:76–88,222–302,384–407`; `src/test/states/a11y.pw.ts:270–365` (canvas-composited pixel contrast audit over every visible text node); `src/test/states/settings.pw.ts:35–128`.

---

### 5. Page and record headers

- **R5.1 — Record header holds its layout during loading (no jump) and keeps IDs + pills unbroken.** Record summary strip renders a same-shape loading skeleton (`aria-busy="true"`) and reserves toolbar/subtitle height; hero title column keeps a `min(30rem, 100%)` floor so ID + status pills stay on one row at 1280px; one-word record IDs use `white-space: nowrap` (never break at hyphens) while long names wrap (≤ 3 lines on compact tablets) or middle-ellipsise at 28 chars in breadcrumbs.
  - **Exact numbers:** Vertical shift on data arrival ≤ **24px** (measured `3.5px`); title column `minmax(min(30rem, 100%), 1fr)`; summary fact strip wraps at natural widths with `40px` gaps from tablet up, shows **4 facts** on phone with `"All N facts"` / `"Fewer facts"` disclosure; long emails insert `<wbr>` only after `@` and before `.`.
  - **Source implementation:** `src/components/common/ApprovalHeaderShell.tsx`, `src/components/common/RecordSummaryStrip.tsx:19–116`, `src/components/common/recordSummaryFormat.ts`, `src/index.css` (`.crm-approval-hero__main`, `.crm-approval-hero__title--id`). Commits `4642ab22`, `5da8d1ab`, `d43cafb8`, `0d1ca731`, `5927ee83`.
  - **Source guard:** `src/test/states/states.pw.ts:118–136` (asserts Details tab shifts ≤ 24px on load); `src/test/states/phone.pw.ts:52–69,139–163,303–353` (email break parts, 4-fact toggle, column edge alignment at 320/390/430px, title ≤ 3 lines at 768px).

- **R5.2 — No empty action bands, no double bleed, and opaque sticky action bars.** Omit the command/action band when a record has no actions (keep mounted when Save exists so first keystroke does not shift layout by 41px); detail tabs inside full-bleed containers zero out negative margin (`margin-inline: 0`); pinned/sticky create & action bars are 100% opaque.
  - **Source implementation:** `src/styles/design-system.css:816–832`; `src/components/common/DetailPinnedActionBar.tsx`; `src/pages/LeaseModelDetail.tsx`, `src/pages/ModelCodeDetail.tsx`. Commits `c963155a`, `cbc38ad2`, `bf10f4e4`, `5cd531a0`.
  - **Source guard:** `src/components/admin/settingsContract.test.ts:90–100`.

- **R5.3 — Page header count & copy discipline.** Title count renders muted inline (`Quotes · 9,845`, `14px` weight `500`, `tabular-nums`, no pill); header descriptions are ≤ 8 words, one clause, never restating the title or giving UI instructions.
  - **Source implementation:** `DESIGN_SYSTEM.md` §7a, §14.11; `src/styles/design-system.css:733–739`. Commits `07f38f50`, `5927ee83`.
  - **Source guard:** `src/components/admin/settingsContract.test.ts` (one `<PageHeader>`).

---

### 6. List toolbars and filters

- **R6.1 — Container-query toolbar reflow (never viewport-only) with readable filter placeholders.** Toolbars query their own page container (`container-name: list-page`) so an open sidebar or docked assistant triggers clean reflow instead of clipping buttons or placeholders; filter select placeholders ("All statuses", "All salesmen") render in body ink (`--color-slate-700`) so they read as active facet defaults, not disabled inputs; empty filter slots collapse (`:empty { display: none }`).
  - **Exact numbers:** `640–879px` flex-wrap (search 100%); `880–1179px` 2-row grid (search `max-width: 560px` + actions row 1, filters row 2 with `180px` selects); `1100–1179px` 1 row if only 1 filter (`flex: 1 0 23rem` search); `≥ 1180px` 1 row (`flex: 1 0 23rem` search, `160px` selects, `160px` view select); `≥ 1280px` `190px` selects (`170px` with 3+ filters); `≥ 1520px` grid `minmax(440px, 480px) minmax(min-content, 1fr) auto`; search query input floor ≥ `180px` at 768px; search placeholder falls back to field name when it does not fit.
  - **Source implementation:** `src/styles/design-system.css:517–731`; `src/index.css:909,929`; `src/components/common/ListKeyFieldSearch.tsx`. Commits `7c2c880a`, `0d1ca731`, `1c0a13f0`, `07f38f50`.
  - **Source guard:** `src/test/states/phone.pw.ts:30–50` (tablet search input ≥ 180px wide, no horizontal scroll, cluster height matches action height within 1px); `src/test/states/reports.pw.ts:30–41,67,73,77–103` (zero cut placeholders, phone filter checkboxes stay inside bar at 320px).

- **R6.2 — Honest export button labels and no duplicate icon/label export controls.** When data is capped, the export button states the loaded cap (`Export loaded N of M`); otherwise `Export · N rows`; when space is tight alongside view tabs, swap cleanly to the single icon-only export button (never show both at once).
  - **Source implementation:** `DESIGN_SYSTEM.md` §14.9; `src/styles/design-system.css:594–603,621–630`. Commits `23eefe5b`, `cbc38ad2`.
  - **Source guard:** `src/architectureGuards.test.ts:628–640`.

---

### 7. Tables (wrapping, widths, scrollbars, footers)

- **R7.1 — Primary IDs and names never clip blindly; truncated cells reveal full text on keyboard focus and wrap on touch.** Primary key columns wrap long names (`white-space: normal; overflow-wrap: anywhere`) and keep record IDs whole; secondary truncated cells attach a keyboard-accessible tooltip (`tabIndex={0}` + hover/focus trigger) ONLY when `scrollWidth > clientWidth` (via `ResizeObserver`); on coarse pointers (`@media (pointer: coarse)`), truncated cells wrap in place so touch users never lose text.
  - **Exact numbers:** `LIST_TABLE_PRIMARY_MIN_WIDTH = 256`; ref columns `184px`; expand column `48px`; fixed-column shadows hidden until `.ant-table-ping-left/right`.
  - **Source implementation:** `src/styles/design-system.css:741–795`; `src/components/admin/TruncatedCell.tsx:17–53`; `src/index.css:4316–4319`; `src/utils/listTablePagination.ts:49–67`. Commits `4642ab22`, `23eefe5b`, `7c2c880a`, `0d1ca731`, `cfe4b1d0`.
  - **Source guard:** `src/test/states/readableLabels.pw.ts:17–83` (asserts overflowing cells get `tabindex="0"` + tooltip on focus/hover, short cells stay `tabIndex = -1`, small phones show full names without overflow).

- **R7.2 — Single horizontal scrollbar, pinned headers without clipping, and no-empty scroll hint.** List tables use native page vertical scroll (`scroll.y = undefined`), pin their header via `sticky` with ancestor `overflow-x: clip; overflow-y: visible` (never `overflow: hidden`), keep a thin visible native horizontal scrollbar (`scrollbar-width: thin`), and hide any docked scrollbar pill once the table's own bottom scrollbar enters the viewport. Empty tables drop horizontal scroll hints and fit 100% width so the empty message centers on screen.
  - **Exact numbers:** `STICKY_DOCK_MIN_HEIGHT_PX = 34`; `LIST_TABLE_SCROLL_X = 'max-content'`.
  - **Source implementation:** `src/utils/listTablePagination.ts:32–47`; `src/hooks/useStickyTableHorizontalScroll.ts`; `src/components/common/ListTablePremiumShell.tsx`; `src/styles/design-system.css:461–476`; `src/index.css`. Commits `4642ab22`, `7e94a29b`, `ec53e563`, `5927ee83`.
  - **Source guard:** `src/architectureGuards.test.ts:267–283,664–697,712–719`.

- **R7.3 — Tabular numerals, aligned single-line totals footers, and honest pagination footers.** All tables use `font-variant-numeric: tabular-nums` (except alphanumeric primary ID links so hyphens/letters do not space out); money columns right-align headers AND cells; summary/totals rows stay on one line (`white-space: nowrap`) using the body's fixed colgroup; pagination scrolls back to table top on page change (respecting reduced motion), hides on single page for admin lists (`25` rows / `50` logs), and reports server totals honestly when capped (`1–25 of 1,000 loaded · 1,000+ total`).
  - **Exact numbers:** Row density `36px` (compact) / `44px` (comfortable); `LIST_SPIN_DELAY_MS = 180` for refetch overlays.
  - **Source implementation:** `src/styles/design-system.css:60–68,742–748,756–761,800–813`; `src/utils/listTablePagination.ts:81–238`. Commits `ae400a78`, `ec53e563`, `cbc38ad2`, `3850e0f5`.
  - **Source guard:** `src/architectureGuards.test.ts:642–662`.

- **R7.4 — Decision value repeated under primary key when its column is off-screen on tablet/phone.** Below container widths where a decision column (status, total, expiry) falls past the right edge, repeat it compactly under the record ID with `aria-hidden="true"` so users read key + decision without panning while screen readers read the real cell once.
  - **Source implementation:** `src/components/common/ListKeyDecisionLine.tsx:16–53`; `src/styles/design-system.css:357–385,499–515`. Commit `5927ee83`.
  - **Source guard:** `src/test/states/phone.pw.ts` / `ar-aging.pw.ts`.

---

### 8. KPI and stat strips

- **R8.1 — One KPI strip per page, columns match card count, KPIs before filters with 16px rhythm.** Never stack two KPI rows; desktop grid column count equals tile count (no empty quarter); on phone an odd final tile spans full width (`1 / -1`); report block order is always Header → KPI strip → `16px` gap → Filter bar → Chart/Table.
  - **Exact numbers:** `16px` between KPI strip bottom and filter labels; report tile value `1.5rem sm:1.75rem font-bold tabular-nums`; dashboard hero `text-3xl` (`30px`).
  - **Source implementation:** `DESIGN_SYSTEM.md` §14.1–14.2; `src/pages/reports/ReportStatStrip.tsx`; `src/pages/reports/reportContract.tsx`. Commits `8803095d`, `2cd03616`, `15a9d337`, `0d1ca731`.
  - **Source guard:** `src/pages/reports/reportContract.test.ts:33–66` (block order + shared contract); `src/test/states/reports.pw.ts:22–75` (asserts `cards === columns` and `gap === 16`).

- **R8.2 — Skeleton on load (never false `0`), overflow-driven money compaction with exact-amount disclosure, and accessible metric definitions.** Loading KPI tiles render skeletons (never `0`); KPI money compacts only when ≥ `100,000` AND it overflows the tile (or compact mode requested), keeping exact amount in tooltip, for screen readers, and via keyboard/tap disclosure on phone; metric definitions open on hover/focus, close on `Escape`, and show inline inside phone tiles; never nest focusable elements inside a clickable tile `<button>`.
  - **Exact numbers:** Compaction floor `SGD 100,000`; `compactReportMoney` preserves `+`/`−` sign and `/mo` suffix.
  - **Source implementation:** `DESIGN_SYSTEM.md` §14.2, §14.8; `src/pages/reports/reportMoney.ts:12–21`; `src/pages/reports/ReportStatStrip.tsx`; `src/styles/design-system.css:478–496`. Commits `7e94a29b`, `23eefe5b`, `ae400a78`, `41ac76b8`, `5927ee83`.
  - **Source guard:** `src/pages/reports/reportContract.test.ts:68–75`; `src/test/states/a11y.pw.ts:478–495` (keyboard Enter toggles `aria-expanded` exact-money disclosure).

---

### 9. Dialogs and drawers

- **R9.1 — Viewport-clamped dialogs with sticky header/footer, scrollable body, and focus-ring room.** Modals never exceed the viewport; header and footer remain pinned (`flex-shrink: 0`) while only the body scrolls (`flex: 1 1 auto; min-height: 0; overflow-y: auto; overscroll-behavior: contain`); body reserves `4px` inline padding room so control focus outlines do not clip inside the scrollport.
  - **Exact numbers:** Standard modal `max-height: calc(100dvh - 148px)`; centered modal `max-height: calc(100dvh - 48px)`; close button `34px–36px` desktop (`44px` touch), header reserves `padding-inline-end: 32px`; `4px` inline margin/padding compensation for focus rings.
  - **Source implementation:** `DESIGN_SYSTEM.md` (Pixel/confirm dialog note); `src/index.css:9805–9832`. Commits `4642ab22`, `09a94b3b`, `c2b4ffca`.
  - **Source guard:** `src/test/states/phone.pw.ts:8–28` (lock dialog reachable on `568×320` landscape phone and at `24px` root font size); `src/test/states/settings.pw.ts:170–211`.

- **R9.2 — One editor template for settings/admin modals and drawers.** Shared title block, one right-aligned footer (`Cancel` then primary, destructive far left) or `footer={null}`, `40px` fields with `16px` vertical rhythm, and section headers whenever a form exceeds 8 labelled fields.
  - **Exact numbers:** `> 8` labelled fields → grouped sections; `40px` single-line fields; `16px` rhythm.
  - **Source implementation:** `DESIGN_SYSTEM.md` §7a; `src/components/admin/SettingsEditor.tsx`. Commit `007aa7a2`.
  - **Source guard:** `src/components/admin/settingsContract.test.ts:113–146`; `src/test/states/settings.pw.ts:166–212`.

---

### 10. Empty, loading and error states

- **R10.1 — Load errors own their region and always offer Retry.** When a list or record fails to load, the error card (`DataLoadError`) replaces the table/cards/board (and hides column headers, "No items yet" empty states, and unavailable record toolbars), keeping search usable and exposing a working `Retry` button; background polls never clear foreground loading indicators.
  - **Source implementation:** `src/components/common/DataLoadError.tsx:22–37`; `src/components/common/ResultState.tsx`. Commits `4642ab22`, `4e10362d`, `f220bb34`, `bada1750`.
  - **Source guard:** `src/test/states/states.pw.ts:28–44,69–83,105–115` (asserts 0 column headers and 0 empty-state text during list error, 0 record toolbars during record error, full recovery after Retry); `src/architectureGuards.test.ts:531–560`.

- **R10.2 — Explicit `aria-busy` while loading and one honest empty-state formula.** Loading views set `aria-busy="true"` (and `role="status"` on loading skeletons) without showing premature empty states; empty states distinguish filtered-empty vs no-data-yet, carry one headline + one cause sentence + at most one CTA (never two CTAs, never internal/dev terms).
  - **Exact numbers:** Standard empty state `py-12 text-center`, `40px` (`size-10`) icon disc, `14px` (`text-sm`) headline + cause; related-record tab panels only show empty copy when `data-record-lineage-state="empty"` (never while loading/error).
  - **Source implementation:** `DESIGN_SYSTEM.md` §14.7, §14.11; `src/styles/design-system.css:859–870`. Commits `a302f8e6`, `5548d843`, `f220bb34`, `cbc38ad2`.
  - **Source guard:** `src/test/states/states.pw.ts:10–26,50–67,87–103`.

---

### 11. Phone and touch

- **R11.1 — Minimum 44px touch targets, global `touch-action: manipulation`, and 16px phone inputs (no iOS zoom).** Interactive controls on `< 768px` or `(pointer: coarse)` meet `44px` minimum block size (header links, dock actions, record toolbar on touch tablets, simple pagination buttons, row action triggers, Activity toggles); `touch-action: manipulation` prevents 300ms double-tap zoom; phone text inputs/composers stay ≥ `16px` so iOS Safari does not zoom on focus.
  - **Exact numbers:** Touch target ≥ **44px** (`min-block-size: 44px`); iOS zoom floor **16px** below `640px` / `768px`; focused fields clear fixed bottom chrome via `scroll-padding-bottom: calc(var(--mobile-tab-bar-height) + 0.75rem)` (plus `+ 2.75rem` when record actions wrap).
  - **Source implementation:** `DESIGN_SYSTEM.md` §10; `src/index.css:19,707–712,933–934,1121,1411–1417`; `src/styles/design-system.css:425–458`. Commits `4642ab22`, `a302f8e6`, `5927ee83`.
  - **Source guard:** `src/test/states/phone.pw.ts:119–133,184–185` (asserts bottom controls ≥ 44px wide / ≥ 40px tall, pager buttons ≥ 44px, zero horizontal overflow).

- **R11.2 — Bounded phone lists and paged/collapsible related cards.** Long lists and nested related lists never render hundreds of stacked cards into a 100,000px phone page: dashboard lists and boards cap rendered items (50 rows / cards), related lists start collapsed on phone (header + count) and page at **5 cards/page** even when desktop does not paginate, and multi-column sub-grids switch to cards when narrow (`cardsBelowWidth={560}`).
  - **Exact numbers:** Board/dashboard cap `50`; phone related-list page size `5`; phone page height target `< 6,000px` collapsed / `< 12,000px` with 2 lists open; `cardsBelowWidth = 560px`; single phone bottom bar `≤ 56px` (`≤ 57px` measured).
  - **Source implementation:** `DESIGN_SYSTEM.md` §8, §10; `src/components/common/SubGrid.tsx`; `src/components/layout/MobileTabBar.tsx`; `src/pages/dashboard/DashboardContractsExpiringView.tsx`. Commits `4642ab22`, `a9e1c20e`, `7c2c880a`, `5927ee83`.
  - **Source guard:** `src/architectureGuards.test.ts:41–48` (no `SubGrid` may set `paginateMobileCards={false}`); `src/test/states/phone.pw.ts:110–301`.

---

### 12. Formatters (money, dates, enums)

- **R12.1 — One money pipeline: `SGD 1,234.56`, no `S$`, no negative zero, true minus/danger for negatives.** Always `Intl.NumberFormat('en-SG')`; no `S$` in UI; negative numbers that round to `0.00` print unsigned (`SGD 0.00`, never `-SGD 0.00`); negative amounts use `-SGD` or `−` (U+2212) plus `--ds-negative-text` (never colour-alone); missing/invalid values render `—` (em dash).
  - **Exact numbers:** 2 decimal places (`formatCurrency`), 0 decimals (`formatCurrencyWhole`), compact (`≥ 10k` `k`, `≥ 1M` `M`, `≥ 1B` `B` in `formatCurrencyCompact`; KPI compaction floor `100k` in `compactReportMoney`).
  - **Source implementation:** `DESIGN_SYSTEM.md` §0, §14.5; `src/utils/currencyFormat.ts:1–120`; `src/pages/reports/reportMoney.ts`. Commits `c963155a`, `8803095d`.
  - **Source guard:** `src/utils/currencyFormat.test.ts`; `src/architectureGuards.test.ts:642–662`.

- **R12.2 — One Singapore-time date formatter, `Sep` (not `Sept`), sentinel dates treated as empty.** All dates render in `Asia/Singapore` as `09 Oct 2026` / `09 Oct 2026, 15:40` (with ` SGT` on logs), normalizing `en-SG`'s `Sept` → `Sep`, preserving date-only calendar dates, and replacing sentinel dates (`1900-01-01`) or blanks with `—`.
  - **Source implementation:** `DESIGN_SYSTEM.md` §0; `src/utils/dateTime.ts:6–41`; `src/pages/reports/faRegisterPresentation.ts`. Commits `c963155a`, `78d3bf0c`, `b17e984a`, `2ba47247`.
  - **Source guard:** `src/utils/dateTime.test.ts`; `src/pages/reports/FaRegisterReport.test.tsx`.

- **R12.3 — Humanized enums, system actors, and placeholder phone numbers.** Never display raw PascalCase/snake_case/SCREAMING_CASE codes (`EmailOutbound`, `LEASE_EXTEND`, `Pndrev`), service-account logins, or placeholder phones (`0`, `-`, `N/A`); split camelCase & underscores into sentence case while keeping allowlisted acronyms, and map system/seed accounts to `System` without initials avatars.
  - **Source implementation:** `src/components/common/statusTone.ts:69–114`; `src/utils/displayValues.ts:10–65`. Commits `c963155a`, `3e40058f`, `8d4db4e9`.
  - **Source guard:** `src/components/common/statusTone.test.ts`; `src/utils/displayValues.test.ts`.

---

### 13. Navigation (Back, breadcrumbs, sidebar)

- **R13.1 — One Back control per record page, preserving return filters.** Desktop record pages show one Back control (in the toolbar by default, or hero only when no toolbar Back exists) via `recordBackAction`, returning to the filtered list (`Back to Quotes: Pending approval`); phone record pages use the top bar's single back link (`‹ Accounts`) and hide duplicate toolbar Back buttons.
  - **Source implementation:** `DESIGN_SYSTEM.md` §10; `src/navigation/recordReturn.ts:134–161`; `src/components/layout/AppHeader.tsx`. Commits `4e10362d`, `7c2c880a`, `cbc38ad2`, `3850e0f5`.
  - **Source guard:** `src/test/states/phone.pw.ts:135–136` (top-bar Back visible, bottom-bar Back hidden).

- **R13.2 — Container-aware breadcrumbs and header search.** Top header uses a container query (`container: app-header`) so at ~1280px with sidebar open: user name hides (avatar + `aria-label` stay), global search keeps its `15rem` (`240px`) minimum with concise `"Search records…"`, Home crumb drops to icon-only below `1100px` header width, parent crumbs shrink first (`flex: 0 10 auto; min-width: 3.5rem`, except short crumbs like "Admin"), and current crumb keeps IDs in full while middle-ellipsising long names at 28 characters.
  - **Exact numbers:** Search `min-width: 15rem` (`240px`); header collapse `@container app-header (max-width: 68rem)`; Home icon-only `< 1100px`; middle-ellipsis at `28` chars; parent crumb cap `14rem`.
  - **Source implementation:** `src/styles/design-system.css:879–888`; `src/index.css:4649–4820`; `src/components/layout/AppHeader.tsx`. Commits `4642ab22`, `7e94a29b`, `39e4e4cd`, `65ca6e7d`, `23eefe5b`, `424abad4`, `f4d36aee`, `d43cafb8`.
  - **Source guard:** `src/components/layout/AppHeader.search.test.tsx`.

- **R13.3 — Sidebar scrolls active item into view, allows collapsing the active section, and keeps scroll ancestors bounded.** On route change, sidebar auto-opens the active section in `useLayoutEffect` (first paint) and calls `scrollIntoView({ block: 'nearest' })` on `[aria-current="page"]`; clicking Collapse on the active section actually collapses it; scroll wrapper keeps `min-h-0 flex-1 basis-0 overflow-y-auto overscroll-contain touch-pan-y`; active row uses same font weight (`500`) as inactive rows so labels never reflow/clip, with a `3px` accent rail.
  - **Exact numbers:** Sidebar item `min-height: 36px` (`44px` touch), `3px` rail, `font-weight: 500` active & inactive.
  - **Source implementation:** `DESIGN_SYSTEM.md` §10; `src/components/layout/Sidebar.tsx`; `src/styles/design-system.css:260–311`. Commits `3e40058f`, `cbc38ad2`.
  - **Source guard:** Not found (no dedicated unit test for `scrollIntoView`; scroll ancestors documented in `DESIGN_SYSTEM.md` §10).

---

### 14. First paint and motion

- **R14.1 — Synchronous pre-paint theme bootstrap and zero-flash light/dark mode swap.** A synchronous inline `<script>` in `<head>` (CSP SHA-256 pinned) sets `data-theme`, `data-mode`, `data-chrome`, and `color-scheme` on `<html>` before first paint; switching light ↔ dark sets `html[data-theme-swapping]` for two animation frames (`transition: none !important`) so surfaces and text flip in the exact same frame instead of flashing unreadable mid-transition colours.
  - **Exact numbers:** `2` frames (`requestAnimationFrame(() => requestAnimationFrame(clear))`) of `transition: none !important` on mode switch.
  - **Source implementation:** `index.html:18–76`; `src/theme/themeContext.ts:167–183`; `src/index.css:26–32`. Commits `c2b4ffca`, `5927ee83`.
  - **Source guard:** `src/architectureGuards.test.ts:109–155` (verifies pre-paint script stays aligned with theme recipes and server CSP hash).

- **R14.2 — Global `prefers-reduced-motion: reduce` safety and hover-gated motion.** Global reduced-motion rule disables BOTH animations (`animation-duration: 0.01ms !important; animation-iteration-count: 1 !important`) AND transitions (`transition-duration: 0s !important` — strictly `0s`, not `0.01ms`, so popup positioning never measures stale off-screen coordinates) plus `scroll-behavior: auto !important`; all decorative hover/entrance animations live inside `@media (prefers-reduced-motion: no-preference)` (and `and (hover: hover)` for hover effects so phone taps never stick).
  - **Source implementation:** `DESIGN_SYSTEM.md` §0; `src/index.css:34–50`; `src/motion-polish.css:46–86,122–135,159–198,229–261`. Commit `6a2d4015`.
  - **Source guard:** `src/test/states/a11y.pw.ts:263` runs under `reducedMotion: 'reduce'`; no dedicated CSS AST test found.

---

## Part 2 — FleetOps Target Audit

| # | Rule | Status | Summary of Target Gap |
|---|---|---|---|
| R1.1 | Neutral disabled contract, no opacity fade | **Not** | `disabled:opacity-*` in 64 files (74 hits), CSS `opacity: 0.5` in `globals.css`, `disabled:text-neutral-300/400` in `Button`/`Select`/`controlStyles`/`RowActions` (~1.5–2.5:1) |
| R1.2 | Read-only / disabled fields wear locked shell + lock icon | **Not** | `Input`/`Textarea`/`Select`/`RecordField` have no lock icon, disabled `Select` keeps chevron + `neutral-400` text, `RecordField` box is `36px` (`min-h-9`) vs `40px` |
| R2.1 | One page-title tier & strict type scale | **Partly** | `PageHeader` uses `page-title` (22/28), 3 non-PageHeader H1s drift (`text-xl`/`text-2xl`), `RecordHeader` dialog uses `text-3xl`, `PageHeader` description uses `text-base` |
| R2.2 | Sentence case, normal tracking (no uppercase labels) | **Partly** | `.dashboard-theme` neutralizes `.label-th`/`.label-eyebrow`, BUT `flat/primitives.css:75` re-enables `uppercase` on `.section-title` and 32 TSX files (42 true hits) hardcode `uppercase` + `tracking-*` |
| R2.3 | Required asterisk immediately after label text | **Meets** | `src/components/ui/form/FieldLabel.tsx:22–37` puts `*` in `--status-danger-fg` `ml-0.5` (`2px`) after label text |
| R3.1 | Button/control height contract (40 default / 36 bar / 44 touch) | **Partly** | `Button md` is `44px sm:40px`, `Input`/`Select md` are `40px` (not `44px` on touch); `SearchInput` defaults to `sm` (`32px`), `ErrorState`/`SaveBar`/`RowActions`/`ExportButton sm` use `28–32px` |
| R3.2 | Consistent control radius (`--radius-control`) | **Partly** | Most kit controls use `rounded-md` (6px), but `RowButtons`/`ResponsiveTable` use bare `rounded`, `Dialog` uses legacy `rounded-2xl`, and no runtime radius gate exists |
| R3.3 | Toggle groups, danger buttons, readable switches | **Partly** | `Button` danger/warning use `--status-*-fg`/`-bg` (meets ≥ 4.5:1); `SegmentedControl` fades when disabled; no shared switch contrast guard |
| R4.1 | Visible 2px focus ring everywhere (≥ 3:1) | **Partly** | `Button.tsx:170` uses `ring-[var(--color-primary)]` (2.03:1 on white) + hardcoded `ring-offset-white`; `Select`/`MultiSelect` use 30% primary ring; 25 page files do the same; `ResponsiveTable` `th` focus clipped |
| R4.2 | WCAG AA/AAA text contrast across all surfaces | **Partly** | `tests/design/color-contrast.test.ts` + `dark-mode-guards.test.ts` are strong, BUT `text-neutral-400` (`#94A3B8`, **2.56:1 on white**) is used on visible text in **128 files (237 hits)** and placeholders in **14 files** |
| R5.1 | Record header: no load jump, unbroken IDs, email breaks | **Not** | `RecordHeader` used in only 1 file; no loading skeleton; `PageHeader` uses `truncate` on `<h1>` & description; `RecordField` lacks email `<wbr>` breaking |
| R5.2 | No empty bands, no double bleed, opaque sticky bars | **Partly** | `SaveBar.tsx:23` is translucent (`bg-surface-raised/85 backdrop-blur`); flat layout handles edge-to-edge cleanly |
| R5.3 | Header count & copy discipline | **Partly** | `PageHeader` omits eyebrows (meets), but lacks a standard count slot; 22 files still use `label-eyebrow`/`label-section` |
| R6.1 | Container-query list toolbars & readable filter placeholders | **Not** | No `container-name: list-page` toolbar pattern; `Select` placeholder is `text-neutral-400` (2.56:1), not body ink; `SearchInput` defaults `32px` with `24px` clear button |
| R6.2 | Honest export button labels & no duplicates | **Partly** | `ExportButton.tsx` states scope and disables on `rowCount === 0`, but uses `disabled:opacity-50` and has no `"Export loaded N of M"` capped-row copy |
| R7.1 | Primary IDs wrap/unclipped, keyboard `TruncCell`, touch wrap | **Partly** | `PlateCell`/`RefCell` keep IDs whole (meets); `TruncCell.tsx:17–24` uses native `title` only (no keyboard focus, no overflow detection, no touch wrap) |
| R7.2 | Single scrollbar, unclipped sticky thead, empty table fit | **Partly** | `ResponsiveTable.tsx:405` puts `overflow-hidden` around `<thead className="sticky top-0">` (breaks sticky scrolling!); only 4 files use `ResponsiveTable` vs 94 raw `<table>` files; no docked horizontal scrollbar |
| R7.3 | Tabular numerals, aligned `<tfoot>`, honest pagination | **Partly** | `Pagination.tsx` hides on 1 page and formats ranges (meets), but uses `disabled:opacity-40`, does not scroll table into view on page change, and has no capped-total copy; `<tfoot>` in 3 files lacks `whitespace-nowrap` |
| R7.4 | Decision value repeated under key on tablet/phone | **Not** | No `ListKeyDecision` equivalent exists |
| R8.1 | One KPI strip, columns = cards, KPIs before filters + 16px gap | **Partly** | `StatStrip` uses `auto-fit` (good), flat CSS spans odd last card on phone (meets); `reports/[key]/page.tsx` renders `DateRangeBar` BEFORE `StatStrip` |
| R8.2 | KPI skeleton on load, overflow money compaction, Escape/phone defs | **Not** | `StatCard.tsx:70–71` renders `—` in `text-neutral-300` (1.48:1) on load instead of skeleton; no `aria-busy` on `StatStrip`; no overflow money compaction or exact-value disclosure |
| R9.1 | Viewport-clamped dialogs, sticky chrome, scroll body, 36/44px close | **Partly** | `Dialog.tsx` clamps desktop (`max-h-[90dvh]`), BUT `sheet-bottom` (default for `Modal`) has **no `max-h` below 640px**, body lacks `min-h-0` & `overscroll-contain` & `4px` focus room, and close button is `28×28px` |
| R9.2 | One settings editor template + contract test | **Partly** | `Modal` + `ModalFooter` exist and are clean, but no section-grouping threshold (> 8 fields) and no contract test |
| R10.1 | Load errors own region + Retry | **Partly** | `QueryState` (9 files) and `ResponsiveTable` (4 files) replace content on error, BUT 15 files render `ErrorInlineAlert`/`role="alert"` above tables (e.g. `customer-bills/page.tsx` shows error + empty state together) and `ReportDashboardBody.tsx:18–25` has no Retry |
| R10.2 | `aria-busy` on load + single empty-state formula | **Partly** | `EmptyState` is well adopted (129 files) and `aria-busy` appears in 33 files, but `StatStrip`, `ReportDashboardBody`, and several list pages omit `aria-busy` |
| R11.1 | 44px touch targets, `touch-action: manipulation`, 16px phone inputs | **Partly** | `globals.css:1110` sets `16px !important` on `input, select, textarea` ≤ 767px (meets for native inputs, NOT `Select` `<button>` triggers); `touch-action: manipulation` is NOT global; `scroll-padding-bottom` missing; many `24–36px` mobile buttons |
| R11.2 | Bounded phone lists & 5-card paged related lists | **Not** | `ResponsiveTable` renders all `data.map` cards on mobile without built-in 5-card paging; no architecture guard against unbounded mobile lists |
| R12.1 | Money formatter: `SGD`, no `S$`, no `-SGD 0.00` | **Not** | `lib/format/number.ts:45` outputs `$` (not `SGD `) and has the `-$0.00` negative-zero bug; `lib/utils.ts:6` falls back to `'-'` not `'—'`; 14 files use `S$` (21 hits) and 9 files hand-format `$` |
| R12.2 | Date formatter: SGT, `Sep`, sentinel guard | **Partly** | `lib/format/date.ts` is strong (SGT, `Sep`, calendar dates), but has no `1900-01-01` sentinel guard and 6 files still call raw `toLocaleDateString`/`toLocaleTimeString` |
| R12.3 | Humanized enums & system actors | **Partly** | `lib/status/statusTone.ts` handles `snake_case` + acronyms + overrides, but does NOT split `camelCase` (`EmailOutbound`); `lib/format/person.ts` handles emails/codes/`system` (meets) |
| R13.1 | One Back control per detail page, preserving filters | **Partly** | No duplicate Back buttons found, but no shared `recordBackAction` filter-preserving return chain, no phone top-bar Back link, and `UserDetailHeader.tsx:30–32` nests `<Button>` inside `<Link>` |
| R13.2 | Container-aware breadcrumbs & search | **Not** | `TopBar.tsx:60–64` renders static `FleetOps / {title}` (non-interactive, no parent trail, `shrink-0`, hidden `< md`); no `@container` header layout |
| R13.3 | Sidebar scroll active into view & auto-open | **Partly** | `NavItems.tsx` lets users collapse the active section (meets), BUT does not auto-open the active section on route change, does not scroll `[aria-current="page"]` into view, and active label flips to `font-semibold` |
| R14.1 | Pre-paint theme script + zero-flash mode swap | **Not** | `app/layout.tsx` has no synchronous pre-paint script (`useCachedThemeMode` runs post-hydration in `useLayoutEffect`); `lib/theme/dom.ts:applyMode` has no `data-theme-swapping` transition suppressor |
| R14.2 | Global `prefers-reduced-motion: reduce` + hover gating | **Partly** | `globals.css:514` only zeroes `transition-duration` inside `.dashboard-theme`, leaving `.animate-fade-in`, `.animate-scale-in`, `.animate-slide-up`, `.toast-enter`, `.pulse-dot`, `.skeleton` animating under reduced motion |

---

### Detailed Audit Breakdown (Shared Kit First, Then Page-Level Offenders)

#### R1.1 — Disabled controls (`opacity` fade & `< 4.5:1` disabled ink)
- **Shared kit / CSS to fix first (8 files):**
  1. `src/app/globals.css:554` (`.cc-btn:disabled { opacity: 0.5 }`), `:1102–1106` (`.state-disabled { opacity: 0.5 }`) — add canonical `--color-disabled-bg` and `--color-disabled-fg` tokens (≥ 4.5:1 on both light and dark surfaces, quieter than `--color-neutral-500`) in `globals.css` and `dark.css`.
  2. `src/components/ui/Button.tsx:74,84,94,103,111,116` — `disabled:text-neutral-400` (`#94A3B8` on `#E8E0D8`/`#F5F0EB`/`#FFFFFF` = **1.98–2.56:1**).
  3. `src/components/ui/Select.tsx:320` — `disabled:text-neutral-400`.
  4. `src/components/ui/form/controlStyles.ts:6` — `disabled:text-neutral-400`.
  5. `src/components/ui/table/RowActions.tsx:34,89` — `disabled:opacity-50` and `disabled:text-neutral-300` (`#CBD5E1` on white = **1.48:1**).
  6. `src/components/ui/Pagination.tsx:89,99` — `disabled:opacity-40`.
  7. `src/components/ui/ExportButton.tsx:26` — `disabled:opacity-50 aria-disabled:opacity-50`.
  8. `src/components/ui/MultiSelect.tsx:187` — `disabled:opacity-40`.
  9. Also in shared UI: `src/components/ui/PhotoUpload.tsx:173`, `src/components/ui/case/CaseHistory.tsx:65`.
- **Page-level true offenders — `disabled:opacity-*` (58 non-kit files, 66 hits):**
  - `src/app/(dashboard)/command-center/_components/`: `CalendarView.tsx:168`, `JobDetailPanel.tsx:48`, `RemoveReplacementButton.tsx:50`, `SearchToolbar.tsx:96`, `SlotCapacityControl.tsx:157,168,199`, `SlotPanelFallback.tsx:34`, `WorkshopScopeEditor.tsx:334,438`, `assign-replacement/AssignParts.tsx:208`, `create-job/JobDetailsSection.tsx:111`, `early-jobs/EarlyJobToggle.tsx:81`
  - `src/app/(dashboard)/customer-bills/_components/BillFormModal.tsx:440,490`
  - `src/app/(dashboard)/limousine/_components/`: `JobAttachmentsField.tsx:78`, `JobContactPopover.tsx:11`, `PreJobCharges.tsx:26`, `RepeatJobsTab.tsx:97`, `RouteItineraryParts.tsx:99`
  - `src/app/(dashboard)/lta-inspections/_components/`: `LtaDocumentsModal.tsx:81,153`, `LtaTable.tsx:187`
  - `src/app/(dashboard)/quotations/_components/QuotationLineEditor.tsx:40`
  - `src/app/(dashboard)/recoveries/_components/CaseReplacementControls.tsx:72,96,106`
  - `src/app/(dashboard)/replacements/_components/`: `ExpandedDetail.tsx:110`, `PoolRowCells.tsx:28`
  - `src/app/(dashboard)/reports/_components/`: `DownloadExcelButton.tsx:21`, `ExcelIconButton.tsx:37`
  - `src/app/(dashboard)/settings/_components/`: `DamageRateTable.tsx:122`, `DataSyncSection.tsx:113,175`, `EmailSettingsSection.tsx:205`, `IncentiveRulesSection.tsx:415`, `LegacyQuotationLinkSetting.tsx:57`, `RequiredFieldsSection.tsx:55`, `SyncStatusSection.tsx:104`, `WorkshopsSection.tsx:48`, `access-control/AccessControlSection.tsx:216`, `access-control/RoleRail.tsx:184`, `workflows/ProcessConfigDrawer.tsx:193`
  - `src/app/(dashboard)/settings/users/[id]/_components/SecurityRolesCard.tsx:57`
  - `src/app/(dashboard)/vehicle-checks/_components/assessment/AssessmentControls.tsx:22`
  - `src/app/(dashboard)/vehicle-history/_components/`: `HistoryTimeline.tsx:227`, `RangeChips.tsx:148`
  - `src/app/(dashboard)/workshop/_components/`: `NewQuotationForm.tsx:139`, `quotation-review/MarkupTable.tsx:172`
  - `src/components/`: `assistant/AssistantComposer.tsx:50`, `assistant/AssistantConversationView.tsx:36`, `assistant/AssistantHeader.tsx:114`, `command-center/ListPager.tsx:82`, `command-center/PromoteModal.tsx:190`, `fleet/DispatchTriggers.tsx:14`, `fleet/tabs/FleetKeysSection.tsx:58`, `incentives/time-record/DayReceiptFailureRow.tsx:54`, `incentives/time-record/IncentiveTable.tsx:290`, `inspection/SignatureCanvas.tsx:140`, `inspection/StarRating.tsx:23`, `maintenance/formFields.tsx:9`, `replacements/OpenCoversList.tsx:56`, `table-views/ColumnsPanel.tsx:22,52`, `table-views/DefaultSortControl.tsx:41`, `vehicle-availability/CategoryBandControls.tsx:83`, `vehicle-availability/InlineEditors.tsx:88`
- **Page-level true offenders — conditional `opacity-50`/`opacity-60` on disabled/busy controls (7 files, 8 hits):**
  - `src/app/(dashboard)/accidents/_components/incidents/drawer/SlotUploadControls.tsx:18` (`busy ? 'pointer-events-none opacity-60'`)
  - `src/app/(dashboard)/inspections/[id]/_components/ChecklistSection.tsx:35,52` (`disabled ? 'opacity-50 cursor-not-allowed'`)
  - `src/app/(dashboard)/management-dashboard/_components/SegmentedControl.tsx:23` (`disabled ? 'opacity-50'`)
  - `src/app/(dashboard)/vehicle-history/_components/TypeFilterBand.tsx:73` (`empty && 'cursor-not-allowed opacity-50'`)
  - `src/components/recoveries/DispatchToMobileModal.tsx:154` (`if (disabled) return '... opacity-60'`)
  - `src/components/vehicle-availability/StatusPicker.tsx:44` (`cursor-not-allowed opacity-60`)
  - `src/app/(dashboard)/lta-inspections/_components/LtaTable.tsx:53` (`busy && 'opacity-60'` on `<tbody>` — dim refetch overlay)
- **Page-level true offenders — `disabled:text-neutral-300/400` outside kit (6 files, 6 hits):**
  - `src/app/(dashboard)/command-center/_components/job-detail/JobLifecycleButtons.tsx:47`
  - `src/app/(dashboard)/command-center/_components/job-detail/RescheduleControl.tsx:65`
  - `src/app/(dashboard)/open-rentals/_components/RentalEventForm.tsx:139`
  - `src/components/fleet/table/ColumnsPanel.tsx:33`
  - `src/components/fleet/tabs/FleetKeysSection.tsx:9`
  - `src/components/incentives/IncentivesExportMenu.tsx:80`
- **False positives (keep as-is — 12 files, 12 hits):**
  - Decorative/hover sort arrows: `src/components/ui/SortableTableHead.tsx:37`, `src/components/vehicle-availability/SortHeaderButton.tsx:28`, `src/app/(dashboard)/utilization/_components/UtilizationDrilldown.tsx:58`
  - Drag/removing/dimmed non-disabled states: `src/components/command-center/kanban/KanbanCard.tsx:42` (`dragging`), `src/components/command-center/AttachmentGrid.tsx:66` (`removing`), `src/app/(dashboard)/accidents/_components/incidents/drawer/AttachmentFileTile.tsx:55` (`removing`), `src/components/ui/case/CaseAttachments.tsx:108` (`removing`), `src/app/(dashboard)/command-center/_lib/slotRow.ts:8` (non-matching row dim), `src/components/command-center/CapacityBar.tsx:33` (passed slot), `src/components/command-center/RunnerTimeline.tsx:168` (inactive step), `src/components/ui/Toast.tsx:175` (close icon hover), `src/app/(dashboard)/command-center/_components/GlobalSearchResults.tsx:79`, `src/app/(dashboard)/limousine/_components/CalendarTab.tsx:219`.

#### R1.2 — Read-only / disabled field shells
- **Shared kit to fix first (5 files):**
  - `src/components/ui/Input.tsx:52–60` — add `disabled:` locked surface styling (full-contrast text, muted fill, default cursor) and optional lock suffix.
  - `src/components/ui/textarea.tsx:31–38` — add `readOnly` and `disabled` locked surface styling.
  - `src/components/ui/Select.tsx:316–337` — when `isDisabled`: hide chevron, show 14px lock icon (unless narrow), keep selected value in full-contrast ink (`text-ink`), `cursor-default`.
  - `src/components/ui/record/RecordField.tsx:43` — align `BOX` height from `min-h-9` (36px) to `min-h-10` (40px) and optionally render the right-edge 14px lock icon.
  - `src/components/ui/form/controlStyles.ts:6` — replace `disabled:text-neutral-400` with full-contrast locked text for read-only fields / `--color-disabled-fg` for inactive controls.

#### R2.1 & R2.2 — Typography, `uppercase`, and `tracking-*`
- **Shared kit / CSS to fix first (5 files):**
  - `src/app/flat/primitives.css:71–78` — `.section-title` forces `font-size: 0.75rem; text-transform: uppercase; letter-spacing: var(--tracking-label);` — directly contradicts sentence-case section headings and the `16px/24px` section tier.
  - `src/app/globals.css:373–375` — `.signature-page-header h1` sets `letter-spacing: -0.035em` and `.signature-eyebrow` sets `letter-spacing: var(--tracking-label)`.
  - `src/components/ui/PageHeader.tsx:24–25` — drop `truncate` on `<h1>` and replace `text-base` on description with `text-sm`.
  - `src/components/ui/record/RecordHeader.tsx:61` — dialog title uses `text-3xl` (30px, dashboard-hero tier) instead of `22px` (`page-title`).
  - `src/app/globals.css:1046–1066` — base `.label-eyebrow`/`.label-th`/`.label-section` still declare `uppercase` + `tracking-*` (overridden inside `.dashboard-theme` and `body:has(.dashboard-theme)`, so portals outside that selector still risk caps).
- **Page-level H1 offenders (3 files):**
  - `src/app/(dashboard)/inspections/[id]/_components/InspectionHeader.tsx:31` (`text-xl sm:text-2xl` → `page-title`)
  - `src/app/(dashboard)/settings/users/[id]/_components/UserDetailHeader.tsx:18` (`text-xl font-bold` → `page-title`)
  - `src/components/layout/AccessGuard.tsx:60` (`text-2xl font-bold` → `page-title`)
  - *False positive:* `src/app/(dashboard)/management-dashboard/_components/TvMode.tsx:124` (fullscreen kiosk wallboard).
- **Page-level true offenders — `uppercase` & `tracking-*` on labels/headings/eyebrows/buttons (29 files, 38 hits):**
  - `src/app/(dashboard)/accidents/incidents/[caseId]/statements/[reportId]/_components/EditorHeader.tsx:41`
  - `src/app/(dashboard)/command-center/_components/create-job/sectionStyles.ts:13`
  - `src/app/(dashboard)/command-center/_components/early-jobs/EarlyJobRow.tsx:60`
  - `src/app/(dashboard)/limousine/_components/` (10 files): `AdditionalChargesTable.tsx:64`, `ChauffeurJobsTabs.tsx:52`, `ContractEndingNotice.tsx:26`, `GeneralRatesPanel.tsx:176`, `JobChargesPanel.tsx:50`, `JobInvoicePanel.tsx:213`, `JobSubconCost.tsx:46`, `RatesPanel.tsx:47`, `SubconRateTables.tsx:12`, `UnassignedJobsNotice.tsx:11`
  - `src/app/(dashboard)/pre-open/_components/`: `ActionsPanel.tsx:98`, `PreopenDrawer.tsx:46`
  - `src/app/(dashboard)/settings/_components/`: `EmailSettingsSection.tsx:34,54,142`, `IncentiveTypeCategoryEditor.tsx:73,77`, `SyncStatusSection.tsx:120,183`, `WorkshopsSection.tsx:48`, `audit/ValueChips.tsx:43`
  - `src/app/(dashboard)/vehicle-checks/_components/`: `CheckDrawer.tsx:89`, `assessment/AssessmentHeader.tsx:34`, `assessment/AssessmentLines.tsx:24,58`
  - `src/app/(dashboard)/workshop/_components/quotation-review/`: `ContextCard.tsx:14`, `MarkupTable.tsx:119`
  - `src/components/table-views/TableViewManager.tsx:85`
- **False positives for `uppercase` / `tracking-*` (keep as-is — 10 files):**
  - Data normalization / plate inputs: `src/components/ui/form/Combobox.tsx:44,137,169`, `src/components/ui/form/LookupCombobox.tsx:55`, `src/app/(dashboard)/vehicle-checks/_components/ChecksFilterBar.tsx:54` (plate filter input), `src/app/(dashboard)/settings/_components/NameDialog.tsx:22–79`, `SalespersonsSection.tsx:46,83,87`, `SalespersonsTable.tsx:41` (salesperson names stored uppercase).
  - Tiny badges (explicitly permitted by CRM R2.2): `src/app/(dashboard)/limousine/_components/CalendarTab.tsx:268` ("Today" chip), `src/app/(dashboard)/settings/_components/RequiredFieldsSection.tsx:77,80`, `src/app/(dashboard)/settings/_components/access-control/ModuleAccessCard.tsx:234`.
  - Code readability / kiosk: `src/app/(dashboard)/accidents/_components/incidents/drawer/RevealNricDialog.tsx:26` (NRIC reveal), `src/app/(dashboard)/management-dashboard/_components/TvMode.tsx:121`.
  - Doc comment only: `src/components/settings/SettingsSection.tsx:6`.

#### R3.1 & R3.2 — Button/control heights & radii
- **Shared kit to fix first (8 files):**
  - `src/components/ui/SearchInput.tsx:19,29,47` — default `inputSize` is `'sm'` (`h-8`, 32px; 10 of 22 callers inherit `32px`), clear button is `size-6` (24px). Change default to `'md'` (`40px`, `44px` on touch) and enlarge clear button hit area.
  - `src/components/ui/Input.tsx:25–26` & `src/components/ui/Select.tsx:50–51` — `md` is `h-10` (40px); add `min-h-11 sm:min-h-10` for touch parity; replace off-grid `px-3.5` on `lg` with `px-4`.
  - `src/components/ui/ErrorState.tsx:48` — Retry button is `size="sm"` (32px) → `size="md"` (40px / 44px touch).
  - `src/components/ui/SaveBar.tsx:59,64` — Discard/Save buttons are `size="sm"` (32px) → `size="md"` or `min-h-11 sm:min-h-9`.
  - `src/components/ui/table/RowActions.tsx:38–39` — `row` buttons are `h-7 w-7` (28px); add touch sizing (`min-h-11 min-w-11 sm:min-h-8 sm:min-w-8 sm:h-8`).
  - `src/components/ui/ResponsiveTable.tsx:109,166` — bare `rounded` on `ExpandToggle` (violates FleetOps's own radius ladder!) and `size="sm"` on Retry.
  - `src/components/ui/table/RowButtons.tsx:4` — bare `rounded` → `rounded-md`.
  - `src/components/ui/Select.tsx:139`, `MultiSelect.tsx:239`, `StatusMenu.tsx:180` — replace bespoke `shadow-[0_2px_8px_...]` with `shadow-[var(--shadow-raised)]` / `shadow-[var(--shadow-overlay)]`.
- **Page-level control sizing footprint:** `Button size="sm"` appears in 129 files (`size="compact"` in 39), `Select selectSize="sm"` in 15 files, `Input inputSize="sm"` in 15 files — audit toolbars/dialogs to bring primary/toolbar actions to `40px` desktop (`44px` touch), keeping `compact`/`sm` strictly for dense inline table cells.

#### R4.1 & R4.2 — Focus rings & `text-neutral-400` contrast
- **Shared kit / CSS to fix first (7 files):**
  - `src/components/ui/Button.tsx:170` — `focus-visible:ring-[var(--color-primary)] focus-visible:ring-offset-white` fails 3:1 focus ring contrast in gold/light (2.03:1) and draws a white halo in dark mode. Switch to `focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink` (or `--color-focus` token ≥ 3:1 in both modes).
  - `src/components/ui/Select.tsx:319` & `src/components/ui/MultiSelect.tsx:169` — `ring-[color-mix(in_srgb,var(--color-primary)_30%,transparent)]` is well below 3:1; switch to `ring-2 ring-ink` (or `outline-2 outline-ink`).
  - `src/app/globals.css:1007` — `.interactive:focus-visible` uses `0 0 0 4px var(--color-primary)` (2.03:1 on white in default gold palette!).
  - `src/components/ui/ResponsiveTable.tsx:442–449` — sortable `<th>` needs `focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ink` so the ring isn't clipped by the table wrapper.
  - `src/components/ui/Input.tsx:54`, `textarea.tsx:35`, `Select.tsx:327`, `MultiSelect.tsx:214`, `SearchInput.tsx:72`, `form/controlStyles.ts:4` — replace `placeholder:text-neutral-400` / `text-neutral-400` (2.56:1 on white) with `placeholder:text-neutral-500` / `text-neutral-500` (≥ 7:1 in light and dark).
  - `src/app/(dashboard)/layout.tsx:139` — loading label `text-neutral-400` → `text-neutral-500`.
- **Page-level true offenders — primary/offset-white focus rings (25 non-kit files, 27 hits):**
  - `src/app/(dashboard)/accidents/_components/incidents/drawer/`: `AttachmentFileTile.tsx:17`, `StatementActionBar.tsx:18`, `StatementFactsView.tsx:12`, `StatementFiles.tsx:8`
  - `src/app/(dashboard)/command-center/_components/`: `SlotCapacityControl.tsx:128`, `SortableTh.tsx:29`, `assign-replacement/AssignParts.tsx:107,208`, `create-job/VehicleSection.tsx:122`
  - `src/app/(dashboard)/customer-bills/`: `_components/AddClaimsPicker.tsx:117`, `_components/BillFormModal.tsx:490`, `page.tsx:298`
  - `src/app/(dashboard)/customer-charges/_components/`: `ClaimPhotoGrid.tsx:29`, `ClaimsTab.tsx:294`
  - `src/app/(dashboard)/management-dashboard/_components/TvMode.tsx:135`
  - `src/app/(dashboard)/recoveries/_components/CaseReplacementControls.tsx:72,96`
  - `src/app/(dashboard)/vehicle-history/_components/TimelineRow.tsx:98`
  - `src/components/`: `ai/AIMaintenance.tsx:52`, `replacements/BoardLayout.tsx:104`, `replacements/ChainChip.tsx:114`, `table-views/ColumnsPanel.tsx:22`, `table-views/DefaultSortControl.tsx:12`, `traffic/LayerToggles.tsx:41`, `ui/case/CaseAttachments.tsx:37`, `vehicle-availability/CollapseAllButton.tsx:22`, `vehicle-availability/CreateCategoryButton.tsx:16`
- **Page-level true offenders — `text-neutral-400` on visible text (128 files, 237 hits) + `placeholder:text-neutral-400` (14 files):**
  - Representative offenders: `bookings/page.tsx:168,201`, `breakdown-roster/_components/RatesTable.tsx:24,34,38,44`, `call-intakes/_components/IntakeListSection.tsx:111`, `IntakeRow.tsx:68,84,89,109,124`, `cce-followups/_components/FollowUpListSection.tsx:94`, `close-rentals/page.tsx:267`, `command-center/_components/AddressFields.tsx:134`, `AmendClaimDialog.tsx:141`, `FleetRecordRails.tsx:45`, `settings/_components/EmailSettingsSection.tsx:34,54,142`.
  - *False positives (42 files, 48 hits):* Decorative icons (`<svg>`), em dashes (`—`), bullet dots (`·`), and ellipsis spans (`Pagination.tsx:52`). Note: `DESIGN_SYSTEM.md` §2 explicitly reserves `neutral-400` for charcoal-surface text and decorative icons/dashes only, never light-mode body/caption text.

#### R5.1, R5.2, R5.3 — Headers & Sticky Bars
- **Shared kit to fix first (3 files):**
  - `src/components/ui/PageHeader.tsx:24–25` — remove `truncate` from `<h1>` and `description` (allow wrap on narrow screens), add optional `count?: number` prop.
  - `src/components/ui/record/RecordHeader.tsx` — add `loading?: boolean` same-shape skeleton, add `whitespace-nowrap` option for single-token IDs/plates, drop `text-3xl` in `dialog` density.
  - `src/components/ui/SaveBar.tsx:23` — make floating bar opaque (`bg-surface-raised`) instead of translucent `bg-surface-raised/85 backdrop-blur`.
- **Page-level fixed header/toolbar px widths:** Clean! Only 1 hit (`src/app/(dashboard)/command-center/_components/SearchToolbar.tsx:63`, `min-w-[200px]`, which already uses `flex-[1_1_17.5rem] max-w-[26.25rem]`).

#### R6.1 & R6.2 — List Toolbars & Exports
- **Shared kit to fix first (3 files):**
  - `src/components/ui/Select.tsx:327–328` — support filter-facet mode where placeholder ("All statuses") renders in `text-ink` / `text-neutral-700`, never `text-neutral-400`.
  - `src/components/ui/SearchInput.tsx` — default `40px` (`h-10`), `44px` on touch, `min-w-[180px]` floor, `>= 32px` (`44px` touch) clear target.
  - `src/components/ui/ExportButton.tsx:26,45–46` — remove `disabled:opacity-50`, add optional `totalCount` for `"Export loaded N of M"` when capped, and use `bg-surface-overlay` on dropdown menu (`L111`).
  - Add `.list-toolbar` container-query rules (`container: list-page / inline-size` on `<Page>`) in `src/app/globals.css`.

#### R7.1, R7.2, R7.3, R7.4 — Tables
- **Shared kit to fix first (5 files):**
  - `src/components/ui/table/cells.tsx:17–24` (`TruncCell`) — upgrade to measure `scrollWidth > clientWidth` via `ResizeObserver`, add `tabIndex={overflowing ? 0 : undefined}` + keyboard/hover accessible tooltip (not `title`-only), and wrap on `@media (pointer: coarse)`.
  - `src/components/ui/ResponsiveTable.tsx:405` — replace `overflow-hidden` with `overflow-x-clip overflow-y-visible` so `<thead className="sticky top-0">` actually sticks while `<main>` scrolls; replace bespoke `ErrorCard` with `ErrorState`; add optional mobile card paging (default 5/page for nested variant).
  - `src/components/ui/Pagination.tsx:89,99` — replace `disabled:opacity-40` with neutral disabled tokens; scroll table container to top on page change (honouring `prefers-reduced-motion`); add optional `reportedTotal` / `countCapped` props.
  - `src/components/ui/table/RowActions.tsx:160` — menu uses `bg-surface-raised` instead of `bg-surface-overlay`.
  - `src/app/globals.css` — add `table { font-variant-numeric: tabular-nums; }` inside `.dashboard-theme` (and `tfoot td, tfoot th { white-space: nowrap; }`).
- **Page-level offenders:**
  - Raw `<td ... truncate>` without `TruncCell`: 7 files.
  - `<tfoot>` rows needing `whitespace-nowrap` verification: 3 files (`breakdown-roster/_components/PayoutTable.tsx`, `limousine/_components/JobInvoicePanel.tsx`, `utilization/_components/UtilizationSections.tsx`).
  - `table-views.css:61` — `.fc-resize-handle:focus-visible` uses `outline: 2px solid var(--color-primary)` (2.03:1 on white) → `var(--color-ink)`.

#### R8.1 & R8.2 — KPI and Stat Strips
- **Shared kit to fix first (2 files):**
  - `src/components/ui/StatCard.tsx:70–83` — render skeleton bar on `loading` (never `—` in `text-neutral-300`); replace `border-charcoal ring-1 ring-charcoal` on selected card with `border-ink ring-1 ring-ink` (or `--color-primary` consistent with flat CSS); add overflow-driven money compaction (`≥ 100k`) + accessible exact-value disclosure on phone + `Escape`-dismissible metric definitions.
  - `src/components/ui/stat/StatStrip.tsx:24` — add `aria-busy={loading || undefined}` and match desktop columns to `items.length` (preventing awkward orphan columns on wide viewports).
- **Page-level offender:**
  - `src/app/(dashboard)/reports/[key]/page.tsx:51–73` — moves `DateRangeBar` above `ReportDashboardBody` (`StatStrip`), violating KPIs-before-filters order.

#### R9.1 & R9.2 — Dialogs and Drawers
- **Shared kit to fix first (2 files):**
  - `src/components/ui/Dialog.tsx:46,79–88,210,239`:
    - Line 46: `sheet-bottom` (used by EVERY `<Modal>`!) is missing mobile `max-h` → add `max-h-[92dvh] sm:max-h-[90dvh]`.
    - Line 79–88: close button is `p-1` + `size-5` (`28×28px`) → `size-11 sm:size-9` (`44px` touch / `36px` desktop).
    - Line 210: `shadow-2xl` → `shadow-[var(--shadow-overlay)]`; `rounded-2xl` → `rounded-lg`.
    - Line 239: `<div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">` (plus `4px` focus-ring clearance).
  - `src/components/ui/ConfirmDialog.tsx:73–74,96` — input uses `border-neutral-200` instead of `var(--color-control-border)` and `h-10` missing on `<input>`.
- **Custom `fixed inset-0` overlays checked (false positives vs true):**
  - `src/components/inspection/PhotoCapture.tsx:29` — custom `role="dialog"` with `max-h` present (check close target size).
  - `src/components/layout/topbar/AccountMenu.tsx:53`, `ThemePicker.tsx:44`, `CollapsedNavSearch.tsx:52` — backdrop click-catchers for popovers (not full dialogs; check `ThemePicker` max-height on short screens).
  - `src/app/(dashboard)/management-dashboard/_components/TvMode.tsx:80`, `src/components/assistant/AssistantPanel.tsx:109` — intentional fullscreen overlays (false positives).

#### R10.1 & R10.2 — Empty, Loading, and Error States
- **Shared kit to fix first (2 files):**
  - `src/components/ui/ErrorState.tsx:48` — Retry button `size="sm"` → `size="md"`.
  - `src/components/ui/ResponsiveTable.tsx:150–172` — replace bespoke `ErrorCard` with `ErrorState`.
- **Page-level offenders — error alerts rendered beside tables/empties (14 non-kit files):**
  - `src/app/(dashboard)/bookings/page.tsx:96–104`
  - `src/app/(dashboard)/customer-bills/page.tsx:183–195` (renders `ErrorInlineAlert` AND `EmptyState` simultaneously on failed load)
  - `src/app/(dashboard)/call-intakes/_components/IntakeListSection.tsx`
  - `src/app/(dashboard)/cce-followups/_components/FollowUpListSection.tsx`
  - `src/app/(dashboard)/customer-charges/_components/ClaimsTab.tsx`
  - `src/app/(dashboard)/limousine/_components/`: `AccountMasterRatesTab.tsx`, `AccountSearchField.tsx`, `JobContactPopover.tsx`, `JobInvoicePanel.tsx`
  - `src/app/(dashboard)/settings/_components/`: `ApprovalsSection.tsx`, `CceUsersParts.tsx`, `workflows/WorkflowsSection.tsx`
  - `src/app/(dashboard)/vouchers/_components/VoucherListSection.tsx`
  - `src/components/data-load/FleetMappingPanel.tsx`
- **Page-level offender — missing Retry on report error:**
  - `src/app/(dashboard)/reports/_components/ReportDashboardBody.tsx:18–25` (offers `BackToReports` only, no Retry, and no `aria-busy` on wrapper).

#### R11.1 & R11.2 — Phone and Touch
- **Shared kit / CSS to fix first (4 files):**
  - `src/app/globals.css`:
    - Add global `a, button, input, select, textarea, [role="button"] { touch-action: manipulation; }` (currently only in a single CSP utility class `csp-static.css:38` and `table-views.css:32`).
    - Add `@media (max-width: 767px), (pointer: coarse)` 44px minimum block size on `.dashboard-control`, toolbar/header/action buttons, and `scroll-padding-bottom` for floating `SaveBar` / mobile bars.
    - Note: `globals.css:1109–1111` ALREADY enforces `input, select, textarea { font-size: 16px !important; }` at `<= 767px` (**Meets** for native fields; `Select.tsx` renders a `<button>` so iOS doesn't zoom it, and `MultiSelect.tsx` uses `<input>` which IS covered).
  - `src/components/ui/Dialog.tsx:79–88` — 44px touch close button.
  - `src/components/ui/SearchInput.tsx:29` — 44px touch clear target (currently 24px).
  - `src/components/ui/ResponsiveTable.tsx:348–400` — add phone card pagination (5/page default for nested/long lists).

#### R12.1, R12.2, R12.3 — Formatters
- **Shared kit to fix first (4 files):**
  - `src/lib/format/number.ts:42–46` — fix negative zero (`n < 0 && /[1-9]/.test(formatted)`), standardize currency prefix (`SGD ` vs `$` — confirm product decision; note `DESIGN_SYSTEM.md` & `AGENTS.md` state SGD decimal), and add `fmtMoneyCompact()` (`≥ 100k` KPI compaction).
  - `src/lib/utils.ts:6` — change `formatCurrency` fallback from `'-'` to `'—'`.
  - `src/lib/format/date.ts` — reject `1900-01-01` sentinel dates (`p.year <= 1900` → fallback).
  - `src/lib/status/statusTone.ts:143` — split camelCase (`.replace(/([a-z])([A-Z])/g, '$1 $2')`) before lowercasing.
- **Page-level offenders — `S$` prefix (14 files, 21 hits):**
  - `src/app/(dashboard)/limousine/_components/`: `AccountMasterRatesTab.tsx:355`, `AdditionalChargeRows.tsx:16,36,38`, `ChargeEditorParts.tsx:95`, `CostComparisonList.tsx:7,12`, `GeneralRatesPanel.tsx:50,80`, `RateInput.tsx:10,18`, `SubconRateTables.tsx:146`
  - `src/app/(dashboard)/limousine/_lib/`: `generalRates.ts:8,12`, `mxInvoices.ts:104`, `rateCells.ts:9,14`, `statusStyle.ts:30`
  - `src/app/(dashboard)/settings/_components/DamageRatesSection.tsx:21`
  - `src/app/(dashboard)/vehicle-checks/_components/assessment/`: `LineEditForm.tsx:49`, `ManualLineForm.tsx:30`
- **Page-level offenders — hand-rolled `$` formatters bypassing `fmtMoney` (6 additional files):**
  - `src/app/(dashboard)/command-center/_components/job-detail/sameTripText.ts:9`
  - `src/app/(dashboard)/customers/_components/format.ts:10`
  - `src/app/(dashboard)/management-dashboard/_lib/format.ts:14`
  - `src/app/(dashboard)/workshop/_components/WorkshopJobsTable.tsx:71`
  - `src/app/(dashboard)/workshop/_components/quotationPanelShared.ts:49`
- **Page-level offenders — raw `toLocaleDateString`/`toLocaleTimeString` bypassing `lib/format/date.ts` (6 files, 7 hits):**
  - `src/app/(dashboard)/command-center/_lib/plannerDisplay.ts:20`
  - `src/app/(dashboard)/management-dashboard/_components/TvMode.tsx:153`
  - `src/app/(dashboard)/settings/_components/MobileUserSheet.tsx:66`
  - `src/app/(dashboard)/settings/_components/audit/auditLabels.ts:65,78`
  - `src/app/(dashboard)/settings/_components/useSalespersons.ts:43`
  - `src/components/ui/form/dateValues.ts:10`

#### R13.1, R13.2, R13.3 — Navigation
- **Shared kit to fix first (4 files):**
  - `src/components/layout/NavItems.tsx` — auto-open the group containing the active route on pathname change (`useLayoutEffect` / derived open-on-nav while still allowing explicit collapse), and call `scrollIntoView({ block: 'nearest' })` on `[aria-current="page"]`.
  - `src/components/layout/NavItemLink.tsx:38` — keep `font-medium` on active item instead of switching to `font-semibold` (prevents label jitter/clip).
  - `src/components/layout/topbar/TopBar.tsx:60–64` — replace static `FleetOps / {title}` with a real breadcrumb trail using `@container` shrinking rules + phone Back link on detail routes.
  - `src/components/layout/Sidebar.tsx:26` — add `min-h-0 overscroll-contain touch-pan-y` to `<nav>` scroll container.
- **Page-level offender:**
  - `src/app/(dashboard)/settings/users/[id]/_components/UserDetailHeader.tsx:30–32` — `<Link><Button>` nested interactive elements (convert to styled `<Link>`).

#### R14.1 & R14.2 — First Paint & Motion
- **Shared kit / CSS to fix first (3 files):**
  - `src/app/layout.tsx` — add a tiny nonced synchronous pre-paint `<script nonce={nonce}>` (reading `fleetops:theme-mode` and cached palette) to set `data-mode` / `data-palette` on `<html>` before hydration on dashboard routes (keeping `/login`, `/m`, public routes light via pathname check).
  - `src/lib/theme/dom.ts:25–30` + `src/app/globals.css` — wrap `applyMode()` with `data-theme-swapping` for two `requestAnimationFrame`s and add `html[data-theme-swapping] *, html[data-theme-swapping] *::before, html[data-theme-swapping] *::after { transition: none !important; }`.
  - `src/app/globals.css:513–515` — broaden `@media (prefers-reduced-motion: reduce)` globally to disable animations (`animation-duration: 0.01ms !important; animation-iteration-count: 1 !important;`) AND transitions (`transition-duration: 0s !important; scroll-behavior: auto !important;`), covering `.animate-fade-in`, `.animate-scale-in`, `.animate-slide-up`, `.toast-enter`, `.pulse-dot`, and `.skeleton`.

---

## Part 3 — Suggested Order of Work

Ordered by leverage (shared primitives that fix dozens of screens at once first, followed by mechanical sweeps, then structural upgrades).

| Order | Workstream | Primary Files | Rough File Count | Guard Test to Add |
|---|---|---|---|---|
| **1** | **Disabled & focus tokens + shared kit controls** (`--color-disabled-bg/fg`, fix `Button`, `Select`, `MultiSelect`, `Input`, `Textarea`, `controlStyles`, `RowActions`, `Pagination`, `ExportButton`, `globals.css`, `dark.css`, `table-views.css`) | `globals.css`, `dark.css`, `table-views.css`, 10 `ui/` files | ~14 | Extend `tests/design/color-contrast.test.ts` (assert `--color-disabled-fg` ≥ 4.5:1 on disabled bg + surfaces in light/dark, and focus ring ≥ 3:1); extend `tests/design/dark-mode-guards.test.ts` (ban `disabled:opacity-*`, `disabled:text-neutral-[34]00`, `focus-visible:ring-offset-white`, CSS `:disabled { opacity: <1 }`) |
| **2** | **Global CSS hygiene: reduced motion, touch-action, flat `.section-title`, pre-paint & zero-flash mode swap** | `globals.css`, `flat/primitives.css`, `layout.tsx`, `lib/theme/dom.ts` | ~5 | Unit test in `tests/design/` asserting `prefers-reduced-motion: reduce` disables both animation and `transition-duration: 0s`, `touch-action: manipulation` exists, and `applyMode` toggles `data-theme-swapping`; `dom.test.ts` update |
| **3** | **Dialogs & Drawers hardening** (`Dialog.tsx` mobile `max-h-[92dvh]`, `min-h-0 overscroll-contain`, `44px/36px` close target, `--shadow-overlay`, `ConfirmDialog.tsx`) | `Dialog.tsx`, `ConfirmDialog.tsx`, `modal.tsx` | ~3 | Extend `src/components/ui/Dialog.test.tsx` (assert `sheet-bottom` has mobile `max-h`, body has `min-h-0` & `overscroll-contain`, close button ≥ 36px/44px) |
| **4** | **Tables, Truncation & KPIs kit** (`TruncCell` keyboard + overflow + touch-wrap, `ResponsiveTable` `overflow-x-clip` sticky fix + `ErrorState` + mobile paging, `Pagination` scroll-to-top + capped total, `StatCard` skeleton + `aria-busy` + compact money disclosure) | `table/cells.tsx`, `ResponsiveTable.tsx`, `Pagination.tsx`, `StatCard.tsx`, `StatStrip.tsx`, `table/RowButtons.tsx` | ~7 | Unit tests in `StatCard.test.tsx`, `ResponsiveTable.test.tsx`, new `cells.test.tsx` (keyboard focus on overflow only); Playwright check for sticky thead + mobile paging |
| **5** | **Headers, Navigation & Sidebar polish** (`PageHeader` wrap, `RecordHeader` skeleton + ID nowrap, `SaveBar` opaque + touch buttons, `SearchInput` 40px default, `NavItems` auto-open + `scrollIntoView`, `NavItemLink` stable weight, `TopBar` container breadcrumbs, `UserDetailHeader` nested link fix) | `PageHeader.tsx`, `RecordHeader.tsx`, `SaveBar.tsx`, `SearchInput.tsx`, `NavItems.tsx`, `NavItemLink.tsx`, `Sidebar.tsx`, `TopBar.tsx`, `InspectionHeader.tsx`, `UserDetailHeader.tsx`, `AccessGuard.tsx` | ~12 | Extend `DashboardShell.test.tsx` / `NavItems.test.tsx` (active route scrolls into view & stays collapsible); extend `record-guards.test.ts` (no `truncate` on `PageHeader` H1, no `<Link><Button>`) |
| **6** | **Formatters & Enum pipeline** (`fmtMoney` negative-zero fix + `SGD` decision + `fmtMoneyCompact`, `formatCurrency` em-dash fallback, `fmtDate` `1900-01-01` sentinel, `statusLabel` camelCase split) + page sweep (`S$`, raw `$`, raw `toLocaleDateString`) | `lib/format/number.ts`, `lib/utils.ts`, `lib/format/date.ts`, `lib/status/statusTone.ts` + ~25 page files | ~30 | Extend `number.test.ts` (`-0.001` → unsigned `0.00`, compaction), `date.test.ts` (`1900-01-01`), `statusTone.test.ts` (`EmailOutbound`); add source guard banning `S$` and `toLocaleDateString` in dashboard scope |
| **7** | **Sweep A — Remove `disabled:opacity-*` & faded disabled controls** | 58 `disabled:opacity-*` files + 7 conditional `opacity-50/60` files + 6 `disabled:text-neutral-300/400` files | ~65 | Enforced automatically by the Step 1 `dark-mode-guards.test.ts` regex gate |
| **8** | **Sweep B — Remove `uppercase` / `tracking-*` on labels & headings + `focus-visible` primary-ring fixes** | 29 `uppercase`/`tracking-*` files + 25 focus-ring files | ~50 | Add source guard in `tests/design/` banning `uppercase` / `tracking-(eyebrow|label|section)` outside an explicit plate-input / tiny-badge allowlist, and banning `focus-visible:ring-offset-white` / `focus-visible:ring-[var(--color-primary)]` |
| **9** | **Sweep C — Replace `text-neutral-400` on visible text with `text-neutral-500`** | 128 files (237 visible-text hits + 14 placeholder hits, preserving 48 decorative icon/dash hits) | ~135 | Add light-mode contrast guard in `tests/design/dark-mode-guards.test.ts` (flag `text-neutral-400` on text/placeholders) + Playwright runtime contrast/focus gate modeled on CRM's `a11y.pw.ts` |
| **10** | **Sweep D — Error-owns-region & report block order** | 14 alert-above-table files + `reports/[key]/page.tsx` + `ReportDashboardBody.tsx` | ~16 | Playwright states suite modeled on CRM's `states.pw.ts` (loading / empty / error → Retry with 0 column headers & 0 empty state on error) |

---

## Part 4 — What Could Not Be Determined

- **Computed runtime contrast & focus coverage across all rendered FleetOps screens:** Static analysis verified token math (`tests/design/color-contrast.test.ts`) and class usage, but actual rendered pixel contrast (especially `color-mix()` surfaces, chart tooltips/axes, hover states, and custom SVG/canvas overlays) and full Tab-order focus visibility require running a Playwright audit like CRM's `src/test/states/a11y.pw.ts` against a live build. Not measured here (read-only research; servers not started).
- **Rendered control heights & horizontal overflow at 320 / 390 / 768 / 1280 / 1440px:** Exact column clipping, toolbar wrap points, modal overflow on short viewports, and layout shift (`px`) on record load across FleetOps's 94 raw `<table>` screens require live browser measurement. Not measured here.
- **Currency prefix product decision (`SGD ` vs `$`):** CRM's `DESIGN_SYSTEM.md` §0 bans `S$` and mandates `SGD 1,234.56`, whereas FleetOps's `src/lib/format/number.ts` currently outputs `$1,234.50` while `limousine` and `settings` use `S$`. Whether FleetOps wants to unify on `SGD ` (matching CRM) or `$` was **not found** in FleetOps's `DESIGN_SYSTEM.md` / `AGENTS.md` and needs confirmation before Sweep 6.
- **Playwright states harness in FleetOps:** FleetOps has `tests/e2e/*.spec.ts` and `e2e/*.spec.ts` (real-backend/DB E2E suites), but a mocked-API visual/a11y/states harness equivalent to CRM's `src/test/states/` was **not found**.
- **Sidebar active-scroll guard test in CRM:** A unit/Playwright test specifically guarding `Sidebar.tsx`'s `scrollIntoView({ block: 'nearest' })` was **not found** in `CRMAPP01V_DEV`.
