# VAPT remediation implementation plan

**Goal:** Address the ten supplied findings without changing operational workflows or production configuration.

**Architecture:** Add request-specific CSP nonces in the existing proxy, force dynamic HTML rendering, validate uploaded image content before persistence, and reject markup at the reported text-field boundaries. Keep rendering as escaped React text. Apply IIS header suppression in deployment configuration. Track host-level remediation separately.

**Tech stack:** Next.js App Router, React, Zod, Sharp, Vitest, IIS.

- [x] Add failing proxy regressions for framing, nonce uniqueness, request propagation and spoofed headers.
- [x] Add upload rejection tests for spoofed MIME, mismatched formats, corrupt images and valid image/replay acceptance.
- [x] Add POST/PATCH boundary tests for reported address and PIC payloads.
- [x] Implement nonce CSP and dynamic rendering; verify HTML/header nonce agreement and hydration.
- [x] Investigate inline CSS dependencies; do not silently remove allowances and break screens or claim an exception closes finding 3.
- [x] Implement content validation and plain-text field guards; preserve offline identifiers and storage naming.
- [x] Suppress IIS X-Powered-By and prepare certificate/RDP/SMB operator instructions with verification and rollback.
- [x] Run focused tests, lint, TypeScript, full tests, production build and relevant browser checks; document exact remaining gates.

No commit, push, migration or server configuration change is authorized by this plan.

Finding 3 remains OPEN after style-element hardening: style attributes require a separate migration across the existing components. Host-level work and deployed acceptance remain the operator gates recorded in docs/security/2026-10-21-vapt-remediation.md. Review caught and corrected mobile Save coverage, silent rich-form validation fallback, HEIF replay extension changes, static HTML assets and historical voucher output escaping.
