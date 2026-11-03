'use client';

import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { toast } from '@/components/ui/Toast';
import { useUnsavedGuard } from '@/hooks/useUnsavedGuard';
import type { RosterDay, RosterDayInput } from '@/lib/breakdownRoster/types';
import { doubleBookings, type DoubleBooking } from '@/lib/breakdownRoster/validation';
import { apiFetch, errorMessage, jsonInit } from './api';
import { EMPTY_DRAFT, draftCount, draftToDayInputs, setDraftCell, type RosterDraft } from './rosterDraft';
import { QK_ROSTER, type RosterField, type RosterMonthData } from './rosterTypes';
import { rosterMonthKey } from './useRosterMonth';

const LEAVE_MESSAGE = 'You have unsaved roster changes. Leave without saving?';

/** An edit session belongs to one month, so a month switch can never carry a draft across. */
interface Session {
  month: string;
  draft: RosterDraft;
}

export interface RosterEditor {
  editing: boolean;
  draft: RosterDraft;
  /** Changed cells in the draft. */
  count: number;
  dirty: boolean;
  saving: boolean;
  /** Changed dates where one person holds two slots — Save is blocked until fixed. */
  conflicts: DoubleBooking[];
  start: () => void;
  setCell: (date: string, field: RosterField, value: string) => void;
  /** Leave edit mode and drop the draft (callers confirm first when dirty). */
  discard: () => void;
  /** PUT every changed date in one request; the draft survives a failure. */
  submit: () => void;
  /** Before switching tab/month: confirm if dirty, then end the session. False = stay. */
  leave: () => boolean;
}

/**
 * Explicit edit mode for the roster grid (replaces the old 800 ms auto-save).
 * Edits stay in a local draft until Save, which writes them through the same
 * PUT /api/breakdown-roster/days endpoint and payload the auto-save used.
 */
export function useRosterEditor(month: string): RosterEditor {
  const queryClient = useQueryClient();
  const [session, setSession] = useState<Session | null>(null);
  const editing = session?.month === month;
  const draft = editing ? session.draft : EMPTY_DRAFT;
  const count = draftCount(draft);
  useUnsavedGuard(count > 0, LEAVE_MESSAGE);

  const savedDays = (): RosterDay[] => queryClient.getQueryData<RosterMonthData>(rosterMonthKey(month))?.days ?? [];

  const save = useMutation({
    mutationFn: (days: RosterDayInput[]) => apiFetch<{ written: number }>('/api/breakdown-roster/days', jsonInit('PUT', { days })),
    onSuccess: (_res, days) => {
      toast.success(`Roster saved — ${days.length} day${days.length === 1 ? '' : 's'} updated`);
      setSession(null);
      queryClient.invalidateQueries({ queryKey: [QK_ROSTER] });
    },
    onError: (e: unknown) => {
      const reason = errorMessage(e, 'request failed').replace(/\.$/, '');
      toast.error(`Couldn't save the roster: ${reason}. Your changes are still here.`);
    },
  });

  const setCell = (date: string, field: RosterField, value: string) => {
    const original = savedDays().find((d) => d.date === date);
    setSession((prev) => (prev?.month === month ? { month, draft: setDraftCell(prev.draft, date, field, value, original) } : prev));
  };

  const conflicts = count > 0 ? doubleBookings(draftToDayInputs(draft, savedDays())) : [];

  const submit = () => {
    const inputs = draftToDayInputs(draft, savedDays());
    if (inputs.length === 0) setSession(null);
    else if (doubleBookings(inputs).length === 0) save.mutate(inputs);
  };

  const leave = () => {
    if (count > 0 && !window.confirm(LEAVE_MESSAGE)) return false;
    setSession(null);
    return true;
  };

  return {
    editing,
    draft,
    count,
    dirty: count > 0,
    saving: save.isPending,
    conflicts,
    start: () => setSession({ month, draft: EMPTY_DRAFT }),
    setCell,
    discard: () => setSession(null),
    submit,
    leave,
  };
}
