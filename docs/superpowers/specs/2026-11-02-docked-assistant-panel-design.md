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
  try/catch, so it survives reloads.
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
  a gold underline. Each tab keeps its own history in memory and in `localStorage`. FleetOps
  keeps the existing `fleetops:chat-history:v1` key, so current users keep their history.
  General uses `fleetops:chat-history:general:v1`. Each tab keeps at most 40 messages.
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
- Messages render as plain text (`whitespace-pre-wrap`), with no HTML or markdown injection.
  The message list is `role="log"` with `aria-live="polite"`. Errors use `role="alert"`.

## General chat backend — `POST /api/ai/general`

- **Auth:** logged-in users only. It mirrors `/api/chat` (`getUserFromRequest`, 401 when
  there is no user, no module gate).
- **Validation:** zod. Each message has a role of user or assistant and 1–4000 characters.
  A request has 1–40 messages.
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
  CHECK, and assigning `general_chat` on them fails until the constraint is widened (see the
  report). The env fallback works without that change.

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
