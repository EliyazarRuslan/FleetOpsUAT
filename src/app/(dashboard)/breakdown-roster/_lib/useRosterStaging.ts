'use client';

import { useCallback } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useStagedEdits, type StagedEditsApi } from '@/hooks/useStagedEdits';
import { useUnsavedGuard } from '@/hooks/useUnsavedGuard';
import { apiFetch, jsonInit } from './api';
import { applyDayEdit, toDayInput } from './rosterGrid.helpers';
import { QK_ROSTER, type RosterField, type RosterMonthData } from './rosterTypes';
import { rosterMonthKey } from './useRosterMonth';

export interface RosterStaging extends StagedEditsApi {
  /** Stage one cell edit; the row id is the yyyy-mm-dd date. */
  stageCell: (date: string, field: RosterField, value: string) => void;
}

/**
 * Auto-saving inline edits for the roster grid. Each changed date is PUT as a
 * full `RosterDayInput` (cached row + staged fields), so only touched dates
 * travel and untouched columns keep their server value.
 */
export function useRosterStaging(): RosterStaging {
  const queryClient = useQueryClient();

  const patchRow = useCallback(
    async (date: string, fields: Record<string, string>) => {
      const cached = queryClient.getQueryData<RosterMonthData>(rosterMonthKey(date.slice(0, 7)));
      const day = cached?.days.find((d) => d.date === date);
      await apiFetch(`/api/breakdown-roster/days`, jsonInit('PUT', { days: [toDayInput(date, day, fields)] }));
    },
    [queryClient],
  );

  const applyOptimistic = useCallback(
    (old: unknown, date: string, field: string, value: string) => applyDayEdit(old as RosterMonthData | undefined, date, field, value),
    [],
  );

  const staged = useStagedEdits({ queryKey: [QK_ROSTER], patchRow, applyOptimistic, entityLabel: 'roster edit' });
  useUnsavedGuard(staged.isDirty);

  const stageCell = useCallback(
    (date: string, field: RosterField, value: string) => staged.stage(date, field, value),
    [staged],
  );

  return { ...staged, stageCell };
}
