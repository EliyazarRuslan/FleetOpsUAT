import { FLEET_TABS } from './TabConfig';

export const DEFAULT_FLEET_TAB = 'overdue-summary';

/** sessionStorage key holding the last fleet tab the user was on. */
export const FLEET_TAB_STORAGE_KEY = 'fleet:active-tab';

/** Retired tab ids and the tab that now shows them (old links and saved tabs keep working). */
export const FLEET_TAB_ALIASES: Readonly<Record<string, string>> = {
  // Active fleet listing = CCE fleet listing with "Assigned only" on.
  'fleet-listing': 'cce-fleet-listing',
};

export function isFleetTabId(id: string | null): id is string {
  return !!id && FLEET_TABS.some((t) => t.id === id);
}

/** The live tab for an id (aliases resolved), or null when it is not a fleet tab. */
export function canonicalFleetTab(id: string | null): string | null {
  if (!id) return null;
  const target = FLEET_TAB_ALIASES[id] ?? id;
  return isFleetTabId(target) ? target : null;
}

/**
 * Resolve which fleet tab to show: a valid ?tab= deep link wins, then the
 * last tab persisted for this browser session, then the dashboard.
 */
export function resolveFleetTab(tabParam: string | null, saved: string | null): string {
  return canonicalFleetTab(tabParam) ?? canonicalFleetTab(saved) ?? DEFAULT_FLEET_TAB;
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
