'use client';

import { useCallback, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { toast } from '@/components/ui/Toast';
import { errorMessage } from './api';
import { lastWednesdayOrder, nextRotation, wednesdaysIn, type GenerateForm } from './rosterGrid.helpers';
import { fmtMonth } from '@/lib/format/date';
import { shiftMonth } from './rosterUrl';
import { fetchRosterMonth, rosterMonthKey } from './useRosterMonth';

/**
 * Seeds for the Generate-month dialog: a blank form anchored on the month's
 * first Wednesday, or the previous month's rotation carried forward one week.
 */
export function useGenerateSeed(month: string, open: (seed: GenerateForm) => void) {
  const queryClient = useQueryClient();
  const [copying, setCopying] = useState(false);

  const openBlank = useCallback(
    () => open({ startWednesday: wednesdaysIn(month)[0], order: ['', '', ''], overwrite: false }),
    [month, open],
  );

  const copyFromPrevious = useCallback(async () => {
    const prev = shiftMonth(month, -1);
    setCopying(true);
    try {
      const data = await queryClient.fetchQuery({
        queryKey: rosterMonthKey(prev),
        queryFn: () => fetchRosterMonth(prev),
        staleTime: 30_000,
      });
      const last = lastWednesdayOrder(data.days);
      if (!last) {
        toast.warning(`${fmtMonth(prev)} has no fully-staffed Wednesday to continue from.`);
        return;
      }
      // The last Wednesday of the previous month + 7 days is this month's first Wednesday.
      open({ startWednesday: wednesdaysIn(month)[0], order: nextRotation(last), overwrite: false });
    } catch (e) {
      toast.error(errorMessage(e, 'Could not load the previous month'));
    } finally {
      setCopying(false);
    }
  }, [month, open, queryClient]);

  return { openBlank, copyFromPrevious, copying };
}
