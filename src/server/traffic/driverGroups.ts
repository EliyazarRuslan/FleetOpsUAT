/** Display form of a free-text person name: trimmed, inner spaces collapsed. */
function tidyName(name: string): string {
  return name.trim().replace(/\s+/g, ' ');
}

/**
 * Grouping key for a free-text person name. The database compares names
 * case-insensitively, so "Ben Chua" and "ben chua " are one person there;
 * grouping on the raw string in JS split them into two driver cards.
 */
export function personKey(name: string): string {
  return tidyName(name).toLowerCase();
}

export interface DriverGroup<T> {
  /** First spelling seen, tidied. */
  name: string;
  key: string;
  jobs: T[];
}

/** Group jobs by coordinator, keeping first-seen order; blank names are unassigned. */
export function groupByDriver<T extends { coordinatorName: string | null }>(
  jobs: readonly T[],
): { drivers: DriverGroup<T>[]; unassigned: T[] } {
  const byKey = new Map<string, DriverGroup<T>>();
  const unassigned: T[] = [];
  for (const job of jobs) {
    const name = tidyName(job.coordinatorName ?? '');
    if (!name) {
      unassigned.push(job);
      continue;
    }
    const key = personKey(name);
    const group = byKey.get(key);
    byKey.set(key, group ? { ...group, jobs: [...group.jobs, job] } : { name, key, jobs: [job] });
  }
  return { drivers: [...byKey.values()], unassigned };
}
