'use client';

import { useMemo } from 'react';
import type { SrtRosterEntry } from '../_components/types';

/** Assign-to dropdown state: the caller's own roster row is the default, and
 *  callers who aren't on the roster keep a real (re-selectable) "me" option
 *  rather than a disabled placeholder — picking it just omits the assignment. */
export function useAssigneeOptions(
  roster: SrtRosterEntry[],
  userEmail: string | undefined,
  assigneePick: string | null,
): { assignee: string; assigneeOptions: { value: string; label: string }[] } {
  const selfEntry = useMemo(() => {
    const email = userEmail?.toLowerCase();
    if (!email) return undefined;
    return roster.find((r) => r.email.toLowerCase() === email);
  }, [roster, userEmail]);

  const assigneeOptions = useMemo(
    () => [
      ...(selfEntry ? [] : [{ value: '', label: 'Me (unlisted)' }]),
      ...roster.map((r) => ({
        value: r.mobileUserId,
        label: r.mobileUserId === selfEntry?.mobileUserId ? `${r.name} (me)` : r.name,
      })),
    ],
    [roster, selfEntry],
  );

  return { assignee: assigneePick ?? selfEntry?.mobileUserId ?? '', assigneeOptions };
}
