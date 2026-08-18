'use client';

import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import Button from '@/components/ui/Button';
import { toast } from '@/components/ui/Toast';
import { putAdjustment, type TimesheetDay } from './types';

/**
 * Per-day editor row — opens when the CCE clicks a day (same concept as the
 * detailing planner's expandable rows). Remarks + time overrides feed the
 * record sheet.
 */
export default function DayEditor({
  email,
  day,
  colSpan,
  onClose,
}: {
  email: string;
  day: TimesheetDay;
  colSpan: number;
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const [remarks, setRemarks] = useState(day.remarks ?? '');
  const [start, setStart] = useState('');
  const [end, setEnd] = useState('');

  const mutation = useMutation({
    mutationFn: () => {
      const body: Record<string, unknown> = {
        kind: 'adjustment',
        email,
        date: day.date,
        remarks: remarks.trim() || null,
      };
      if (start) body.startOverride = start;
      if (end) body.endOverride = end;
      return putAdjustment(body);
    },
    onSuccess: () => {
      toast.success('Day updated');
      void queryClient.invalidateQueries({ queryKey: ['timesheet'] });
      onClose();
    },
    onError: (e: unknown) => toast.error(e instanceof Error ? e.message : 'Save failed'),
  });

  const field = 'w-full rounded border border-[var(--color-warm-border)] bg-white px-2 py-1.5 text-sm';
  const label = 'mb-1 block text-[10px] font-semibold tracking-[var(--tracking-label)] text-neutral-500 uppercase';

  return (
    <tr>
      <td colSpan={colSpan} className="border-b border-[var(--color-warm-border)] bg-[var(--color-cream)]/70 px-4 py-3">
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <label className="col-span-2 block text-xs">
            <span className={label}>Remarks (shift / off)</span>
            <input type="text" maxLength={500} value={remarks} onChange={(e) => setRemarks(e.target.value)} className={field} placeholder="A SHIFT - NANI / OFF" />
          </label>
          <label className="block text-xs">
            <span className={label}>Time In override</span>
            <input type="time" value={start} onChange={(e) => setStart(e.target.value)} className={field} />
          </label>
          <label className="block text-xs">
            <span className={label}>Time Out override</span>
            <input type="time" value={end} onChange={(e) => setEnd(e.target.value)} className={field} />
          </label>
        </div>
        <div className="mt-3 flex items-center justify-end">
          <span className="flex gap-2">
            <Button variant="secondary" size="sm" onClick={onClose}>Cancel</Button>
            <Button size="sm" onClick={() => mutation.mutate()} disabled={mutation.isPending}>
              {mutation.isPending ? 'Saving…' : 'Save Day'}
            </Button>
          </span>
        </div>
      </td>
    </tr>
  );
}
