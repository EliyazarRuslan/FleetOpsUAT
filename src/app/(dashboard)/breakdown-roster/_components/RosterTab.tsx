'use client';

import { useMemo, useState } from 'react';
import Button from '@/components/ui/Button';
import EmptyState from '@/components/ui/EmptyState';
import { SkeletonBlock } from '@/components/ui/PageSkeleton';
import SaveBar from '@/components/ui/SaveBar';
import { todaySg } from '@/lib/sgTime';
import { buildRows, type GenerateForm } from '../_lib/rosterGrid.helpers';
import { useGenerateSeed } from '../_lib/useGenerateSeed';
import { useRosterMonth } from '../_lib/useRosterMonth';
import { useRosterStaging } from '../_lib/useRosterStaging';
import GenerateMonthDialog from './GenerateMonthDialog';
import RosterGrid from './RosterGrid';
import RosterToolbar from './RosterToolbar';

interface Props {
  month: string;
  onMonthChange: (month: string) => void;
  canEdit: boolean;
  canGenerate: boolean;
}

export default function RosterTab({ month, onMonthChange, canEdit, canGenerate }: Props) {
  const { data, isLoading, isError, refetch } = useRosterMonth(month);
  const staging = useRosterStaging();
  const [today] = useState(() => todaySg());
  const [seed, setSeed] = useState<GenerateForm | null>(null);
  const { openBlank, copyFromPrevious, copying } = useGenerateSeed(month, setSeed);

  const days = data?.days;
  const holidayList = data?.holidays;
  const rows = useMemo(
    () => buildRows({ month, days: days ?? [], holidays: new Set(holidayList ?? []), today }),
    [month, days, holidayList, today],
  );

  return (
    <div className="space-y-4">
      <RosterToolbar
        month={month}
        onMonthChange={onMonthChange}
        canGenerate={canGenerate}
        onGenerate={openBlank}
        onCopyPrevious={() => { void copyFromPrevious(); }}
        copying={copying}
      />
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
          onStage={staging.stageCell}
        />
      )}
      <SaveBar count={staging.count} saving={staging.saving} error={staging.error} onSave={staging.save} />
      {seed && <GenerateMonthDialog month={month} seed={seed} crew={data?.crew ?? []} onClose={() => setSeed(null)} />}
    </div>
  );
}
