/* Static config for the docked assistant's two tabs. No React here so the
 * component files stay Fast Refresh boundaries. */

export type AssistantTabId = 'fleetops' | 'general';

export interface AssistantTabConfig {
  id: AssistantTabId;
  label: string;
  endpoint: string;
  placeholder: string;
  description: string;
  /** Header scope pill: `live` = FleetOps data, `none` = muted, no data. */
  scope: { tone: 'live' | 'none'; label: string };
  suggestions: readonly string[];
  /** Persistent muted line above the composer hint (e.g. a data-handling warning). */
  notice?: string;
}

/*
 * Storage policy: history stays in localStorage (survives reloads, shared
 * across this user's tabs) but is scoped per user id and wiped on every
 * logout / session-expiry redirect (clearAssistantStorage). Keys belonging to
 * any other user, and the legacy unscoped v1 keys, are deleted when the panel
 * mounts (pruneForeignHistory), so a shared browser never shows or keeps one
 * user's conversation for the next.
 */
const HISTORY_PREFIX = 'fleetops:chat-history';

/** Per-user history key for one tab. */
export function historyKey(tabId: AssistantTabId, userId: number): string {
  return `${HISTORY_PREFIX}:${tabId}:v2:${userId}`;
}

/** Unscoped keys from the floating bubble / first panel release: deleted, never migrated. */
export const LEGACY_HISTORY_KEYS = ['fleetops:chat-history:v1', 'fleetops:chat-history:general:v1'] as const;

export const ASSISTANT_OPEN_KEY = 'fleetops:assistant-open:v1';
export const ASSISTANT_TAB_KEY = 'fleetops:assistant-tab:v1';
export const MAX_HISTORY = 40;
/** Turns sent to the API per request (the route caps at 40). */
export const MAX_SENT_TURNS = 20;

export const ASSISTANT_TABS: readonly [AssistantTabConfig, AssistantTabConfig] = [
  {
    id: 'fleetops',
    label: 'FleetOps',
    endpoint: '/api/chat',
    placeholder: 'Ask about fleet ops…',
    description: 'Ask about live jobs, breakdowns, vehicles and replacements, or how to use FleetOps.',
    scope: { tone: 'live', label: 'Live data' },
    // Each one is answerable by a fast-path tool, so they work with the SQL
    // tool kill switch off: get_open_breakdowns, get_detailing_jobs (open jobs
    // only), get_fleet_summary.
    suggestions: [
      'Which breakdown cases are still open, and which are urgent?',
      "Summarise today's open Command Center jobs by slot",
      'How many vehicles are out on replacement or short-term rental?',
    ],
  },
  {
    id: 'general',
    label: 'General',
    endpoint: '/api/ai/general',
    placeholder: 'Ask anything…',
    description: 'Writing, summaries and general questions. No FleetOps data.',
    scope: { tone: 'none', label: 'No FleetOps data' },
    // The General provider may be an external service: keep personal and
    // confidential data out of it.
    notice: "Sent to an external AI service. Don't paste customer, staff or vehicle details, passwords or confidential documents.",
    suggestions: [
      'Draft a polite overdue-return reminder template',
      'Summarise this text into three bullet points',
      'Explain what a vehicle replacement agreement usually covers',
    ],
  },
];

export function tabById(id: AssistantTabId): AssistantTabConfig {
  return ASSISTANT_TABS.find((t) => t.id === id) ?? ASSISTANT_TABS[0];
}

export function isTabId(v: unknown): v is AssistantTabId {
  return v === 'fleetops' || v === 'general';
}

/** localStorage read that never throws (private mode, blocked site data). */
export function readStored(key: string): string | null {
  try {
    return typeof window === 'undefined' ? null : window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

/** Every key in localStorage; empty when storage is blocked. */
function storedKeys(): string[] {
  try {
    const store = window.localStorage;
    return Array.from({ length: store.length }, (_, i) => store.key(i)).filter((k): k is string => k !== null);
  } catch {
    return [];
  }
}

/** localStorage delete that never throws. */
export function removeStored(key: string): void {
  try {
    window.localStorage.removeItem(key);
  } catch {
    /* storage unavailable: nothing to remove */
  }
}

/**
 * Wipes every assistant conversation (all users, all tabs, legacy keys) and
 * the open/tab preferences. Called before every redirect to /login.
 */
export function clearAssistantStorage(): void {
  for (const key of storedKeys()) {
    if (key.startsWith(HISTORY_PREFIX)) removeStored(key);
  }
  removeStored(ASSISTANT_OPEN_KEY);
  removeStored(ASSISTANT_TAB_KEY);
}

/** Deletes history that is not this user's: other users' keys and the legacy unscoped keys. */
export function pruneForeignHistory(userId: number): void {
  const own = new Set(ASSISTANT_TABS.map((t) => historyKey(t.id, userId)));
  for (const key of storedKeys()) {
    if (key.startsWith(HISTORY_PREFIX) && !own.has(key)) removeStored(key);
  }
}

/** localStorage write that never throws; persistence is a convenience only. */
export function writeStored(key: string, value: string): void {
  try {
    window.localStorage.setItem(key, value);
  } catch {
    /* storage unavailable: state still works for this page view */
  }
}
