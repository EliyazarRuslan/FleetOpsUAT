# FleetOps desktop workspace revamp

The user rejected the first desktop treatment, especially the right attention box, and requested a revamp. Apply the displayed full-width concept using the current planner actions and real counts. Keep the CCR `/m` design unchanged.

- [x] Replace the dark dashboard top bar with a light utility header; preserve account menu, sidebar controls and drawer.
- [x] Remove the planner right rail and its grid/sticky CSS. Make attention filters an inline row in the main work surface, with the existing disclosure on narrow screens.
- [x] Replace the boxed eight-metric row with three unboxed figures (total/completed/CCEs) and compact lane jump shortcuts. Keep all existing callbacks and labels; do not invent lane filtering tabs.
- [x] Lighten the planner toolbar and place the jobs inside one full-width white work surface with quiet time-slot groups. Retain existing date/PIC/view/search/export controls and table/board/calendar behaviour.
- [x] Reduce capacity decoration using an optional compact display in the existing capacity component, preserving full/over-capacity semantics and edit permissions.
- [x] Verify attention toggle/clear, lane jump links, view switches, capacity edit availability, account menu, no right-hand column, narrow-layout overflow and unchanged CCR file fingerprints.
- [x] Run lint, types, full tests, production build and local React Doctor. Save rendered screenshots with synthetic responses and block all writes. Leave uncommitted and undeployed.

Before-state: `/tmp/fleetops-fullwidth-before.patch`. CCR fingerprints: `/tmp/fleetops-fullwidth-mobile-fingerprints.json`. Keep prior unrelated changes intact.

Render-driven refinement: combine date controls with the title and place PIC/view selectors beside search to reduce vertical chrome. Previous/next arrows retain day navigation; Today restores the current date. The total figure is date-neutral because users may select another day.
