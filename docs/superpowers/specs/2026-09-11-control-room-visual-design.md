# FleetOps Control Room visual refresh

## Decision

The user selected **B — Control Room** from the Workshop visual comparison on 11 September 2026. Apply that visual language to the authenticated desktop dashboard and its responsive layouts. This is a presentation refresh, not a full dark mode or a workflow redesign.

## Visual contract

- Charcoal sidebar and application header, light readable navigation text, restrained gold active indicators and visible keyboard focus. Preserve navigation labels, order, permissions, collapse behaviour and account actions.
- Warm cream page canvas with white data surfaces. Keep dense tables light; do not turn whole pages or forms dark.
- Charcoal section-heading bands with a thin gold accent on primary operational queue panels. Avoid adding a dark band to every nested card.
- Neutral table column headers, warm dividers, subtle hover states and compact readable rows. Use semantic status badges rather than decorative full-row gold fills; preserve meaningful selection and alert states.
- Consistent sans-serif operational headings, tokenised type scale, 16px card radius, 12px control radius, existing three elevation tokens. Retain the Goldbell brand mark. Update DESIGN_SYSTEM.md to distinguish operational headings from any retained brand display typography.
- Gold is reserved for primary actions, active navigation and small accents. Secondary controls remain neutral. No new fonts, decorative imagery or animation package.

## Scope and rollout

1. Shared foundation: existing CSS tokens and dashboard sidebar, navigation items, header and mobile navigation drawer. Scope any dashboard-only theme rules so login, public runner pages and `/m/*` field workflows do not accidentally inherit them.
2. Shared surfaces: PageHeader, buttons/inputs/selects, cards, table headings and paging, using existing components and APIs. Audit cross-surface consumers before changing shared styles; use an explicit dashboard variant where necessary.
3. Harmonise the primary operational screens: Command Center, Fleet, Vehicle Availability & Replacement, Vehicle History, Recovery & Breakdown, Workshop, Traffic and Quotations. Apply the same hierarchy to their existing content, without copying illustrative metrics, dates, new search controls or new functionality from the mockup. Other dashboard routes receive shared-shell improvements only in this pass; report any remaining route-specific inconsistencies.

Keep the existing queue-first layouts and collapsible summaries. Keep Ready to Return dates visible on mobile cards. Preserve export scope labels, pagination, save/retry feedback and incomplete-history warnings from earlier work.

## Implementation boundaries

Use the existing token system in `src/app/globals.css`; component colour values must reference tokens. Inspect each affected component before editing. Prefer component-level styles over broad selectors that override unrelated pages. Do not refactor business logic or change query keys, API payloads, status semantics, RBAC, database writes, workflow projections or timestamp handling. Existing uncommitted work must be preserved. No commits, pushes, deployments or production data mutations.

## Interaction and accessibility

Maintain visible focus on light and dark surfaces, readable disabled states and status labels that do not rely on colour alone. Target WCAG AA contrast (4.5:1 normal text, 3:1 large text and relevant UI boundaries). Check expanded and collapsed sidebar, active links, drawer navigation, account dropdown, table filters and dialogs. Touch targets should remain at least 44px where practical on mobile. Respect reduced-motion preferences.

## Verification and acceptance

- Compare the implemented shared shell and Workshop screen against direction B: charcoal navigation/header, light work surface, restrained gold and deliberate hierarchy.
- Inspect all eight named operational screens on desktop; check representative mobile views at 375px and tablet at 768px, plus dashboard shell at 1440px. Spot-check 320px for page overflow. Wide tables may scroll within their container, not the whole page.
- Verify navigation/collapse/drawer/account controls and existing filters, pagination and read-only detail openings. Do not submit live operational changes for visual QA.
- Review loading, empty, error and disabled states through existing tests or isolated fixtures; do not fabricate live data to make the UI appear complete.
- Run `npm run lint`, `npx tsc --noEmit`, `npm test`, `npm run build`, and React Doctor. Report failures and unverified areas accurately.
- Deliver a concise changed-surface summary and any remaining visual follow-ups; no claim of an exhaustive application-wide accessibility certification.

## Approval checkpoint

Direction B and this written scope were confirmed by the user on 11 September 2026. Implementation planning and execution are authorised; commits and deployment remain out of scope.
