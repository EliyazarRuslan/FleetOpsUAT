'use client';

import Button from '@/components/ui/Button';
import MonthPicker from '@/components/ui/MonthPicker';

interface Props {
  month: string;
  onMonthChange: (month: string) => void;
  canGenerate: boolean;
  onGenerate: () => void;
  onCopyPrevious: () => void;
  copying: boolean;
}

const GenerateIcon = (
  <svg className="size-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} aria-hidden>
    <path strokeLinecap="round" strokeLinejoin="round" d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15" />
  </svg>
);

export default function RosterToolbar({ month, onMonthChange, canGenerate, onGenerate, onCopyPrevious, copying }: Props) {
  return (
    <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
      <MonthPicker month={month} onChange={onMonthChange} />
      {canGenerate && (
        <div className="flex flex-wrap gap-2">
          <Button variant="command" size="sm" onClick={onCopyPrevious} loading={copying} title="Continue last month's rotation into this month">
            Copy rotation from previous month
          </Button>
          <Button variant="primary" size="sm" icon={GenerateIcon} onClick={onGenerate}>
            Generate month
          </Button>
        </div>
      )}
    </div>
  );
}
