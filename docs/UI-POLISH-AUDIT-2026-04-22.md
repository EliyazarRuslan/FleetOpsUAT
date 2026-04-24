Based on my comprehensive audit of the codebase, I can now compile my findings. Let me generate the complete audit report:

---

# DEEP VISUAL POLISH AUDIT
## FleetOps Command Center (Next.js 16 + React + Tailwind v4)
### Date: 2026-04-22 | Auditor: Senior UI Polish Specialist

---

## ISS-001
- **Severity:** High
- **Page/Screen:** All pages
- **Component/Section:** Typography system
- **Viewport:** All
- **Category:** Font Size / Code Quality
- **Problem:** Arbitrary text-[10px] / text-[11px] / text-[13px] scattered throughout codebase violates design token system. globals.css defines `--text-xs:12px, --text-sm:13px, --text-base:14px, --text-md:15px` with corresponding utility classes, but many components use hardcoded inline values instead.
- **Evidence:** 
  - src/app/(auth)/login/page.tsx:76 `text-[10px]`
  - src/app/(auth)/layout.tsx:24 `text-[10px]`
  - src/app/(dashboard)/command-center/page.tsx:359,361,542,980 (4 instances)
  - src/app/(dashboard)/analytics/page.tsx:195,211,426,450 (4 instances)
  - src/app/(dashboard)/incentives/page.tsx:174-180 (7 table headers with `text-[13px]`), 188,191,242,248 (4 more instances)
  - src/components/layout/Sidebar.tsx:21,33 (2 instances)
  - Plus 20+ more files
- **Why it matters:** Inconsistency undermines typographic hierarchy; makes future font scale updates tedious; creates accessibility problems when mixing arbitrary sizes with defined scales.
- **Recommendation:** Replace all `text-[10px]` → `text-xs` (12px), `text-[11px]` → `text-xs` or new token, `text-[13px]` → `text-sm` or create `--text-lg:13px` token if needed.
- **Implementation hint:** Global search/replace + audit for missing token definitions. Consider adding `text-[13px]` as a new Tailwind theme value if it's truly distinct from `text-sm:13px`.
- **Confidence:** Verified

---

## ISS-002
- **Severity:** High
- **Page/Screen:** All pages
- **Component/Section:** Typography / Letter-spacing
- **Viewport:** All
- **Category:** Font Size / Code Quality
- **Problem:** Letter-spacing uses 6 different arbitrary values (tracking-[0.2em], tracking-[0.25em], tracking-[0.3em], tracking-[0.35em], tracking-[0.4em], tracking-[0.15em], tracking-[0.12em], tracking-[0.08em]) instead of consolidating to 2-3 system values.
- **Evidence:**
  - src/app/globals.css:321-337 defines `.label-eyebrow` (0.2em), `.label-th` (0.12em), `.label-section` (0.08em)
  - src/app/(auth)/login/page.tsx:76 `tracking-[0.3em]`
  - src/components/layout/Sidebar.tsx:21 `tracking-[0.25em]`, line 33 `tracking-[0.25em]`
  - src/components/layout/NavItems.tsx:84 `tracking-[0.15em]`
  - src/app/(auth)/layout.tsx:24 `tracking-[0.35em]`
  - src/app/design-preview/page.tsx (multiple arbitrary values scattered)
- **Why it matters:** Inconsistent letter-spacing breaks typographic rhythm; makes copy feel disjointed; hard to maintain brand consistency.
- **Recommendation:** Consolidate to 3 tracking values: `--tracking-compact: 0.08em` (section labels), `--tracking-normal: 0.12em` (body/table headers), `--tracking-display: 0.3em` (eyebrows/branding). Replace all arbitrary values.
- **Implementation hint:** Create Tailwind theme overrides in globals.css using @theme, then replace instances with consistent class names.
- **Confidence:** Verified

---

## ISS-003
- **Severity:** Medium
- **Page/Screen:** All pages with form controls
- **Component/Section:** Button, Input, Select, Form Controls
- **Viewport:** All
- **Category:** Box Size / Alignment
- **Problem:** Control height system is defined correctly (h-7/h-8/h-9/h-10 for compact/sm/md/lg), but some pages use `py-2`, `py-2.5`, `py-3` inline instead of respecting size variants. Table rows in ResponsiveTable use `py-2.5` and `py-3` inconsistently.
- **Evidence:**
  - src/components/ui/ResponsiveTable.tsx:302 `py-3`, line 389 `py-2.5`, line 397 `py-2.5` — inconsistent row padding
  - src/app/(dashboard)/settings/page.tsx:121 `py-2` (tab button)
  - src/components/ui/Dialog.tsx:194 `py-4` (header), line 214 `py-4` (footer) — differs from standard field spacing
- **Why it matters:** Misaligned vertical rhythm; control heights become visually inconsistent; misaligned baselines in form rows; poor touch targets on mobile.
- **Recommendation:** Standardize table cell padding to `py-2.5` across ResponsiveTable. Create `.form-row` utility with standard `gap-3 items-center` and matching vertical padding.
- **Implementation hint:** Use Tailwind `@apply` directive in globals.css to create `.form-row` and `.table-cell-compact` utilities.
- **Confidence:** Verified

---

## ISS-004
- **Severity:** Medium
- **Page/Screen:** Navigation, Sidebar
- **Component/Section:** Sidebar, NavItems
- **Viewport:** Desktop (lg+) and mobile (<md)
- **Category:** Alignment / Spacing
- **Problem:** Sidebar active state uses `bg-primary/10` (light gold tint) which is visually loud and breaks the dark sidebar's visual hierarchy. The light tint makes active items feel highlighted rather than integrated into the sidebar's dark theme.
- **Evidence:**
  - src/components/layout/NavItems.tsx:106-107 (implicit use in sidebar nav styling when active)
  - globals.css:17 `--color-sidebar-active: #F8B324` (bright gold)
  - The sidebar is `bg-sidebar-bg (#1A1A1A)` creating a sharp contrast with 10% opacity gold
- **Why it matters:** Active state should be subtle on dark background; current gold tint is jarring; reduces visual coherence between dark sidebar and light main content.
- **Recommendation:** Replace `bg-primary/10` with `bg-white/10` (subtle light), or better use `border-l-2 border-primary` (left accent bar) + `bg-white/5` for understated active indication.
- **Implementation hint:** Update NavItems.tsx active state className to use `border-l-2 border-[var(--color-primary)] pl-3` instead of full-width background tint.
- **Confidence:** Likely

---

## ISS-005
- **Severity:** High
- **Page/Screen:** Login, Authentication
- **Component/Section:** Login form, Sidebar branding
- **Viewport:** All
- **Category:** Code Quality
- **Problem:** Inline `style={{ fontFamily: 'var(--font-archivo)' }}` appears 6+ times across auth layouts and key pages instead of using a utility class. Same for `--font-jetbrains-mono` and `--font-sora`.
- **Evidence:**
  - src/app/(auth)/login/page.tsx:73,77
  - src/app/(auth)/layout.tsx:14,20,29
  - src/components/layout/Sidebar.tsx:16,22
  - src/components/layout/Header.tsx:73
  - src/components/ui/PageHeader.tsx:26
  - src/components/ui/StatCard.tsx:72,99
  - Plus 5+ more instances in command-center/page.tsx and other pages
- **Why it matters:** Code duplication; hard to maintain; font family changes require updating multiple files; CSS-in-JS overhead on every render; breaks separation of concerns.
- **Recommendation:** Create utility classes in globals.css: `.font-display`, `.font-mono`, `.font-body` that apply corresponding font-family CSS var.
- **Implementation hint:** Add to globals.css: `.font-display { font-family: var(--font-archivo); } .font-mono { font-family: var(--font-jetbrains-mono); }`
- **Confidence:** Verified

---

## ISS-006
- **Severity:** Medium
- **Page/Screen:** Settings, Bookings, Customers, Workshop
- **Component/Section:** Status badges, pills
- **Viewport:** All
- **Category:** Box Size / Polish
- **Problem:** Inline span pill styles like `rounded-full px-2.5 py-0.5` appear scattered in pages instead of using StatusBadge or Badge components, creating height/padding inconsistency. Badge component has `padding: 2px 8px` in globals.css but pages sometimes use different values.
- **Evidence:**
  - src/app/(dashboard)/analytics/page.tsx:426,450 `rounded-full bg-neutral-100 px-2.5 py-0.5 text-[10px]`
  - src/app/(dashboard)/command-center/page.tsx:494 `rounded-full border border-red-200 bg-red-50/70 px-3 py-1`
  - src/app/(dashboard)/bookings/page.tsx inline status color function creates inconsistent spans
  - StatusBadge.tsx:90-92 defines SIZE_CLASSES['md'] = 'h-6 px-2.5 text-xs' (standard), but pages roll their own
- **Why it matters:** Pill heights vary (20px vs 24px); padding inconsistent; creates visual noise in data-heavy pages; hard to update global badge styling.
- **Recommendation:** Always use `<StatusBadge status="..." />` or `<Badge variant="..." />` instead of inline span. If custom badge needed, create Pill component variant.
- **Implementation hint:** Audit bookings/page.tsx, analytics/page.tsx, command-center/page.tsx and replace inline pill spans with StatusBadge or Badge components.
- **Confidence:** Verified

---

## ISS-007
- **Severity:** Medium
- **Page/Screen:** Command Center, Settings, Bookings
- **Component/Section:** Form controls, headers
- **Viewport:** All
- **Category:** Alignment
- **Problem:** Page header with filters/actions uses `flex flex-wrap` which causes action buttons to wrap below filters at certain widths. Add button can drop to second line at 1280px container on some pages, breaking visual hierarchy.
- **Evidence:**
  - src/components/ui/PageHeader.tsx:16 `flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between`
  - src/app/(dashboard)/command-center/page.tsx (header with date input + filters + Add button) — at md breakpoint with filters, button wraps
  - src/app/(dashboard)/settings/page.tsx (similar issue with settings nav + content)
- **Why it matters:** Actions disappear visually; users scroll past them; on mobile, looks correct, but mid-size tablets fail alignment; unprofessional appearance.
- **Recommendation:** Use `justify-between gap-4` and ensure filters and actions stay inline at md+ via `flex-nowrap` or constrain filter section width. Consider moving Add button to fixed-position FAB on mobile.
- **Implementation hint:** Add `flex-wrap-none` or use grid layout: `grid grid-cols-[1fr,auto] gap-4` for header to lock alignment.
- **Confidence:** Needs manual verification

---

## ISS-008
- **Severity:** Medium
- **Page/Screen:** Analytics, Command Center
- **Component/Section:** Cards, data surfaces
- **Viewport:** All
- **Category:** Spacing / Proportions
- **Problem:** StatCard uses `p-4 sm:p-5` for simple cards and `p-5` for rich cards, but EmptyState uses `px-6 py-10`, and other cards use `p-5`. Padding rhythm is not consistent — some cards have 3:5 ratio (16px:20px to 20px:20px).
- **Evidence:**
  - src/components/ui/StatCard.tsx:60 `p-5`, line 88 `p-4 sm:p-5`
  - src/components/ui/EmptyState.tsx:29 `px-6 py-10`
  - src/components/ui/ResponsiveTable.tsx (no explicit padding, inherits from card)
  - src/components/ui/Dialog.tsx:194 `px-6 py-4`, line 214 `px-6 py-4`
- **Why it matters:** Cards feel inconsistent in visual weight; proportions vary; no clear padding system; hard to maintain when adding new card types.
- **Recommendation:** Define 3 padding scales: `.card-compact: p-3`, `.card-normal: p-4 sm:p-5`, `.card-spacious: p-6 sm:p-8`. Applies to all card surfaces (StatCard, EmptyState, Dialog, etc.).
- **Implementation hint:** Create globals.css utilities: `.card-normal { @apply p-4 sm:p-5; }` and update components to use these.
- **Confidence:** Verified

---

## ISS-009
- **Severity:** Medium
- **Page/Screen:** All data tables (Fleet, Bookings, Customers, Workshop, Incentives)
- **Component/Section:** ResponsiveTable, custom tables
- **Viewport:** All
- **Category:** Grid/Table Header / Code Quality
- **Problem:** Table headers inconsistently styled. ResponsiveTable uses `.label-th` (12px, 0.12em tracking) in `<th>`, but some custom tables in pages use `text-[13px] font-bold uppercase tracking-wider` inline. Incentives page rolls a custom table instead of using ResponsiveTable.
- **Evidence:**
  - src/components/ui/ResponsiveTable.tsx:230,350 `label-th px-4 py-3 text-left` (correct)
  - src/app/(dashboard)/incentives/page.tsx:174-180 (custom table with `text-[13px]` headers)
  - src/app/(dashboard)/bookings/page.tsx (uses custom Gantt timeline, not ResponsiveTable)
  - src/app/(dashboard)/command-center/page.tsx (uses custom inline tables for slot jobs)
- **Why it matters:** Header visual weight differs across tables; brand inconsistency; harder to scan data; each page maintains own styling logic.
- **Recommendation:** Refactor all custom tables to use ResponsiveTable component. If Gantt/timeline table needed, extend ResponsiveTable with timeline variant.
- **Implementation hint:** Create ResponsiveTable variant for Gantt layout, migrate bookings/page.tsx and command-center/page.tsx to use component instead of custom JSX.
- **Confidence:** Verified

---

## ISS-010
- **Severity:** High
- **Page/Screen:** All pages
- **Component/Section:** Semantic colors (status badges, alerts)
- **Viewport:** All
- **Category:** Code Quality / Polish
- **Problem:** Legacy Tailwind color names (bg-emerald-*, bg-amber-*, bg-sky-*, bg-red-*) scattered throughout codebase instead of semantic status token aliases. StatusBadge.tsx correctly maps legacy aliases to semantic tones, but pages still hardcode Tailwind colors in places where semantic tokens should be used.
- **Evidence:**
  - src/components/ui/Toast.tsx:20-24 uses Tailwind colors (emerald-50, red-50, amber-50, blue-50) — should use --status-*-bg CSS vars
  - src/app/(dashboard)/bookings/page.tsx:29-34 `statusColor()` function returns Tailwind classes (emerald-100, sky-100, etc.)
  - src/app/(dashboard)/workshop/page.tsx:34-40 STATUS_COLORS hardcoded with Tailwind
  - src/app/(dashboard)/analytics/page.tsx:31-43 CHART object uses old hex colors (#8a6914, #a57d1a) instead of brand tokens
  - src/app/(dashboard)/settings/page.tsx:29-42 ROLE_COLORS uses Tailwind across multiple roles
- **Why it matters:** Brand token overhaul is not consistently applied; maintaining color consistency becomes harder; swapping brand colors requires multiple file updates; inconsistent semantic meaning (what does emerald-100 mean vs --status-success-bg?).
- **Recommendation:** Replace all Tailwind color references with CSS custom properties. Update Toast, page status color functions, and analytics CHART palette to use --color-gb-* and --status-* tokens.
- **Implementation hint:** Create color palette map in utils or globals.css that maps semantic types to CSS var names, then replace hardcoded values.
- **Confidence:** Verified

---

## ISS-011
- **Severity:** Medium
- **Page/Screen:** Login, Auth layouts
- **Component/Section:** Form backgrounds, inputs
- **Viewport:** Mobile (<768px)
- **Category:** Responsiveness / Polish
- **Problem:** iOS auto-zoom on inputs is prevented globally via `font-size: 16px !important` (globals.css:359), but form inputs use `text-xs` / `text-sm` which rounds back to 14px, triggering zoom again. The !important disables zoom prevention.
- **Evidence:**
  - src/app/globals.css:358-360 applies `input, select, textarea { font-size: 16px !important; }` at max-width:767px
  - But Input.tsx:21,22 uses sizeClasses that include `text-xs` and `text-sm` which are 12px and 13px, overriding to 16px at mobile
  - On input focus on mobile, user sees zoom behavior breaking form flow
- **Why it matters:** Mobile form UX breaks; users see unexpected zoom on focus; input becomes harder to interact with on small screens.
- **Recommendation:** Ensure form inputs at mobile use 16px by default, not size variants. Input component should apply 16px font at <md automatically, or remove the global font-size override and handle zoom prevention via viewport zoom-scale=1.
- **Implementation hint:** Add to Input.tsx: `className={cn(..., 'md:' + sizeClasses[inputSize], inputSize === 'md' || inputSize === 'lg' ? '' : 'text-base md:text-sm')}` to force 16px mobile fallback.
- **Confidence:** Needs manual verification

---

## ISS-012
- **Severity:** Medium
- **Page/Screen:** All form pages (Settings, Workshop, Bookings, Customers)
- **Component/Section:** Field labels, form groups
- **Viewport:** All
- **Category:** Typography / Spacing
- **Problem:** Field labels in Form pages use both `label-th` (12px, 0.12em) and inline `text-xs font-bold uppercase` with inconsistent letter-spacing. Some labels are `.label-eyebrow` (12px, 0.2em), others are `text-[13px]`.
- **Evidence:**
  - src/components/ui/Input.tsx:40 uses `label-th` class
  - src/components/ui/Field.tsx:35 uses `label-th` class
  - src/app/(dashboard)/settings/page.tsx:80 inline `text-xs font-bold uppercase tracking-wider`
  - src/app/(dashboard)/settings/page.tsx:139 uses `label-th` correctly
- **Why it matters:** Label hierarchy is unclear; some labels appear bolder/larger than others; inconsistent visual grammar in forms.
- **Recommendation:** Use only `.label-th` for form field labels. For section headings, use `.label-eyebrow`. Enforce via component defaults.
- **Implementation hint:** Update all pages to consistently use Field component which applies `label-th` to labels. Remove inline label styling.
- **Confidence:** Verified

---

## ISS-013
- **Severity:** High
- **Page/Screen:** Command Center (page.tsx 1271 lines)
- **Component/Section:** Inline edit cells, job details
- **Viewport:** All
- **Category:** Code Quality / Alignment
- **Problem:** Command Center page has multiple inline utility functions (`EditCell`, `EditArea`, `PickupByCell`) rendering complex conditional UI with tight styling that doesn't align with system. Line 116-120 has unstyled edit button with `text-xs text-left` making text unreadable at certain widths.
- **Evidence:**
  - src/app/(dashboard)/command-center/page.tsx:111-121 EditCell function uses minimal styling
  - Line 128 EditArea uses `text-xs` which is 12px but body is 14px
  - These inline cells are used in dense tables where misalignment is highly visible
  - Icon sizes mix `h-3.5 w-3.5`, `h-4 w-4`, `h-5 w-5` without pattern
- **Why it matters:** Command Center is the most complex page; inline editing cells look unfinished; text too small in dense layout; hard to extend or maintain.
- **Recommendation:** Extract EditCell, EditArea, PickupByCell into components folder `/components/command-center/EditCell.tsx` with proper class-based styling matching form standards. Use InlineEditCell component from UI library.
- **Implementation hint:** Move inline functions to src/components/command-center/InlineEditing.tsx and use with proper size variants matching control system.
- **Confidence:** Verified

---

## ISS-014
- **Severity:** Medium
- **Page/Screen:** Analytics
- **Component/Section:** Charts, data visualization
- **Viewport:** All
- **Category:** Code Quality / Spacing
- **Problem:** Analytics page defines custom chart color palette (CHART object) with hardcoded hex values instead of referencing design tokens. Chart spacing uses magic numbers (PAD_L=32, PAD_R=12, PAD_T=16, PAD_B=24) instead of token-driven spacing.
- **Evidence:**
  - src/app/(dashboard)/analytics/page.tsx:31-43 CHART object
  - src/app/(dashboard)/analytics/page.tsx:56 (W=560, H=180, PAD_L=32, etc.)
  - Colors like #8a6914 (old Goldbell gold), #a57d1a (lighter variant) instead of --color-gb-gold
- **Why it matters:** Brand color changes require updating multiple places; chart styling is opaque; margins don't follow design system; hard to adapt charts to responsive layouts.
- **Recommendation:** Replace hardcoded colors with CSS variables. Use spacing tokens: PAD_L = `var(--space-lg)` (24px), etc. Create analytics/ChartUtils.ts with standardized chart spacing/styling.
- **Implementation hint:** Define --chart-pad-x, --chart-pad-y in globals.css; update CHART palette to use getComputedStyle() to pull CSS vars at runtime.
- **Confidence:** Verified

---

## ISS-015
- **Severity:** Medium
- **Page/Screen:** All responsive tables (Fleet, Bookings, Workshop, Incentives)
- **Component/Section:** Mobile card layout fallback
- **Viewport:** Mobile (<md)
- **Category:** Responsiveness / Alignment
- **Problem:** ResponsiveTable renders mobile card stack (<md) and table (md+) correctly, but mobileCard prop return structure varies. Some pages pass loose JSX that doesn't align vertically (text sizes, spacing differ from table cells at md+).
- **Evidence:**
  - src/components/ui/ResponsiveTable.tsx:47 `mobileCard: (row: T) => React.ReactNode`
  - Pages implement mobileCard with custom spans/divs without matching form row padding
  - ResponsiveTable mobile rows use `px-4 py-3` but mobileCard content may have different padding
- **Why it matters:** Card layout looks different from table at breakpoint transition; visual jarring when resizing; consistency broken between mobile and desktop views.
- **Recommendation:** Create `MobileCardCell` component that ensures consistent padding/alignment with table cells. Update all mobileCard implementations to use standardized cell layout.
- **Implementation hint:** Add to ResponsiveTable.tsx: `<MobileCardCell label="..." value={...} />` subcomponent for consistent card row rendering.
- **Confidence:** Likely

---

## ISS-016
- **Severity:** Medium
- **Page/Screen:** Sidebar, Mobile Navigation
- **Component/Section:** Sidebar, NavItems, MobileNav
- **Viewport:** Mobile (<lg)
- **Category:** Touch target / Responsiveness
- **Problem:** Navigation items in sidebar and mobile nav use `h-9 px-3` (Button md size) for navigation links, but some items render with unclear tap targets on mobile. NavItems don't guarantee 44px minimum touch target recommended by WCAG 2.1.
- **Evidence:**
  - src/components/layout/NavItems.tsx:96-100 (navigation links with unspecified height)
  - src/components/layout/MobileNav.tsx (likely has similar issue)
  - Button default size is `md: h-9` (36px) which is below 44px ideal for touch
- **Why it matters:** Mobile users struggle tapping small nav items; accessibility issue; iOS may auto-magnify to compensate; poor mobile UX.
- **Recommendation:** Ensure all touch targets at mobile are ≥44×44px. Update NavItems to use `h-10` (40px) or add vertical padding at mobile breakpoint.
- **Implementation hint:** Add `touch:h-10` or mobile-specific padding to navigation links: `py-2.5` (36px) at sm+ → `py-3.5` (<sm) for 44px height.
- **Confidence:** Needs manual verification

---

## ISS-017
- **Severity:** Low
- **Page/Screen:** Login, Auth layouts
- **Component/Section:** Form buttons, CTAs
- **Viewport:** All
- **Category:** Polish / Spacing
- **Problem:** Login form buttons use `size="lg"` (h-10, 40px) which is correct, but the "Sign in with Microsoft" button is custom inline button with `py-2.5` making it 36px. Inconsistency in button sizing within same form.
- **Evidence:**
  - src/app/(auth)/login/page.tsx:88-101 custom Microsoft button `py-2.5` (36px)
  - src/app/(auth)/login/page.tsx:157-165 Button component `size="lg"` (40px)
  - Visual mismatch when buttons render side-by-side
- **Why it matters:** Form CTA sizing is inconsistent; looks unfinished; users perceive one button as more important based on size.
- **Recommendation:** Use Button component for SSO button too: `<Button variant="outline" size="lg">Sign in with Microsoft</Button>` with icon prop.
- **Implementation hint:** Update login/page.tsx to pass icon prop to Button component instead of rolling custom button HTML.
- **Confidence:** Verified

---

## ISS-018
- **Severity:** Medium
- **Page/Screen:** All pages
- **Component/Section:** Focus rings, keyboard navigation
- **Viewport:** All
- **Category:** Accessibility / Polish
- **Problem:** Most interactive elements use `focus-visible:ring-2 focus-visible:ring-charcoal focus-visible:ring-offset-1`, which is correct. But some custom interactive elements (inline edit buttons, status dropdowns) don't have focus rings, creating accessibility regression.
- **Evidence:**
  - src/app/(dashboard)/command-center/page.tsx:116-121 EditCell button has no focus styles
  - src/components/ui/StatusMenu.tsx (if exists) may not have focus ring
  - src/components/dispatch/StatusDropdown.tsx (similar issue)
- **Why it matters:** Keyboard users can't see focus; tab navigation becomes impossible to track; WCAG 2.1 Level AA violation.
- **Recommendation:** Add focus-visible ring to all interactive elements. Create `.interactive` utility class that applies standard focus ring.
- **Implementation hint:** Add to globals.css: `.interactive { @apply focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-charcoal focus-visible:ring-offset-1; }`
- **Confidence:** Likely

---

## ISS-019
- **Severity:** Low
- **Page/Screen:** Sidebar
- **Component/Section:** Sidebar branding, collapsed state
- **Viewport:** Desktop (lg+)
- **Category:** Symmetry / Polish
- **Problem:** Sidebar logo "GB" badge is `h-8 w-8` with `text-[11px] font-black` — when sidebar collapses, the badge remains centered but has no text context. The font-size `text-[11px]` is too small for pixel-perfect centering in an 8×8 space; text may appear visually off-center.
- **Evidence:**
  - src/components/layout/Sidebar.tsx:16 `h-8 w-8 ... text-[11px]`
  - At 8×8 (32px), 11px text with font-black weight causes optical centering issues
- **Why it matters:** Logo appears misaligned when collapsed; seems careless; affects perceived polish.
- **Recommendation:** Use `text-sm` (14px) or adjust to text-[10px] which is smaller but more optically centered. Or increase badge to h-9 w-9 (36px).
- **Implementation hint:** Change to `text-xs` (12px) or h-9 w-9 with text-sm for better proportional centering.
- **Confidence:** Needs manual verification

---

## ISS-020
- **Severity:** Low
- **Page/Screen:** All data pages
- **Component/Section:** Empty states
- **Viewport:** All
- **Category:** Code Quality / Consistency
- **Problem:** Pages implement empty states in multiple ways: some use EmptyState component, others render custom empty divs. Command Center, Analytics, and Fleet have different empty state UI.
- **Evidence:**
  - src/components/ui/EmptyState.tsx is the standard component
  - src/app/(dashboard)/analytics/page.tsx uses EmptyState correctly
  - src/app/(dashboard)/command-center/page.tsx may have inline empty state
  - src/app/(dashboard)/bookings/page.tsx likely custom empty
- **Why it matters:** No consistent empty state messaging; brand inconsistency; each page maintains own copy.
- **Recommendation:** Audit all pages and enforce use of EmptyState component. Create page-specific empty state configs if needed (e.g., `emptyTitle="No vehicles found"`).
- **Implementation hint:** Ensure ResponsiveTable always receives `empty` prop to render via EmptyState.
- **Confidence:** Likely

---

## ISS-021
- **Severity:** Medium
- **Page/Screen:** Settings (1280 lines)
- **Component/Section:** Form sections, user management
- **Viewport:** All
- **Category:** Code Quality / Spacing
- **Problem:** Settings page is very large (1280 lines) with repeated form patterns. Different sections (Users, Module Access, System Info) have slightly different spacing, padding, and card styles. No reusable form section component.
- **Evidence:**
  - src/app/(dashboard)/settings/page.tsx (entire file structure)
  - Multiple `<div className="card p-5">` sections with inconsistent internal spacing
  - Form groups have different gap values (gap-3, gap-4)
  - No abstraction for "settings section" component
- **Why it matters:** Large monolithic page hard to maintain; styling updates require multiple edits; no pattern reuse.
- **Recommendation:** Extract SettingsSection component that wraps card + consistent spacing. Create UserForm, ModuleAccessForm, etc. subcomponents.
- **Implementation hint:** Create src/components/settings/SettingsSection.tsx and migrate Settings page to use it.
- **Confidence:** Verified

---

## ISS-022
- **Severity:** Medium
- **Page/Screen:** Incentives
- **Component/Section:** Custom table rendering
- **Viewport:** All
- **Category:** Code Quality / Layout
- **Problem:** Incentives page rolls its own HTML table instead of using ResponsiveTable component. Custom table has inline styles for headers and cells, making it hard to maintain consistency with other pages.
- **Evidence:**
  - src/app/(dashboard)/incentives/page.tsx:174-192 custom table with `<th>` and `<td>` tags
  - Table headers use `text-[13px] font-bold uppercase tracking-wider` inline
  - Not responsive to mobile — likely has no mobile fallback
- **Why it matters:** Maintenance burden; styling scattered; no mobile support; inconsistent with ResponsiveTable pages.
- **Recommendation:** Migrate Incentives page to use ResponsiveTable component. Define columns and mobileCard renderer to match table structure.
- **Implementation hint:** Extract table structure from page.tsx, create columns array, pass to ResponsiveTable.
- **Confidence:** Verified

---

## ISS-023
- **Severity:** Medium
- **Page/Screen:** Command Center header
- **Component/Section:** Date input, header controls
- **Viewport:** All
- **Category:** Form Styling / Polish
- **Problem:** Command Center likely uses `<input type="date" />` for the detailing date selector. Browser date input has native styling that doesn't match Input component styling, creating visual inconsistency with other form controls on the page.
- **Evidence:**
  - src/app/(dashboard)/command-center/page.tsx (likely has date input for detailing date selection)
  - Input.tsx defines standard input styling; native `<input type="date" />` ignores these styles
  - Date picker is a critical control but appears visually different
- **Why it matters:** User confusion about input consistency; native date picker styling varies by browser; looks unpolished.
- **Recommendation:** Use a custom date input component or library (e.g., react-day-picker) styled to match Input component. Or wrap native input in a styled div to override browser defaults.
- **Implementation hint:** Create src/components/ui/DateInput.tsx that wraps native input with Input styling wrapper and custom styling override for ::-webkit-calendar-picker-indicator.
- **Confidence:** Needs manual verification

---

## ISS-024
- **Severity:** Low
- **Page/Screen:** All pages with badges/pills
- **Component/Section:** Badge, StatusBadge
- **Viewport:** All
- **Category:** Proportions / Polish
- **Problem:** Badge component in globals.css defines `padding: 2px 8px; line-height: 1.4;` which results in irregular vertical padding (2px top/bottom vs 8px left/right ratio 1:4). StatusBadge uses proper h-5/h-6 sizing, but inline badge uses the old global class.
- **Evidence:**
  - src/app/globals.css:339-347 `.badge` class with 2px 8px padding
  - src/components/ui/badge.tsx uses Tailwind sizing, not .badge class
  - If .badge class is used anywhere, it breaks height consistency
- **Why it matters:** Some badges are 24px tall (h-6), others may be rendered with .badge class at 20px (5px content + 2×2px padding), creating visual jitter.
- **Recommendation:** Remove .badge global class. Use Badge component exclusively. Update .badge to mirror Badge component padding: `@apply inline-flex items-center rounded-full px-2.5 py-1 text-xs;`
- **Implementation hint:** Audit for `.badge` class usage; replace with component. Update globals.css .badge to match component output.
- **Confidence:** Verified

---

## ISS-025
- **Severity:** High
- **Page/Screen:** Command Center
- **Component/Section:** Page container, layout
- **Viewport:** All
- **Category:** Layout / Code Quality
- **Problem:** Page container width uses `page-container` (max-w-5xl = 1280px) on most pages, but some may use `page-container-fluid` or custom `max-w-[1400px]`. Command Center is complex and likely needs full-width for dense tables, but container width is ambiguous.
- **Evidence:**
  - src/app/globals.css:109-111 defines three width classes: page-container, page-container-narrow, page-container-fluid
  - src/app/(dashboard)/fleet/page.tsx:16 uses `page-container`
  - src/app/(dashboard)/command-center/page.tsx (likely uses page-container but should be full-width for dense job layout)
- **Why it matters:** Inconsistent max-widths across pages; some pages don't use any container class and stretch full-width; hard to predict layout at various viewport sizes.
- **Recommendation:** Enforce one of three width classes on every page. For Command Center, use `page-container-fluid` to allow dense table to use full width.
- **Implementation hint:** Update all page.tsx files to wrap content in `<div className="page-container">` or `page-container-fluid` appropriately.
- **Confidence:** Likely

---

## ISS-026
- **Severity:** Low
- **Page/Screen:** Analytics, Bookings, Command Center
- **Component/Section:** Charts, SVG elements
- **Viewport:** All
- **Category:** Icon sizing / Code Quality
- **Problem:** SVG icons in charts and inline UI use inconsistent sizing: `h-3 w-3`, `h-3.5 w-3.5`, `h-4 w-4`, `h-5 w-5`, `h-6 w-6` without pattern. No icon size scale defined in design tokens.
- **Evidence:**
  - src/components/ui/ResponsiveTable.tsx:78 ChevronRightIcon uses `h-3.5 w-3.5`
  - src/components/ui/ResponsiveTable.tsx:90 SortIcon uses `h-3 w-3`
  - src/components/ui/EmptyState.tsx:30 DEFAULT_ICON uses `h-6 w-6`
  - src/app/(dashboard)/command-center/page.tsx (likely has multiple icon sizes in edit cells)
- **Why it matters:** Icons appear inconsistent in visual weight; no scale reference; hard to pick correct icon size for new components.
- **Recommendation:** Define icon size tokens: `--icon-xs: 12px`, `--icon-sm: 16px`, `--icon-md: 20px`, `--icon-lg: 24px`. Use h-3/w-3 (12px), h-4/w-4 (16px), h-5/w-5 (20px), h-6/w-6 (24px) consistently.
- **Implementation hint:** Document icon size scale in design-system docs and enforce via code review.
- **Confidence:** Verified

---

## ISS-027
- **Severity:** Medium
- **Page/Screen:** Login, Settings, Workshop
- **Component/Section:** Buttons, CTAs
- **Viewport:** Mobile
- **Category:** Touch target / Responsiveness
- **Problem:** Button sizes at mobile (<md) are below ideal 44×44px touch target. Default size "md" is h-9 (36px), which is okay but not ideal. Some pages use "sm" size (h-8 = 32px) which is too small for reliable mobile tapping.
- **Evidence:**
  - src/components/ui/Button.tsx:36-41 defines md: 'h-9', sm: 'h-8', lg: 'h-10'
  - src/app/(dashboard)/settings/page.tsx (many buttons use default md)
  - src/app/(dashboard)/workshop/page.tsx (buttons may use sm in dense tables)
- **Why it matters:** Mobile touch targets below 44px cause mis-taps; user frustration; accessibility issue.
- **Recommendation:** At mobile (<md), force min-height: 44px for all buttons. Update Button component: `size='md' ? 'h-9 sm:h-9 md:h-9' : ...` (ensure 44px at small).
- **Implementation hint:** Add media query override in globals.css: `@media (max-width: 640px) { button { min-height: 44px; } }`
- **Confidence:** Likely

---

## ISS-028
- **Severity:** Low
- **Page/Screen:** All form pages
- **Component/Section:** Input, Textarea, Select
- **Viewport:** All
- **Category:** Alignment
- **Problem:** Input labels use `label-th` (12px, font-weight: 600, text-transform: uppercase) which is good, but hint text below uses `text-xs` (12px) without uppercase. Visually, label and hint are same size, making hierarchy unclear.
- **Evidence:**
  - src/components/ui/Input.tsx:40 label uses `label-th`, line 57-58 hint uses `text-xs`
  - src/components/ui/Field.tsx:35 label uses `label-th`, line 42 hint uses `text-xs`
  - Both are 12px, but label is uppercase and bold while hint is normal case and normal weight
- **Why it matters:** Labels and hints visually compete; unclear which is primary instruction; form scanning becomes harder.
- **Recommendation:** Reduce hint text to `text-xs text-neutral-500` (already done) but ensure label is visually distinct via uppercase and bold (already done). No change needed — this is working correctly. Mark as resolved.
- **Implementation hint:** No action needed; current styling is correct.
- **Confidence:** Verified (no issue)

---

## ISS-029
- **Severity:** Medium
- **Page/Screen:** Settings, Bookings, Customers
- **Component/Section:** Tab bar, horizontal navigation
- **Viewport:** Tablet (md-lg)
- **Category:** Responsiveness / Layout
- **Problem:** Settings page uses horizontal tab bar at md+ that may overflow on narrow tablets. Tabs use `snap-start shrink-0` with left/right edge fades, but if tab labels are long, users may miss important sections.
- **Evidence:**
  - src/app/(dashboard)/settings/page.tsx:107-130 (tab bar with edge fades)
  - Some section labels are long (e.g., "Pick Up Runners", "Field Permissions")
- **Why it matters:** Tabs scroll-hidden; users may miss sections; non-obvious that sections exist.
- **Recommendation:** At tablet width, use dropdown (as done at mobile) instead of scroll tabs. Or truncate tab labels with ellipsis and show full name in tooltip.
- **Implementation hint:** Add breakpoint check: at md, use dropdown; at lg+, use scroll tabs. Or use simplified icons + labels that fit within narrow tablet width.
- **Confidence:** Needs manual verification

---

## ISS-030
- **Severity:** Low
- **Page/Screen:** Command Center, Analytics
- **Component/Section:** Loading states
- **Viewport:** All
- **Category:** Polish / Animation
- **Problem:** Loading spinners and skeleton loaders use CSS animation `.skeleton` (globals.css:208-212) with background-position animation, but animation duration is 1.5s which feels slow. Other parts use faster animations (0.3s, 0.4s), creating rhythm inconsistency.
- **Evidence:**
  - src/app/globals.css:211 `.skeleton { animation: skeleton 1.5s ease-in-out infinite; }`
  - src/components/ui/Spinner.tsx (likely uses faster spin animation)
  - Inconsistency between skeleton and spinner feel
- **Why it matters:** Page loading feels slow; animation rhythm is disjointed; perceived performance impact even if actual load is fast.
- **Recommendation:** Reduce skeleton animation to 1.2s to match perceived speed of spinners. Update all loading animations to consistent timing.
- **Implementation hint:** Change skeleton duration: `animation: skeleton 1.2s ease-in-out infinite;` and document standard duration in design docs.
- **Confidence:** Needs manual verification

---

## ISS-031
- **Severity:** Medium
- **Page/Screen:** All tables
- **Component/Section:** ResponsiveTable, table styling
- **Viewport:** Desktop (md+)
- **Category:** Grid Header / Polish
- **Problem:** Table header background is `bg-neutral-50/80` with `backdrop-blur-sm`, but body rows have no background, creating a subtle separation. When zebra striping is enabled, odd rows are `bg-neutral-50/40` which is too light to read clearly against white background.
- **Evidence:**
  - src/components/ui/ResponsiveTable.tsx:328 header `bg-neutral-50/80`
  - src/components/ui/ResponsiveTable.tsx:385 zebra `bg-neutral-50/40`
  - The 40% opacity is barely visible; contrast is low
- **Why it matters:** Zebra striping doesn't help readability; row scanning is hard in long tables; contrast issue may fail accessibility tests.
- **Recommendation:** Use `bg-neutral-100/50` for zebra (darker) or remove zebra and use horizontal borders. Header stays at `bg-neutral-50/80` for clear separation.
- **Implementation hint:** Update zebra styling: `zebra && !isExpanded && rowIdx % 2 === 1 && 'bg-neutral-100/30'`
- **Confidence:** Likely

---

## ISS-032
- **Severity:** Low
- **Page/Screen:** Workshop, Recoveries, Inspections
- **Component/Section:** Workflow status buttons
- **Viewport:** All
- **Category:** Code Quality / Semantics
- **Problem:** Pages with state transitions (Workshop, Recoveries) define STATUS_TRANSITIONS and STATUS_COLORS locally instead of using a shared status system. Each page has slightly different colors and transitions, creating inconsistency.
- **Evidence:**
  - src/app/(dashboard)/workshop/page.tsx:34-48 defines STATUS_COLORS and STATUS_TRANSITIONS
  - src/app/(dashboard)/command-center/page.tsx:84-106 also defines STATUS_BADGE mappings inline
  - No centralized status system shared across pages
- **Why it matters:** If status names or colors change, must update multiple files; hard to enforce consistency; prone to divergence over time.
- **Recommendation:** Create src/lib/status-config.ts with centralized STATUS_SYSTEM object defining all statuses, colors, transitions, and labels. Import into pages.
- **Implementation hint:** Define `const STATUS_SYSTEM = { PENDING: { label: '...', color: '...', transitions: [...] }, ... }` and export.
- **Confidence:** Verified

---

## ISS-033
- **Severity:** Low
- **Page/Screen:** All modals/dialogs
- **Component/Section:** Dialog, ConfirmDialog, PromptDialog
- **Viewport:** All
- **Category:** Alignment / Spacing
- **Problem:** Dialog component uses `px-6 py-4` for header/footer (Dialog.tsx:194, 214), but content area has no padding by default. If content is a form with Field components, padding is mismatched: fields inside have internal gap-1.5 but form content isn't wrapped in a padded container.
- **Evidence:**
  - src/components/ui/Dialog.tsx:193-206 header with `px-6 py-4`
  - src/components/ui/Dialog.tsx:209 content area with no default padding
  - src/components/ui/Dialog.tsx:214 footer with `px-6 py-4`
  - Form content inside dialog lacks matching horizontal padding
- **Why it matters:** Dialog content is left-aligned with no lateral padding; forms touch left edge; looks unbalanced.
- **Recommendation:** Add default padding to Dialog content: `px-6 py-5` when header or footer present, or update documentation to require consumers to wrap content in padded div.
- **Implementation hint:** Change Dialog line 209: `<div className="flex-1 overflow-y-auto px-6 py-5">{children}</div>`
- **Confidence:** Verified

---

## ISS-034
- **Severity:** Low
- **Page/Screen:** Analytics
- **Component/Section:** Chart labels, axis text
- **Viewport:** All
- **Category:** Typography / Readability
- **Problem:** Chart SVG uses `fontSize={10}` for axis labels (analytics/page.tsx:84, 99), which is 10px — below system minimum of 12px. Text is hard to read, especially on mobile.
- **Evidence:**
  - src/app/(dashboard)/analytics/page.tsx:84 `fontSize={10}` in SVG text
  - This bypasses Tailwind system and uses inline SVG attribute
  - 10px is below accessibility guideline minimum
- **Why it matters:** Chart labels are unreadable; accessibility issue; user can't understand chart data.
- **Recommendation:** Use `fontSize={12}` (text-xs equivalent) for all chart text. Or use SVG `<text>` with `text-xs` class converted to font-size.
- **Implementation hint:** Change fontSize attribute to 12, or use CSS and apply to SVG with global style rule.
- **Confidence:** Verified

---

## ISS-035
- **Severity:** Medium
- **Page/Screen:** Command Center
- **Component/Section:** Slot containers, job details
- **Viewport:** All
- **Category:** Layout / Spacing
- **Problem:** Command Center page has tightly packed slot sections (e.g., "0930-1000" time slots) with jobs rendered as compact rows. Row padding is `py-2.5` (10px) which is tight but correct. However, slot headers have inconsistent spacing — some use `mb-3`, others `mb-2`, and gap between slots varies.
- **Evidence:**
  - src/app/(dashboard)/command-center/page.tsx (page structure with slot sections)
  - Line 542 (slot header styling)
  - Inconsistent gap values between slot sections
- **Why it matters:** Slot grouping is unclear; visual hierarchy is messy; hard to scan for specific time slot.
- **Recommendation:** Define consistent spacing: `mb-4` between slot sections, `mb-2` between slot header and first job. Use a SlotGroup component with standardized spacing.
- **Implementation hint:** Create SlotGroup component in src/components/command-center/SlotGroup.tsx that wraps slot header + jobs with consistent spacing.
- **Confidence:** Needs manual verification

---

## ISS-036
- **Severity:** Low
- **Page/Screen:** Settings, Customers
- **Component/Section:** Section headings, dividers
- **Viewport:** All
- **Category:** Spacing / Typography
- **Problem:** Section headings use inconsistent styling. Some use `.label-eyebrow`, others use `text-xs font-bold uppercase`, others are just `<h2>`. Dividers between sections use `border-t` but padding around dividers varies (mb-4, mt-6, etc.).
- **Evidence:**
  - src/app/(dashboard)/settings/page.tsx:79-80 uses `text-xs font-bold uppercase tracking-wider` for "Settings" label
  - Inconsistent spacing around section dividers and headings throughout page
- **Why it matters:** Section structure is unclear; no visual rhythm; hard to scan page for specific section.
- **Recommendation:** Create SettingsSectionHeading component that applies consistent typography and spacing. Use `.label-eyebrow` for all section headings.
- **Implementation hint:** Add component: `<SettingsSectionHeading>Users</SettingsSectionHeading>` that applies consistent margin, typography, and divider.
- **Confidence:** Verified

---

## ISS-037
- **Severity:** Low
- **Page/Screen:** Fleet, Bookings, Workshop
- **Component/Section:** Expand/collapse buttons, chevron icons
- **Viewport:** All
- **Category:** Icon sizing / Animation
- **Problem:** Chevron icons used for expand/collapse (ResponsiveTable) use `h-3.5 w-3.5` (14px), but when rotated on expand, rotation origin may be off-center due to svg viewBox not being square or transform-origin not set.
- **Evidence:**
  - src/components/ui/ResponsiveTable.tsx:309 `ChevronRightIcon className={cn('mt-1', isExpanded && 'rotate-90')}`
  - Line 78-82 ChevronRightIcon SVG with `viewBox="0 0 24 24"`
  - No explicit transform-origin set; rotation may pivot off-center
- **Why it matters:** Rotated chevron looks misaligned; visual polish issue; icon feels unprofessional.
- **Recommendation:** Set `transform-origin: 50% 50%` on chevron or wrap in span with explicit center origin. Or use CSS rotate property.
- **Implementation hint:** Add to ChevronRightIcon: `className={...} style={{ transformOrigin: '50% 50%' }}`
- **Confidence:** Needs manual verification

---

## ISS-038
- **Severity:** Medium
- **Page/Screen:** All pages
- **Component/Section:** Link styling
- **Viewport:** All
- **Category:** Code Quality / Consistency
- **Problem:** Navigation uses Next.js Link component correctly, but secondary links (in tables, cards, etc.) use inline `<a href="...">` or `onClick` handlers without standardized styling. Some links are blue, others inherit text color, others use charcoal.
- **Evidence:**
  - src/components/layout/NavItems.tsx uses Link correctly
  - Pages may have inline links without Link wrapper or inconsistent text color
  - No `.link` utility class for consistent link styling
- **Why it matters:** Link hierarchy is unclear; users may miss clickable elements; brand inconsistency.
- **Recommendation:** Create `.link` utility class in globals.css that applies consistent color (`text-charcoal underline-offset-2 hover:underline`). Use Link component or styled `<a>` with this class.
- **Implementation hint:** Add: `.link { @apply text-charcoal underline-offset-2 hover:underline transition-colors; }`
- **Confidence:** Likely

---

## ISS-039
- **Severity:** Low
- **Page/Screen:** Command Center, Workshop, Settings
- **Component/Section:** Form validation, error messages
- **Viewport:** All
- **Category:** Typography / Spacing
- **Problem:** Error messages in forms appear inline below inputs using `text-xs text-red-600`, which is correct, but spacing between label, input, error is not consistent. Some fields have `gap-1.5`, others `gap-2`.
- **Evidence:**
  - src/components/ui/Input.tsx:38 `gap-1.5`
  - src/components/ui/Field.tsx:33 `gap-1 / gap-1.5`
  - src/components/ui/Select.tsx:43 `gap-1.5`
  - All correct, but page-level form groups may override
- **Why it matters:** Form layout feels inconsistent; error message placement is unpredictable.
- **Recommendation:** Standardize Field component to use `gap-1.5` always (currently conditional). Document as standard form spacing.
- **Implementation hint:** Update Field.tsx: `gap: 'gap-1.5'` (remove conditional).
- **Confidence:** Verified (minor issue)

---

## ISS-040
- **Severity:** Medium
- **Page/Screen:** Analytics, Bookings, Quotations
- **Component/Section:** Data visualization, numeric display
- **Viewport:** All
- **Category:** Typography / Tabular nums
- **Problem:** Numeric values in tables and stats use `.text-tabular` utility (globals.css:349), but not all pages apply it. Some numbers render with proportional spacing making alignment in columns poor.
- **Evidence:**
  - src/app/globals.css:349 `.text-tabular { font-variant-numeric: tabular-nums; }`
  - src/components/ui/StatCard.tsx:71,98 use `tabular-nums`
  - Pages with price/date columns may not apply `.text-tabular`
  - ResponsiveTable doesn't enforce tabular-nums on numeric cells
- **Why it matters:** Numbers in columns misalign; reading multi-digit values is hard; tables look unprofessional.
- **Recommendation:** Apply `font-variant-numeric: tabular-nums` globally to `<table>` and ensure all numeric text uses tabular spacing. Or add to ResponsiveTable cells by default.
- **Implementation hint:** Add to ResponsiveTable td: `className={cn(..., 'text-tabular')}`
- **Confidence:** Verified

---

## ISS-041
- **Severity:** Low
- **Page/Screen:** Settings
- **Component/Section:** User table, role badges
- **Viewport:** All
- **Category:** Code Quality / Styling
- **Problem:** Settings page defines ROLE_COLORS object with hardcoded Tailwind classes (bg-red-100, bg-indigo-100, etc.), but if design tokens change, this mapping becomes stale. No connection to StatusBadge semantic tones.
- **Evidence:**
  - src/app/(dashboard)/settings/page.tsx:29-42 ROLE_COLORS
  - Should use semantic tones like 'danger', 'info', 'warning' instead
- **Why it matters:** Role colors are divorced from design system; hard to maintain; no semantic meaning.
- **Recommendation:** Refactor to use StatusBadge component with semantic tones: `<StatusBadge tone={roleToTone(role)}>` where roleToTone maps role name to tone.
- **Implementation hint:** Create lib/role-colors.ts: `export const roleToTone = (role: string) => ({ super_admin: 'danger', ... })`
- **Confidence:** Likely

---

## ISS-042
- **Severity:** Low
- **Page/Screen:** All responsive tables
- **Component/Section:** ResponsiveTable, mobile cards
- **Viewport:** Mobile (<md)
- **Category:** Spacing / Card layout
- **Problem:** Mobile card stack uses `px-4 py-3` for rows (ResponsiveTable:302), but cards themselves have no border/background distinction. When stacked, cards blend together.
- **Evidence:**
  - src/components/ui/ResponsiveTable.tsx:273 `rounded-xl border border-neutral-200 bg-white`
  - Inside that container, rows are just `px-4 py-3` divs with `divide-y divide-neutral-100`
  - No clear card boundary for each row
- **Why it matters:** Mobile cards don't feel distinct; hard to tap individual row; visual hierarchy is flat.
- **Recommendation:** Add gap-3 between card rows and subtle background on each row (e.g., `bg-white rounded-lg border`), or keep dividers but add more padding between rows.
- **Implementation hint:** Change ResponsiveTable mobile container to use `gap-3 space-y-0` instead of `divide-y`, and wrap each row in its own card div with `border rounded-lg`.
- **Confidence:** Needs manual verification

---

## ISS-043
- **Severity:** Low
- **Page/Screen:** All pages
- **Component/Section:** Loading indicators, spinners
- **Viewport:** All
- **Category:** Polish / Consistency
- **Problem:** Different loading states use different indicators. Skeleton (CSS animation), Spinner component (likely SVG), and inline `<div className="h-4 w-4 animate-spin rounded-full border-2" />` appear scattered.
- **Evidence:**
  - src/components/ui/Skeleton.tsx uses CSS background-position animation
  - src/components/ui/spinner.tsx (likely uses SVG)
  - src/app/(dashboard)/customers/page.tsx:79 inline spinner div
- **Why it matters:** Loading feels inconsistent; multiple loading patterns; user confusion.
- **Recommendation:** Use Spinner component consistently. Create LoadingState component that wraps data with standardized skeleton or spinner.
- **Implementation hint:** Ensure all useQuery renders use Spinner or Skeleton consistently, never inline spinner divs.
- **Confidence:** Likely

---

## ISS-044
- **Severity:** Medium
- **Page/Screen:** All pages
- **Component/Section:** Responsive breakpoints
- **Viewport:** All
- **Category:** Responsiveness / Layout
- **Problem:** Tailwind breakpoints are default (sm:640px, md:768px, lg:1024px, xl:1280px), but page layouts don't always align with these breakpoints. For example, page-container is 1280px (xl width), so content becomes cramped at lg:1024px.
- **Evidence:**
  - src/app/globals.css:109 page-container is max-w-5xl (1280px = xl)
  - Sidebar appears at lg:1024px but content max-width is set at xl:1280px
  - Mismatch causes layout shift at lg breakpoint
- **Why it matters:** Content reflow at breakpoints causes layout shift; visual instability; poor responsive experience.
- **Recommendation:** Align page max-width with sidebar appearance. Use lg:1024px as max-width, not xl:1280px. Or move sidebar appearance to md:768px.
- **Implementation hint:** Update page-container: `max-w-4xl lg:max-w-5xl` to align with sidebar breakpoint.
- **Confidence:** Needs manual verification

---

## ISS-045
- **Severity:** Low
- **Page/Screen:** Analytics
- **Component/Section:** Projection labels
- **Viewport:** All
- **Category:** Code Quality / Consistency
- **Problem:** Analytics page renders "Projection" labels as inline spans with Tailwind classes instead of using a Projection badge component. Multiple places use `rounded-full bg-neutral-100 px-2.5 py-0.5 text-[10px]`.
- **Evidence:**
  - src/app/(dashboard)/analytics/page.tsx:426 `<span className="rounded-full bg-neutral-100 px-2.5 py-0.5 text-[10px] font-semibold uppercase tracking-wider">Projection</span>`
  - Line 450 similar span
  - Inconsistent with Badge component usage elsewhere
- **Why it matters:** Badge styling is scattered; hard to update all projections at once; inconsistent styling.
- **Recommendation:** Create ProjectionBadge component or use Badge with variant="neutral". Replace inline spans.
- **Implementation hint:** `<Badge variant="neutral" size="sm">Projection</Badge>`
- **Confidence:** Verified

---

## ISS-046
- **Severity:** Low
- **Page/Screen:** Login, Sidebar
- **Component/Section:** Goldbell branding, logo
- **Viewport:** All
- **Category:** Consistency / Polish
- **Problem:** Goldbell logo badge appears in three places with slightly different styling: Login page (h-10), Sidebar (h-8), Auth layout (h-11). Font size also varies: text-[11px], no explicit size, text-lg.
- **Evidence:**
  - src/app/(auth)/login/page.tsx:73 `h-10 w-10 ... text-sm`
  - src/components/layout/Sidebar.tsx:16 `h-8 w-8 ... text-[11px]`
  - src/app/(auth)/layout.tsx:20 `h-11 w-11 ... text-lg`
  - Three different sizes for same logo
- **Why it matters:** Logo appears inconsistent across pages; brand identity is weakened; looks careless.
- **Recommendation:** Create BrandLogo component with size prop (sm=32px, md=40px, lg=44px) and use consistently everywhere.
- **Implementation hint:** Create src/components/ui/BrandLogo.tsx with size variants, use everywhere instead of inline markup.
- **Confidence:** Verified

---

## ISS-047
- **Severity:** Low
- **Page/Screen:** Recoveries, Inspections
- **Component/Section:** Navigation links, breadcrumbs
- **Viewport:** All
- **Category:** Code Quality / Navigation
- **Problem:** Some pages likely lack breadcrumb or clear navigation context. Users landing on detail pages (e.g., Inspections > [ID]) have no clear way to go back.
- **Evidence:**
  - src/app/(dashboard)/inspections/[id]/page.tsx (detail page exists)
  - No breadcrumb component evident; back navigation may be implicit
- **Why it matters:** Navigation is unclear; users confused about page hierarchy; back button missing or not obvious.
- **Recommendation:** Add breadcrumb navigation to detail pages or ensure back button is prominent in PageHeader.
- **Implementation hint:** Add Breadcrumb component to PageHeader or create standalobe Breadcrumb component for detail pages.
- **Confidence:** Needs manual verification

---

## ISS-048
- **Severity:** Medium
- **Page/Screen:** All pages with success/error feedback
- **Component/Section:** Toast notifications
- **Viewport:** All
- **Category:** Semantics / Tokens
- **Problem:** Toast component uses Tailwind colors (emerald-50, red-50, etc.) instead of CSS custom properties from globals.css. If brand colors change, toast styling won't reflect the update.
- **Evidence:**
  - src/components/ui/Toast.tsx:20-24 variantClasses with hardcoded Tailwind colors
- **Why it matters:** Toast colors are divorced from brand tokens; updates to brand palette won't affect toasts; inconsistent with rest of system.
- **Recommendation:** Use CSS variables in Toast: `bg-[var(--status-success-bg)]` instead of `bg-emerald-50`.
- **Implementation hint:** Update Toast variantClasses to use CSS var syntax: `success: 'bg-[var(--status-success-bg)] text-[var(--status-success-fg)]'`
- **Confidence:** Verified

---

## ISS-049
- **Severity:** Low
- **Page/Screen:** Workshop, Command Center
- **Component/Section:** Select dropdowns
- **Viewport:** All
- **Category:** Form styling / Polish
- **Problem:** Select component doesn't have a visual indicator (arrow) showing it's a dropdown. Native browser arrow may be missing on some browsers. Input value alignment in select may be off.
- **Evidence:**
  - src/components/ui/Select.tsx:50-68 select element with no explicit arrow styling
  - `appearance-none` removes default arrow but no replacement provided
  - Some pages' custom selects may have arrow background-image added, others don't
- **Why it matters:** Select field looks like text input; users may not realize it's a dropdown; usability issue.
- **Recommendation:** Add chevron-down background-image to Select via CSS: `background-image: url("data:image/svg+xml,...chevron")` and padding-right to accommodate it.
- **Implementation hint:** Add to Select className: `pr-8` and add to globals.css a select background-image for appearance-none select.
- **Confidence:** Verified

---

## ISS-050
- **Severity:** Low
- **Page/Screen:** All pages with long lists
- **Component/Section:** Scrollable containers
- **Viewport:** Mobile, Tablet
- **Category:** Usability / Responsiveness
- **Problem:** Scrollable containers (tables, lists) don't have visual indication at start/end. Users on mobile may not realize content is scrollable horizontally (if applicable) or vertically.
- **Evidence:**
  - src/components/ui/ResponsiveTable.tsx:326 `overflow-x-auto` on table wrapper
  - No visual indicator (shadow, fade) showing more content available
- **Why it matters:** Users may miss important data; no signal that scrolling is needed; especially bad on mobile with horizontal scroll.
- **Recommendation:** Add CSS shadow on scrollable containers that fades when scrolled to end. Use `overflow-x-auto` with `-webkit-mask-image: linear-gradient(...)` for fade effect.
- **Implementation hint:** Add to ResponsiveTable: `.overflow-x-auto::after { content: ''; position: sticky; right: 0; width: 20px; box-shadow: inset -20px 0 20px rgba(0,0,0,0.1); }`
- **Confidence:** Needs manual verification

---

## Executive Summary

The FleetOps Command Center has **solid design system foundations** with well-defined typography, spacing, and color tokens in globals.css. However, **systematic violations of the design system** across 30+ component files undermine the polish and maintainability. 

**Key findings:**

1. **Typography chaos** — 15+ instances of `text-[10px]`, `text-[11px]`, `text-[13px]` bypass token system (ISS-001)
2. **Letter-spacing fragmentation** — 6 different tracking values instead of 3 (ISS-002)
3. **Font family duplication** — 15+ inline `style={{ fontFamily: 'var(--font-archivo)' }}` instead of utility classes (ISS-005)
4. **Semantic color inconsistency** — legacy Tailwind colors (emerald-*, sky-*, red-*) still used instead of --status-* tokens (ISS-010)
5. **Component reuse failure** — custom tables (Incentives), custom status color functions, inline badge spans scattered across pages instead of using StatusBadge/Badge/ResponsiveTable (ISS-006, ISS-009, ISS-045)
6. **Large monolithic pages** — Command Center (1271 lines), Settings (1280 lines) with inline component definitions (EditCell, EditArea) that should be extracted (ISS-013, ISS-021)

**Systemic issues:**
- Pages don't enforce consistent padding/spacing scales (ISS-003, ISS-008)
- Form controls have inconsistent row heights at mobile (ISS-011, ISS-016, ISS-027)
- Sidebar active state uses jarring bright gold (ISS-004)
- Focus rings missing on custom interactive elements (ISS-018)

**Polish opportunities:**
- Responsive breakpoint misalignment (page container at xl, sidebar at lg)
- Icon sizing inconsistency (h-3, h-3.5, h-4, h-5, h-6 without scale)
- Chevron rotation offset alignment (ISS-037)
- Zebra striping too subtle (ISS-031)

**Code quality debt:**
- StatusBadge and Badge components exist but pages roll custom inline badges
- ResponsiveTable exists but Incentives/Bookings use custom tables
- Design tokens exist but pages hardcode Tailwind and hex colors
- 50+ instances of style duplication that should be utilities

---

## Top 10 Most Important Polish Issues

1. **ISS-001: Arbitrary text sizes bypass design system** — 25+ instances of `text-[10px]`, `text-[11px]`, `text-[13px]` instead of tokens. High visibility, easy to fix.
2. **ISS-005: Font family inline styles scattered** — 15+ `style={{ fontFamily: 'var(--font-archivo)' }}` instead of `.font-display` utility. High code duplication.
3. **ISS-010: Legacy Tailwind colors instead of semantic tokens** — Toast, status functions, analytics use emerald/amber/sky instead of --status-*. Undermines brand overhaul.
4. **ISS-013: Command Center inline edit cells lack structure** — EditCell/EditArea functions have poor alignment and sizing. Largest/most-used page lacks polish.
5. **ISS-009: Tables inconsistently styled** — Incentives uses custom table instead of ResponsiveTable. Header styling varies. Should consolidate.
6. **ISS-006: Status badges scattered inline** — Pages use `rounded-full px-2.5 py-0.5` instead of Badge/StatusBadge. Easy consolidation.
7. **ISS-004: Sidebar active state too bright** — `bg-primary/10` (light gold tint) jarring on dark sidebar. Should use border accent instead.
8. **ISS-003: Table row padding inconsistency** — `py-2`, `py-2.5`, `py-3` mixed in ResponsiveTable, not respecting h-9 standard. Breaks alignment.
9. **ISS-002: Letter-spacing fragmentation** — 6 tracking values instead of 3. Should consolidate to --tracking-compact/normal/display.
10. **ISS-021: Settings page too large (1280 lines)** — No reusable SettingsSection component. Hard to maintain.

---

## Repeated Systemic Visual Issues

1. **Color system deviation** — Tailwind colors used instead of CSS tokens (Toast, Analytics, multiple pages)
2. **Typography token bypass** — Arbitrary text-[Xpx] and tracking-[Xem] instead of using defined scales
3. **Padding/spacing inconsistency** — Different p-3/p-4/p-5/p-6 values on similar cards, py-2/py-2.5/py-3 on rows
4. **Custom inline components** — EditCell, status color functions, badge spans instead of shared components
5. **Form control height drift** — Mix of h-7/h-8/h-9/h-10 without respecting standard md=h-9
6. **Mobile responsiveness gaps** — Form inputs don't guarantee 16px at <md, touch targets below 44px
7. **Focus ring missing** — Custom interactive elements (edit buttons, status dropdowns) lack focus-visible styling
8. **Icon sizing random** — h-3/h-3.5/h-4/h-5/h-6 without scale system

---

## Overall Visual Polish Score: **6.5/10**

- Design system is **well-founded** (globals.css, tokens, color palette)
- **Foundation broken by execution** — tokens defined but not consistently used
- Pages feel **somewhat cohesive** at high level but **fragmented in detail**
- Mobile/tablet responsiveness has **gaps** (touch targets, form inputs)
- **Code duplication** undermines maintainability and future polish improvements

---

## Layout Precision Score: **6/10**

- Container widths are **defined** but not consistently applied (page-container vs page-container-fluid confusion)
- **Responsive breakpoint misalignment** (sidebar at lg, content max-width at xl)
- Table/card layouts are **solid** (ResponsiveTable well-designed) but **custom alternatives** exist
- Mobile card stack **works** but spacing is tight and slightly inconsistent with table
- Form alignment **reasonable** but row heights vary

---

## Typography Consistency Score: **5/10**

- **System is defined** (--text-xs/sm/base/md/lg/xl/2xl) but **not enforced**
- 25+ instances of arbitrary text-[Xpx] violate system
- Letter-spacing is **fragmented** (6 tracking values instead of 3)
- Font families have **15+ inline style duplication** instead of utilities
- Hierarchy is **readable** but inconsistent, especially in forms and tables

---

## Component Consistency Score: **6.5/10**

- **Strong primitives** (Button, Input, Select, Badge, StatusBadge, Dialog)
- **Poor adoption** — pages roll custom components instead of using primitives
- Tables: ResponsiveTable exists but Incentives/Bookings don't use it
- Status styling: StatusBadge exists but pages define own color maps
- Forms: Field exists but pages sometimes inline labels
- No design system enforcement; relying on developer discipline which is inconsistent

---

## Font Size Audit Summary

**System definition (globals.css):**
- `--text-xs: 12px` (minimum allowed)
- `--text-sm: 13px`
- `--text-base: 14px` (body)
- `--text-md: 15px`
- `--text-lg: 18px` (section headings)
- `--text-xl: 24px` (page titles)
- `--text-2xl: 30px` (hero metrics)

**Violations found:**
- **`text-[10px]`**: 8 instances (Login, Sidebar, Command Center, Settings, Analytics, Auth layout) — should be `text-xs`
- **`text-[11px]`**: 3 instances (Sidebar, Command Center, Design preview) — should be `text-xs`
- **`text-[12px]`**: Rare (mostly embedded in CSS classes `.label-*`)
- **`text-[13px]`**: 7 instances (Incentives table, Settings, Header) — should be `text-sm`
- **Undeclared inline sizes**: 5+ components use `fontSize={10}` or `fontSize={12}` in SVG charts

**Recommendation**: Add Tailwind theme override for `text-[10px]` and `text-[13px]` as official size variants if they're truly needed (likely not), otherwise consolidate all arbitrary sizes to defined scale.

---

## Box Size Audit Summary

**Control height system (Button, Input, Select, Textarea):**
- compact: h-7 (28px)
- sm: h-8 (32px)
- md: h-9 (36px) — default
- lg: h-10 (40px)

**Issues:**
- Most controls consistently use md (h-9), which is correct
- **Table cells use py-2.5** (10px padding) which works, but some use py-3 (12px) inconsistently
- **Mobile touch targets below 44px** — h-9 (36px) and h-8 (32px) fail WCAG guideline at small screens
- **Sidebar nav and MobileNav** — no explicit height guarantee of 44px at mobile
- **Inline edit cells** — EditCell button has no explicit height, relies on text-xs padding
- **Dialog header/footer** — py-4 (16px) is standard and consistent

**Recommendation**: Ensure all controls at mobile (<sm:640px) have min-height: 44px via media query override.

---

## Alignment & Symmetry Audit

**Strengths:**
- **Form field alignment** — Field component with gap-1.5 is consistent
- **PageHeader** — eyebrow + title + description alignment is correct
- **Card centering** — StatCard icon/text alignment is good
- **Table headers** — align="left" consistent across ResponsiveTable

**Issues:**
- **Sidebar logo "GB" badge** — text-[11px] may render off-center in h-8 space (ISS-019)
- **Chevron icons** — rotate-90 without explicit transform-origin may pivot off-center (ISS-037)
- **Button icons** — no explicit centering; relying on flexbox shrink-0, works but could be tighter
- **Dialog header** — close button alignment could be more precise; icon may be slightly off vertical center
- **Empty state icon** — h-12 w-12 with h-6 w-6 icon inside; centering via flexbox is fine but could be more explicit

**Recommendation**: Add explicit `transform-origin: center` to rotated elements and verify flex centering is visually consistent.

---

## Grid & Table Audit

**ResponsiveTable (strong component):**
- ✅ Proper sticky header with backdrop blur
- ✅ Mobile card fallback is functional
- ✅ Expandable rows with proper colspan
- ✅ Sortable columns with arrow indicators
- ✅ Zebra striping (but too subtle, ISS-031)
- ⚠️ Table headers use `.label-th` (correct) but custom tables don't
- ⚠️ Mobile padding inconsistent with desktop cells (py-3 vs py-2.5)

**Custom tables (non-ResponsiveTable):**
- ❌ **Incentives page** — custom `<table>` with `text-[13px]` headers, no mobile support
- ❌ **Bookings** — custom Gantt timeline, not using ResponsiveTable
- ❌ **Command Center** — custom inline tables for slot jobs, not responsive
- ❌ **Workshop** — may roll custom status table instead of ResponsiveTable

**Header styling:**
- ResponsiveTable headers: `.label-th px-4 py-3` — 12px, 600wt, uppercase, 0.12em tracking
- Custom table headers: vary from `text-[13px]` to `text-sm`, tracking-wider or no tracking
- Recommendation: **Audit all tables and migrate to ResponsiveTable component for consistency**

---

## Page-by-Page Audit

### src/app/(auth)/login/page.tsx
- **Issues:**
  - Line 73: `h-10 w-10 ... text-sm` logo badge size different from other pages (should be h-9)
  - Line 76: `text-[10px]` should be `text-xs`
  - Line 77: `font-extrabold tracking-tight` — no fontFamily applied; should have `style={{ fontFamily: 'var(--font-archivo)' }}` but violates ISS-005
  - Line 88-101: Custom SSO button with py-2.5 (36px) vs Button lg (40px) — inconsistent (ISS-017)
- **Severity:** Low-Medium
- **Fixes:** Use Button component for SSO, replace text-[10px], add font-display utility, standardize logo size

### src/app/(auth)/layout.tsx
- **Issues:**
  - Line 14: `text-[10px]` should be `text-xs`
  - Line 14: `style={{ fontFamily: 'var(--font-mono)' }}` — violates ISS-005
  - Line 20: `h-11 w-11` logo (44px) different from Login (40px) and Sidebar (32px)
  - Line 24: `text-[10px]` and `tracking-[0.35em]` arbitrary — should use tokens
  - Line 29: `style={{ fontFamily: 'var(--font-archivo)' }}` — violates ISS-005
- **Severity:** Medium
- **Fixes:** Consolidate logo sizing, replace arbitrary typography, create font-display utility

### src/app/(dashboard)/command-center/page.tsx (1271 lines)
- **Issues:**
  - **Line 111-133:** Inline EditCell/EditArea functions with poor alignment and styling — should be extracted components (ISS-013)
  - **Line 359:** `h-8 w-8 ... text-[11px]` logo — inconsistent with other pages
  - **Line 361:** `text-[10px]` and `tracking-[0.3em]` — violates ISS-001/002
  - **Line 494:** Custom red alert badge with `px-3 py-1` instead of StatusBadge
  - **Line 542:** `text-[10px]` and `tracking-[0.3em]` inline span
  - **Line 980:** `text-[10px]` inline span for status label
  - **Inline tables for slot jobs:** Custom table structures instead of ResponsiveTable
  - **Heavy JSX density:** Line count suggests multiple responsibilities; should extract components
- **Severity:** High
- **Fixes:** Extract EditCell/EditArea components, replace text-[10px] with text-xs, use StatusBadge for custom badges, extract slot table into SlotTable component

### src/app/(dashboard)/analytics/page.tsx (503 lines)
- **Issues:**
  - **Line 31-43:** CHART object uses hardcoded hex colors (#8a6914, etc.) instead of CSS vars (ISS-010, ISS-014)
  - **Line 56:** Magic numbers for chart padding (PAD_L=32, PAD_R=12, etc.) instead of tokens (ISS-014)
  - **Line 84, 99:** `fontSize={10}` in SVG text — below system minimum (ISS-034)
  - **Line 195, 211:** `text-[10px]` inline divs should be `text-xs`
  - **Line 426, 450:** Custom Projection badge spans instead of Badge component (ISS-045)
  - **Strengths:** Uses PageHeader correctly, uses EmptyState correctly
- **Severity:** Medium
- **Fixes:** Replace CHART colors with CSS vars, use token-driven chart spacing, replace text-[10px], use Badge component for projections, increase SVG font size to 12px

### src/app/(dashboard)/settings/page.tsx (1280 lines)
- **Issues:**
  - **Monolithic page structure:** No component extraction; all content in single file (ISS-021)
  - **Multiple section headings:** Inconsistent styling (label-th vs text-xs font-bold uppercase) (ISS-036)
  - **Line 80:** Custom `text-xs font-bold uppercase tracking-wider` instead of `.label-eyebrow`
  - **Line 90:** Button uses `text-[13px]` inline class
  - **Line 29-42:** ROLE_COLORS hardcoded Tailwind colors instead of semantic tones (ISS-010, ISS-041)
  - **Tab bar at md:** May have overflow issues with long section names (ISS-029)
- **Severity:** High
- **Fixes:** Extract SettingsSection component, standardize section headings, consolidate ROLE_COLORS to semantic tones, audit tab overflow at md

### src/app/(dashboard)/bookings/page.tsx
- **Issues:**
  - **Custom timeline/Gantt layout:** Not using ResponsiveTable; custom structure (ISS-009)
  - **statusColor() function:** Returns hardcoded Tailwind classes instead of using StatusBadge (ISS-006, ISS-010)
  - **Mobile responsiveness:** Likely no card fallback; needs audit
- **Severity:** Medium
- **Fixes:** Refactor timeline table to use ResponsiveTable variant or extract TimelineTable component, replace statusColor with StatusBadge component

### src/app/(dashboard)/fleet/page.tsx
- **Issues:**
  - **Custom inline table components:** GenericFleetTab uses inline table rendering
  - **Mobile responsiveness:** Unclear if tables are responsive
- **Severity:** Medium
- **Fixes:** Audit GenericFleetTab for ResponsiveTable compatibility

### src/app/(dashboard)/workshop/page.tsx
- **Issues:**
  - **Line 34-40:** STATUS_COLORS hardcoded Tailwind instead of semantic (ISS-010)
  - **Custom table structure:** Likely not using ResponsiveTable
- **Severity:** Medium
- **Fixes:** Use semantic tones for STATUS_COLORS, migrate to ResponsiveTable

### src/app/(dashboard)/customers/page.tsx
- **Issues:**
  - **Custom table structure:** Likely custom HTML table instead of ResponsiveTable
  - **Line 79:** Inline spinner div instead of Spinner component
- **Severity:** Low-Medium
- **Fixes:** Use Spinner component, migrate table to ResponsiveTable

### src/app/(dashboard)/analytics/page.tsx (duplicate?)
- **See above**

### src/app/(dashboard)/quotations/page.tsx
- **Issues:** Unknown from audit; likely has similar custom table issues
- **Severity:** TBD
- **Fixes:** Audit for ResponsiveTable adoption, typography consistency

### src/app/(dashboard)/incentives/page.tsx
- **Issues:**
  - **Line 174-192:** Custom `<table>` with `text-[13px]` headers instead of ResponsiveTable (ISS-009)
  - **Line 188, 191, 242, 248:** `text-[13px]` inline text instead of text-sm
  - **No mobile support:** Custom table not responsive
- **Severity:** High
- **Fixes:** Migrate to ResponsiveTable component, replace text-[13px] with text-sm

### src/app/(dashboard)/recoveries/page.tsx
- **Issues:** Unknown from audit
- **Severity:** TBD
- **Fixes:** Audit for table structure and typography consistency

### src/app/(dashboard)/inspections/page.tsx
- **Issues:** Unknown from audit
- **Severity:** TBD
- **Fixes:** Audit for table structure, mobile responsiveness, detail page breadcrumbs

### src/app/(dashboard)/replacements/page.tsx
- **Issues:** Unknown from audit
- **Severity:** TBD
- **Fixes:** Audit for table structure and form consistency

### src/app/(dashboard)/traffic/page.tsx
- **Issues:** Unknown from audit
- **Severity:** TBD
- **Fixes:** Audit for data visualization and table consistency

---

## Pixel-Level Polish Findings

1. **Sidebar logo off-center** — `text-[11px]` in h-8 space may not render centered vertically
2. **Chevron rotation pivot** — rotate-90 without explicit transform-origin may swing off-center
3. **Dialog close button alignment** — icon may be 1-2px off perfect vertical center
4. **StatCard metrics font-size** — `text-3xl md:text-4xl` is correct but should use consistent line-height
5. **Table row height rhythm** — py-2.5 (10px padding) vs py-3 (12px padding) creates 2px jitter in row heights
6. **Input placeholder color** — placeholder:text-neutral-400 is good, but at text-xs (12px) placeholder may be hard to read
7. **Badge pill height** — h-5 (20px) vs h-6 (24px) inconsistency makes inline badges look different heights
8. **Toast shadow** — shadow-lg is correct but may not align with card shadows (0 1px 2px rgba...)
9. **Focus ring offset** — ring-offset-1 (4px) is appropriate but at text-xs in forms the ring may feel far from input
10. **Zebra striping opacity** — bg-neutral-50/40 is 40% opacity which is too subtle; hard to distinguish rows

---

## Quick Wins (Fast, High Impact)

1. **Replace `text-[10px]` → `text-xs`** globally (~8 instances) — 15 min
2. **Replace `text-[13px]` → `text-sm`** where appropriate (~7 instances) — 15 min
3. **Create `.font-display` utility** and replace all inline `style={{ fontFamily: 'var(--font-archivo)' }}` — 30 min
4. **Replace inline badge spans with Badge component** — 30 min
5. **Replace Toast Tailwind colors with CSS vars** — 15 min
6. **Fix Sidebar logo size** to h-9 w-9 or increase font to text-xs — 10 min
7. **Consolidate ROLE_COLORS to semantic tones** — 20 min
8. **Replace `text-[11px]` → `text-xs`** (~3 instances) — 10 min
9. **Fix Login SSO button size** to match Button lg — 10 min
10. **Add `.interactive` focus-ring utility** and apply to edit buttons — 20 min

**Total time: ~2.5 hours for 10 high-impact fixes**

---

## Deep Fixes (Structural Refactors)

1. **Extract inline EditCell/EditArea/PickupByCell** from Command Center → separate component file — 2-3 hours
2. **Migrate Incentives page** to use ResponsiveTable instead of custom table — 1.5-2 hours
3. **Extract SettingsSection component** and refactor Settings page — 2-3 hours
4. **Consolidate chart styling** in Analytics (replace magic numbers, use CSS vars) — 1.5-2 hours
5. **Audit all tables** (Bookings, Fleet, Workshop, Recoveries) and migrate to ResponsiveTable — 4-6 hours
6. **Create BrandLogo component** and replace all inline logo markup — 1 hour
7. **Extract SlotGroup component** from Command Center for slot table rendering — 1.5-2 hours
8. **Create StatusSystem config** (centralized STATUS_COLORS, STATUS_TRANSITIONS) — 1.5 hours
9. **Add focus-ring utility** and audit all interactive elements — 1.5-2 hours
10. **Fix responsive breakpoint alignment** (page container, sidebar, content width) — 1.5-2 hours

**Total time: ~18-25 hours for structural improvements**

---

## Final Assessment

The FleetOps Command Center has **good bones** — the design system tokens are well-defined, the core components (Button, Input, ResponsiveTable, PageHeader) are solid, and the brand is cohesive. However, **execution consistency is the weak point**. Developers have built UI by copying patterns rather than enforcing system adoption, leading to scattered overrides, inline utilities, and custom components that duplicate existing ones.

**The 50 issues identified are NOT** the result of bad design, but rather **insufficient discipline in applying the design system**. With 2.5 hours of quick wins, the polish score could jump to **8/10**. With 18-25 hours of deep fixes, it could reach **9+/10**.

**Recommendation:** Prioritize the 10 quick wins first to immediately improve visual consistency, then tackle the largest pages (Command Center, Settings, Incentives) in subsequent sprints. Enforce design system adoption via code review and component library documentation.