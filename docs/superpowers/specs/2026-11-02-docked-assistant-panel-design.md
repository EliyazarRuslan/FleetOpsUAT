# Docked assistant panel (FleetOps | General) — design

_2026-11-02 · replaces the floating `ChatBubble`_

## Goal

Make the dashboard assistant look and behave like the GBCRM assistant: a panel docked to the
right of the page with two tabs, **FleetOps** (live data, tools) and **General** (no FleetOps
data, no tools).

## Placement and layout

- The top-bar ✦ button toggles the panel at every breakpoint. It shows as active while the
  panel is open. The floating bubble is removed.
- **lg+ (≥1024px), docked:** the panel is a 25rem (`--assistant-panel-width`) column beside
  `<main>`, under the top bar. `<main>` shrinks to make room. It is not modal: no focus trap,
  no backdrop, and the page stays usable.
- **Below lg, sheet:** a full-screen `role="dialog"` with `aria-modal`, focus trapped with
  `useFocusTrap`. Esc or minimize closes it and focus returns to ✦.
- Open/closed state lives in `AssistantProvider` (dashboard layout), so it survives
  navigation. It is also saved in `localStorage` (`fleetops:assistant-open:v1`) inside
  try/catch. After a reload it is restored only at lg+, where the panel docks. Below lg,
  restoring it would reopen a full-screen sheet over the page.
- Toasts are portaled to `<body>`, so the shell mirrors its docked state onto
  `body[data-assistant]` and the toast region steps left of the panel. SaveBar uses the
  shell's `group/shell` data attribute.
- **Overlay coordination:** the panel is not part of the `OverlayProvider` single-slot.
  Opening the panel clears the active overlay, so open popovers close. Opening a popover
  (account, theme, search) does **not** close the panel. A docked panel is part of the
  layout, not a popover. In sheet mode the full-screen sheet covers the top bar, so
  popovers cannot open over it. The `'chat'` overlay name is removed.

## Panel

- Header: gold sparkle tile, "FleetOps Assistant", a scope pill ("● Live data" on FleetOps,
  muted "● No FleetOps data" on General), a "Clear" text button (clears the active tab's
  conversation only), and a minimize button ("Minimize assistant").
- Tabs (`tablist`/`tab`/`tabpanel`, Left/Right arrows move between tabs). The active tab has
  a gold underline. Each tab keeps its own history in memory and in `localStorage`, with at
  most 40 messages per tab.
- **History privacy (security review H1):**
  - Keys are per user: `fleetops:chat-history:<tab>:v2:<userId>`.
  - On mount the panel deletes other users' keys and the legacy unscoped v1 keys. They are
    not migrated.
  - `clearAssistantStorage()` wipes all assistant keys before every redirect to `/login`:
    Sign Out, the auth gate, the 401 watchdog and the change-password sign out.
  - History stays in localStorage rather than sessionStorage, so it survives reloads and is
    shared across the same user's tabs. User scoping and clearing on logout protect shared
    browsers.
- Empty state sits at the bottom: "Hi {firstName}, how can I help?", one line on what the tab
  answers, and a "Suggested" label with three full-width buttons. Clicking a suggestion sends it.
- FleetOps suggestions are worded so the fast-path tools can answer them even when the SQL
  tool kill switch is off:
  - "Which breakdown cases are still open, and which are urgent?" (`get_open_breakdowns`)
  - "Summarise today's open Command Center jobs by slot" (`get_detailing_jobs`, which
    returns non-completed jobs only)
  - "How many vehicles are out on replacement or short-term rental?" (`get_fleet_summary`)

  The brief's "due for servicing this week" was replaced because no fast-path tool reads
  servicing schedules.
- Composer:
  - Placeholder "Ask about fleet ops…" on FleetOps and "Ask anything…" on General.
  - Enter sends; Shift+Enter adds a new line.
  - Send is disabled while the input is empty or a reply is pending.
  - Hint below: "Enter to send · Shift+Enter for a new line".
- The General tab shows a persistent notice above the hint: "Sent to an external AI
  service. Don't paste customer, staff or vehicle details, passwords or confidential
  documents." Its first suggestion is "Draft a polite overdue-return reminder template".
- A ref guard stops a double Enter from sending twice.
- Messages render as plain text (`whitespace-pre-wrap`), with no HTML or markdown injection.
  The message list is `role="log"` with `aria-live="polite"`. Errors use `role="alert"`.

## General chat backend — `POST /api/ai/general`

- **Auth:** logged-in users only. It mirrors `/api/chat` (`getUserFromRequest`, 401 when
  there is no user, no module gate).
- **Validation:** shared `parseChatRequest`, also used by `/api/chat`.
  - A body over 64 KB returns 413. This holds even without a `Content-Length` header,
    because reading stops at the cap.
  - The schema is a strict zod object with no unknown keys.
  - A request has 1–20 messages of 1–4000 characters each, and at most 24,000 characters
    in total.
  - The first and last message must be from the user.
  - The panel trims what it sends to the same caps (`buildRequestTurns`).
- **Rate limit:** `checkRateLimit('ai-general:user:<id>', { max: 20, windowMs: 60_000 })`.
  Over the limit returns 429 with `Retry-After`.
- **Provider:** `resolveAiTarget('general_chat')`.
  - With no assignment it falls back to the env keys: Anthropic, then OpenAI.
  - An `assignment-error` returns a 503 that names the provider with generic text. It never
    falls back.
  - Unconfigured returns 503.
  - A provider failure returns 502 with the redacted `AiProviderCallError` text.
- **Call:** `runGeneralChat` does a single completion with no tools and no FleetOps context.
  The system prompt says the assistant has no access to FleetOps data, must not claim it does,
  and should point the user to the FleetOps tab.
- **New `AiUsage` `general_chat`:** `requiresTools: false`, label "General tab". The migration
  CHECK constraint already allows it. Tables created before `eaf7d939` still carry the old
  CHECK. `scripts/add-ai-providers.ts` now widens that CHECK idempotently. It has not been
  run, and running it needs sign-off. The env fallback works without that change.

## Settings → AI Providers

| Usage | Label | Caption |
|---|---|---|
| `ops_assistant` | FleetOps tab | Answers from FleetOps data. Needs tool calling. |
| `general_chat` | General tab | Writing, summaries and general questions. No FleetOps data. |
| `insights_chat` | AI Insights | /ai → Chat tab (unchanged) |

- Each row shows "● Set here" (admin assignment) or "Environment default". It shows "Not
  configured" or "Problem" when those apply.
- "Used by" shows the same short labels.
- Deleting an assigned provider is refused with a 409 for every usage, `general_chat`
  included.

## Unchanged

- The `FLEETOPS_ASSISTANT_SQL_TOOL` kill switch.
- `/api/chat`.
- The AI Insights chat (`AIChat.tsx`).
