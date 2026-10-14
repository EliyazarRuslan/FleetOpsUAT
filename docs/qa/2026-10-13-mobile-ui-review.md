# FleetOps mobile UI review — 13 October 2026

## Recommendation

Evolve FleetOps into a polished Goldbell field-work companion. Keep familiar job terminology and operational rules, but organise each screen around the user's next decision. Distinctiveness should come from a recognisable vehicle card, a clear visit-progress indicator, excellent evidence capture, and a reassuring completion receipt.

The user reported no specific frustration. These are design opportunities and hypotheses, not evidence of staff dissatisfaction. Validate the direction with CCR/SRT before broad rollout.

## What was reviewed

- All 23 `page.tsx` route files under `src/app/m`, their shared layouts, navigation, principal forms, cards, capture controls, and offline presentation. Local revision: `3b2c58c1`.
- Live FleetOps mobile in the existing Chrome account, with a 390 × 844 viewport: 15 usable screens plus the `/m` redirect. Inspected the voucher template selector as an additional state.
- The live account had no assignments, claims, vouchers, or statement entries. Recovery had populated cards. Do not treat empty-state inspection as verification of every populated state.
- Record-specific breakdown, detailing/recovery, recovery-detail, and voucher-editor screens were assessed from source. No jobs were accepted, started, submitted, reassigned, or changed; no vouchers were created or signed. Some detailing paths auto-start work, so opening live records was deliberately avoided.
- Microsoft sign-in was explicitly approved by the user. No application implementation, database changes, or commits form part of this review.
- Scope is the `/m` web/PWA surface. The separate native Android application was not inspected; it needs a parity review if CCR/SRT use its native screens.
- Local source and the deployed build may differ. The report identifies observed screen behavior separately from source-derived recommendations.

## What is already good

Goldbell's warm cream and gold palette is recognisable. The small bottom navigation is easy to understand. Assignment cards already communicate job types and ownership; recovery supports lead/member responsibilities. Mobile has offline queues, deferred photo uploads, vehicle-specific photo groups, mileage checks, signature capture, job-linked voucher prefill, and financial statements. Preserve these investments.

Several details already meet the intended direction: many controls use 44–56px targets, photo removal has a 44px hit area, detailing sections are collapsible, vouchers display draft/save states, and Sync separates waiting work from items needing attention. Improve consistency and discoverability rather than rebuilding these capabilities.

## Concrete observations

1. **The first viewport spends substantial space on controls before work.** On Recovery, the header, roster, three counters, tabs, and large create action precede the first job. On Jobs, a three-card summary precedes the list or a large, vertically centred empty state. The Completed count can be `—` until its cache is populated; it is not necessarily zero.
2. **Recovery cards have competing signals.** The live cards show both `URGENT` and `High`, multiple identifiers, description, model, location, time, ownership and an action. Important data exists, but visual emphasis is distributed across many elements.
3. **Navigation groups features rather than the complete visit.** Jobs and Recovery are primary. Statements, vehicle vouchers, LTA, Claims and Sync live in More. Rentals, customer charges and the separate recovery/exchange voucher route exist but are not in that menu. This can be intentional; do not simply add every route to navigation.
4. **Long forms are still long on first entry.** The new recovery screen exposes workshop/scope, vehicle/replacement, customer, schedule, claims, overtime, replacement decision, assignee and notes. Detailing has collapsible sections, but `CollapsibleSection` defaults to open. Several known/read-only facts still look like editable form fields.
5. **Action meanings deserve clearer separation.** The detailing footer varies by visit state and can show milestone controls plus Save and Submit. That complexity reflects real workflows. Staff should be shown what the next action changes, including whether it completes their visit or the whole job.
6. **Premium styling is uneven.** The same screen family mixes pill-like fields, large rounded cards, uppercase micro-labels, small monospace references and different tab treatments. Voucher choices visibly truncate descriptive names. Login still uses a letter `G` rather than the available Goldbell logo.
7. **Reassurance is present but fragmented.** Queue status appears in summaries, banners, per-job pills and the Sync page. Draft save, upload, server receipt and approval are separate concepts and need a consistent visual vocabulary.
8. **Accessibility needs an intentional mobile standard.** The root mobile viewport specifies `maximumScale: 1`; key labels and references use 10–11px tiers in several components. Many targets are already large enough, but accordion headers, compact chips, full form flows, keyboard behavior and text enlargement need device testing.

Source anchors: `src/components/mobile/BottomNav.tsx`, `MyStatsBar.tsx`, `AssignmentCard.tsx`, `MobileHeader.tsx`; `src/app/m/layout.tsx`; detailing `_components/CollapsibleSection.tsx`, `SubmitFooterStates.tsx`, `PhotosSection.tsx`; `src/app/m/login/page.tsx`.

## Three possible approaches

| Approach | What changes | Benefit | Trade-off |
| --- | --- | --- | --- |
| Visual polish | Typography, spacing, logo, cards, status treatments and motion | Fastest, least retraining | Long forms and competing action hierarchy remain |
| **Guided field experience — recommended** | Visual polish plus contextual job focus, visit progress, consistent capture, save state and completion receipts | Stronger identity and clearer daily work while retaining familiar routes | Requires careful state-by-state design and regression testing |
| New mobile platform | New navigation, native-first flows, maps, voice and AI assistance | Highest scope for differentiation | Larger delivery and adoption risk; value is unproven without staff research |

Start with the recommended approach. Avoid changing every navigation destination at once.

## Proposed experience

### 1. Jobs becomes a useful daily starting point

Keep the Jobs destination. At the top show a compact greeting/date and a small sync indicator. When there is an active visit, put a clearly labelled **Continue your visit** card first. Otherwise show the next scheduled job based on actual assignment/schedule data, followed by the remaining jobs. Explain prioritisation; allow staff to open another permitted job.

Replace three equal-weight counters with a compact, tappable summary: active work, work completed in an explicitly named period, and items awaiting sync. Never label all-time history as today's completion. When there is no work, use “You're up to date — no jobs assigned right now,” show when the list was last checked, and provide a useful secondary destination. Do not claim work is finished merely because a request failed or data is stale.

### 2. Give each visit a recognisable identity

A common job header should show a large plate, job type, short task summary, full usable location, assignee/ownership, and one primary action. Put references and less-used details behind expansion. Reserve red for actionable urgency; consolidate urgency and severity into one clear primary signal with additional explanation on demand.

Use a compact progress indicator driven by the existing visit state. For example, a collection/return visit might show collection → evidence → return → report. Breakdown, open rental, close rental and recovery must retain their own valid sequences. Do not force every workflow into an invented universal stepper.

A sticky lower action area should offer one prominent next action and an available secondary save action. Explain disabled actions inline (“Add the dashboard reading first”), not only through a tooltip. Keep read-only review separate from working mode.

### 3. Forms reveal the work that matters now

Turn prefilled vehicle, customer and schedule information into compact summary cards with an explicit Edit action where permitted. Keep missing required information visible. Open the current section and any section with an error; show summaries and completion indicators on the others. Allow jumping between sections so experienced staff are not forced through repeated Next buttons.

For New Recovery, establish vehicle and situation/context before presenting the full administrative detail. Reorder presentation only after confirming the dispatch requirements. Defer optional overtime/expense entry until selected; never remove required evidence or approval-bearing fields.

### 4. Make capture a signature part of the product

Build on existing photo categories, burst capture and dashboard-reading components. Present a clear capture checklist with the active vehicle/visit always visible. Show whether each attachment is on the phone, being sent, received, or needs retry. Completed photo groups should be distinguishable from required missing evidence; a photo count alone must not imply all requirements are met.

A guided shot strip can show the required categories in order and let users jump to any shot. Offer retake/review with large controls. For rental check-in, show previous handover evidence alongside the new check when data and permissions support it. This comparison is an additional feature, not an existing capability.

Optional later enhancements: receipt or odometer extraction with explicit human confirmation; short dictated notes with an editable transcript. Pilot accuracy, permission, connectivity and cost before adoption. These must not become prerequisites for finishing a job offline.

### 5. Give completion a trustworthy ending

After a server-confirmed submission, show a compact receipt: vehicle, visit, submitted time, evidence received, claim status, and the next useful action. Use short confirmation motion and optional device-supported haptics, respecting reduced-motion preferences.

For offline work, the receipt must say **Saved on this phone — waiting to send**. Server-received work may say **Submitted**. Approval remains a separate status. A completed visit must not falsely imply the overall job is closed. Avoid celebrating pending or failed operations as completed.

### 6. Make personal progress rewarding and accurate

Improve Job Statement into an easy-to-read personal work summary, retaining its existing name or testing a clearer label with staff. Separate job activity, declared expenses, pending claims, approved amounts and actual payment where the backend supplies it. Do not rename submitted or approved money as “Paid” or “Earned” without the relevant evidence.

A modest end-of-day summary can recognise completed work and reveal anything still waiting to send. If introducing team recognition, reward quality and helpfulness with explicit criteria. Avoid speed leaderboards, competitive driving incentives or forced engagement streaks.

## Page-by-page coverage and proposals

“Live” means the screen was actually opened/read, not that every role, populated state or action was exercised. Every row also received source inspection.

| Route under `/m` | Coverage | Recommended improvement |
| --- | --- | --- |
| `/` | Live redirect + source | Keep direct entry; later support resume of a safe, explicit active task rather than always opening an undifferentiated list. |
| `/login` | Live + source | Real Goldbell mark; clearer sign-in hierarchy; retain password fallback. Put Microsoft first only if it is the intended staff default. |
| `/sso/bridge` | Source; successful sign-in journey traversed | Human status such as “Finishing sign-in,” with retry/recovery rather than a spinner alone. |
| `/sso/complete` | Source | Match bridge messaging; preserve return destination and secure session handling. |
| `/assignments` | Live empty + source | Continue-visit card, compact counts, search for longer lists, useful empty state and explicit period labels. |
| `/assignments/detailing` | Source | Vehicle-led header, visit-specific progression, smart disclosure, consistent save state and clearly explained next action. |
| `/assignments/breakdown` | Source | Surface immediate task and vehicle context; progressively disclose workshop/service/admin sections; preserve check-in gate. |
| `/recoveries` | Live populated + source | Compact roster; filters such as Mine/Open pool where supported; one urgency hierarchy; ownership and next action easy to scan. |
| `/recoveries/new` | Live blank + source | Guided sections, summaries for looked-up values, clear reason why Create is unavailable, optional extras revealed on demand. |
| `/recoveries/detail` | Source | Make existing status progress and contact controls more prominent; group supporting case facts; explain role-specific actions. |
| `/recoveries/job` | Source; aliases detailing | Same guided form with Recovery navigation preserved and no unintended job-start during review. |
| `/claims` | Live empty + source | Search/filter as volume grows; separate pending/approved/rejected states; a clear correction route for rejected claims. |
| `/claims/new` | Live blank + source | Keep the simple category grid; make receipt capture and amount review clearer; add reviewable extraction only as a later enhancement. |
| `/job-statement` | Live empty + source | Strong period label and personal summary; distinguish allowances, expenses, approval and payment; make rows easy to trace to work. |
| `/voucher-forms` | Live list empty + template selector + source | Continue drafts and job-linked creation; suggest relevant templates while retaining manual choice; expand long names rather than ellipsising them. |
| `/voucher-forms/detail` | Source | “Details → relevant signature stage → issue” guidance matching template legs; prominent missing requirements and save status; retain legal acknowledgement. |
| `/vouchers` | Live empty + source | Distinguish recovery/exchange entitlements from signed vehicle documents; consolidate filters; make issued/sent/redeemed history clear. |
| `/customer-charges` | Live empty + source | Intentional role/job entry point; readable amount/status; keep financial actions explicit and subject to existing permission checks. |
| `/rentals` | Live + source | Prioritise a known assigned vehicle; make hand-out versus receive-back unmistakable; reduce permanent explanatory content for repeat users. |
| `/rentals/check-out` | Live blank + source | Guided condition capture with a vehicle summary, checklist progress and a clear customer confirmation stage. |
| `/rentals/check-in` | Live blank + source | Same layout as check-out; show differences from handover evidence where supported; do not default unchecked items to “good.” |
| `/lta` | Live empty + source | Readable due dates and relative urgency; meaningful “No overdue inspections” success state; surface the next due work when available. |
| `/sync` | Live empty + source | Keep the existing queue tools; use a consistent global indicator and plain-language per-item recovery. Preserve ownership and conflict protections. |

## Visual system direction

- Keep cream as the field canvas, white as the working surface, charcoal for selected emphasis, and Goldbell gold for the principal action. Avoid turning every card into a dark panel or every button into a gold block.
- Use the real logo at login and a restrained brand mark in the shell. The plate/task should dominate operational screens.
- Standardise one card family, one segmented-control family, one form-field family, and one sheet treatment. Reuse existing tokens, StatusBadge, shared controls and the radius/elevation ladder.
- Propose mobile body/input text around 16px, supporting text around 14px, and labels around 12px using approved tokens. Keep 10–11px styling away from instructions, addresses and required-field labels. Validate actual legibility on staff devices.
- Target 48px primary touch controls for field use as a product choice. WCAG 2.2's minimum target rule is 24 CSS pixels with exceptions; do not confuse that minimum with the proposed comfort standard.
- Remove the zoom cap after testing and support 200% text resizing, long names, keyboard-visible forms, screen readers and landscape. Preserve access to footer actions when the keyboard opens.
- Keep motion brief and functional: selection, progress, saved state and confirmation. No automatic celebratory overlays, heavy animated backgrounds, or information conveyed by color/motion alone.

References: [W3C target size](https://www.w3.org/WAI/WCAG22/Understanding/target-size-minimum), [W3C text resizing](https://www.w3.org/WAI/WCAG20/Understanding/resize-text.html), [Apple reduced-motion guidance](https://developer.apple.com/help/app-store-connect/manage-app-accessibility/reduced-motion-evaluation-criteria). These inform design targets, not a claim that FleetOps passed an accessibility audit.

## Delivery order and validation

1. **Prototype the experience:** populated Jobs, one CCR visit, one SRT recovery, and a submitted/offline receipt. Use synthetic data. Include normal, empty, loading, error and read-only states.
2. **Polish the shared shell:** logo, typography, nav selection, compact summaries, common cards, accessible controls, and consistent status language. Keep route familiarity.
3. **Pilot guided job completion:** one common CCR workflow and one SRT workflow, preserving backend transitions, offline idempotency, approvals and vehicle cascades. Compare with the current experience before expansion.
4. **Extend to documents and personal work:** vouchers, handovers, claims, statements and sync recovery. Decide whether a fourth bottom destination merits its space based on actual usage; do not expose every route globally.
5. **Add optional intelligence:** extraction, dictation or smart suggestions only after the core experience is successful.

Test with 3–5 CCR and 3–5 SRT across ordinary staff phones, small screens, 200% text, weak connectivity, offline capture and app restart. This is a proposed formative sample, not a statistical claim. Ask users to find the next task, identify who owns a recovery, complete a visit, explain save/submission status, recover a failed upload, and locate their claim.

Measure baseline versus prototype: task completion, unnecessary taps/backtracking, time to locate the next action, comprehension of statuses, evidence omissions, duplicate attempts, and confidence/enjoyment ratings. Treat any improvement percentage as a target until measured.

React Doctor 100/100 can remain an engineering gate, alongside lint, type checks, tests and build. It does not measure whether CCR/SRT enjoy the app. The recommendation is to approve and test the first visual prototype before making a system-wide redesign.
