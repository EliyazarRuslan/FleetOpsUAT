'use client';

import { useMemo, useState } from 'react';
import Button from '@/components/ui/Button';
import EmptyState from '@/components/ui/EmptyState';
import MonthPicker from '@/components/ui/MonthPicker';
import { SkeletonBlock } from '@/components/ui/PageSkeleton';
import { todaySg } from '@/lib/sgTime';
import { overlayDraft } from '../_lib/rosterDraft';
import { buildRows } from '../_lib/rosterGrid.helpers';
import type { RosterEditor } from '../_lib/useRosterEditor';
import { useRosterMonth } from '../_lib/useRosterMonth';
import RosterGrid from './RosterGrid';

interface Props {
  month: string;
  onMonthChange: (month: string) => void;
  canEdit: boolean;
  editor: RosterEditor;
}

export default function RosterTab({ month, onMonthChange, canEdit, editor }: Props) {
  const { data, isLoading, isError, refetch } = useRosterMonth(month);
  const [today] = useState(() => todaySg());

  const days = data?.days;
  const holidayList = data?.holidays;
  const { draft } = editor;
  const rows = useMemo(
    () => buildRows({ month, days: overlayDraft(days ?? [], draft), holidays: new Set(holidayList ?? []), today }),
    [month, days, draft, holidayList, today],
  );

  return (
    <div className="space-y-4">
      <MonthPicker month={month} onChange={onMonthChange} />
      {isError && (
        <EmptyState
          tone="error"
          title="Couldn't load the roster"
          description="Check your connection and try again."
          action={<Button variant="command" size="sm" onClick={() => refetch()}>Retry</Button>}
        />
      )}
      {!isError && isLoading && <SkeletonBlock className="h-[560px]" />}
      {!isError && !isLoading && (
        <RosterGrid
          month={month}
          rows={rows}
          crew={data?.crew ?? []}
          holidayCount={holidayList?.length ?? 0}
          canEdit={canEdit}
          editing={editor.editing}
          editCount={editor.count}
          saving={editor.saving}
          onStage={editor.setCell}
        />
      )}
    </div>
  );
}
