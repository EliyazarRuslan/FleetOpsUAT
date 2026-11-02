# Signature Summary Implementation Plan

**Goal:** Implement the approved Option 1 charcoal signature band in the desktop Command Center only.

**Architecture:** Keep SummaryStrip inputs and lane callbacks. Replace its unboxed figures with one charcoal card, gold total, white completed/CCE figures, subtle icons and native accessible completion progress. Use existing color/radius tokens, scoped CSS, and an explicit metric size token. Derive completion from completed/total (zero total = 0%). Preserve /m and unrelated working changes. No commit or deployment.

**Tech Stack:** Next.js 16, React 19, CSS tokens, Vitest.

- [x] Read current component, design system and Next CSS guidance.
- [x] Replace summary markup and scoped styles, update design guidance.
- [x] Verify zero/partial/full completion, accessible progress and total/lane callbacks.
- [x] Run lint, TypeScript, all tests, production build and React Doctor.
- [x] Render synthetic desktop/narrow screens without live writes; compare /m file hashes; deliver screenshot.
