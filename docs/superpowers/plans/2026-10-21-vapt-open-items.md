# VAPT remaining findings implementation plan

**Goal:** Remove the production inline-style allowance without changing mobile access or UI behavior, and prepare/apply host fixes only against the confirmed Windows host with the necessary access and settings.

**Architecture:** Static styles become external CSS classes. Dynamic styles use a request-scoped, nonce-authorised registry flushed with `useServerInsertedHTML`, with stable document nonce and client insertion-effect updates. Typed element adapters preserve DOM structure, events and refs. Chart/image adapters remove third-party SSR style attributes. Windows changes remain independent from HTTPS/public mobile routing.

**Tech stack:** Next.js 16.3.8, React 19.2.4, TypeScript, Tailwind, Vitest, Playwright, Windows PowerShell.

- [x] Add failing CSP regression requiring `style-src-attr 'none'` and no production unsafe-inline.
- [x] Add serialization, SSR/streaming, hydration, update/cleanup and original-document-nonce regression tests.
- [x] Extract fixed JSX styles into external CSS and route dynamic element styles through the registry. Preserve class precedence, children, refs, events and SVG/table structure.
- [x] Remove static HTML/voucher/map style attributes; retain escaped historical data.
- [x] Adapt Next/Image and Recharts SSR styles; validate image sizing and chart resize behavior.
- [x] Test strict CSP in a local production browser: mobile login controls, positioned menus, dynamic theme changes and injected style/script rejection. Unit tests cover nonce preservation across provider rerenders; signed-in navigation, real-device and offline acceptance remain deployment gates.
- [x] Run lint, TypeScript, full tests, build, local React Doctor without external scoring and independent review.
- [x] Prepare audit-first Windows certificate, RDP and SMB script with guarded apply/rollback. Apply only when approved connection, trusted certificate, allowed admin ranges and console access are established; retain HTTPS 443.
- [x] Update remediation record and tracker with verified status. User authorizes commit/push to main only once all findings are fixed; do not mislabel prepared host scripts as executed remediation.

No live DB migration or historical data rewrite is required. Existing unrelated local files remain outside the change.

Host execution remains blocked on the administrator connection, trusted certificate, approved RDP ranges and recovery/policy checks requested from the user. This checklist records completed source/package preparation and local verification, not deployment or Windows closure. No commit or push while the all-findings-fixed condition remains unmet.
