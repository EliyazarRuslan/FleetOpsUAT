import { FLEET_TABS } from './TabConfig';

export const DEFAULT_FLEET_TAB = 'overdue-summary';

/** sessionStorage key holding the last fleet tab the user was on. */
export const FLEET_TAB_STORAGE_KEY = 'fleet:active-tab';

export function isFleetTabId(id: string | null): id is string {
  return !!id && FLEET_TABS.some((t) => t.id === id);
}

/**
 * Resolve which fleet tab to show: a valid ?tab= deep link wins, then the
 * last tab persisted for this browser session, then the dashboard.
 */
export function resolveFleetTab(tabParam: string | null, saved: string | null): string {
  if (isFleetTabId(tabParam)) return tabParam;
  if (isFleetTabId(saved)) return saved;
  return DEFAULT_FLEET_TAB;
}

export function readSavedFleetTab(): string | null {
  try {
    return sessionStorage.getItem(FLEET_TAB_STORAGE_KEY);
  } catch {
    return null; // storage blocked (private mode / hardened browser)
  }
}

export function saveFleetTab(id: string): void {
  try {
    sessionStorage.setItem(FLEET_TAB_STORAGE_KEY, id);
  } catch {
    // storage blocked — tab restore degrades gracefully
  }
}
