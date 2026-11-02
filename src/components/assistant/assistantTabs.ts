/* Static config for the docked assistant's two tabs. No React here so the
 * component files stay Fast Refresh boundaries. */

export type AssistantTabId = 'fleetops' | 'general';

export interface AssistantTabConfig {
  id: AssistantTabId;
  label: string;
  endpoint: string;
  /** localStorage key for this tab's history. */
  storageKey: string;
  placeholder: string;
  description: string;
  /** Header scope pill: `live` = FleetOps data, `none` = muted, no data. */
  scope: { tone: 'live' | 'none'; label: string };
  suggestions: readonly string[];
}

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
    // Same key the floating ChatBubble used, so existing history carries over.
    storageKey: 'fleetops:chat-history:v1',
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
    storageKey: 'fleetops:chat-history:general:v1',
    placeholder: 'Ask anything…',
    description: 'Writing, summaries and general questions. No FleetOps data.',
    scope: { tone: 'none', label: 'No FleetOps data' },
    suggestions: [
      'Draft a polite reminder to a customer about an overdue return',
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

/** localStorage write that never throws; persistence is a convenience only. */
export function writeStored(key: string, value: string): void {
  try {
    window.localStorage.setItem(key, value);
  } catch {
    /* storage unavailable: state still works for this page view */
  }
}
