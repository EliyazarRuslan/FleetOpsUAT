# Vehicle History polish implementation plan

**Goal:** Implement the approved compact search → vehicle summary → filterable activity log design.

**Architecture:** Reuse existing combobox, timeline, date filters and read-only federation. Keep all permissions, domain writes and event identities unchanged. Preserve month grouping and expandable photos. No recent-history storage: use the approved compact instruction-panel alternative.

## Steps

- [ ] Test first: search submission, relevant filters/More filters/All activity, labelled identity, short timeline pagination, partial-source warnings and disabled exports.
- [ ] Keep one labelled search at the top in every state, with Search button, autocomplete, keyboard interaction and explicit suggestion errors. Remove duplicate back/search actions and promotional hero.
- [ ] Compact identity into plate/status plus Model, Customer, CCE fields. Show summary counts as reported, not a claim of exhaustive event counts.
- [ ] Put type and date controls in a shared wrapping toolbar. Show populated/selected categories initially; disclose remaining categories, keeping selected zero-count categories removable. Keep edits explicitly selectable.
- [ ] Improve row hierarchy, Show/Hide details and visible Open source label. Preserve known metadata and source links; never infer cross-record relationships from matching text.
- [ ] Hide pagination for a single loaded page and remove Beginning of history. Distinguish filtered empty, complete empty, failed request and incomplete sources. Surface source failures from existing federation as optional metadata, preserving healthy source records; block incomplete export.
- [ ] Check source timestamp formatting. Do not change stored time semantics without evidence. Verify custom export upper date matches screen if adjusting export wiring.
- [ ] Run targeted tests, full tests, lint, type-check, build, React Doctor, and responsive component preview if available. Preserve all prior dirty changes. No commit, migration or deploy.
