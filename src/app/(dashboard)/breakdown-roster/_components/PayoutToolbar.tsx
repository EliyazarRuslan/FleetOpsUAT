'use client';

import { useState } from 'react';
import Button from '@/components/ui/Button';
import { toast } from '@/components/ui/Toast';
import { downloadErrorMessage, downloadFile } from '../_lib/download';
import MonthPicker from '@/components/ui/MonthPicker';

interface Props {
  month: string;
  onMonthChange: (month: string) => void;
  canAdjust: boolean;
  canExport: boolean;
  onAddAdjustment: () => void;
}

const ExportIcon = (
  <svg className="size-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} aria-hidden>
    <path strokeLinecap="round" strokeLinejoin="round" d="M4 16v2a2 2 0 002 2h12a2 2 0 002-2v-2M7 10l5 5m0 0l5-5m-5 5V4" />
  </svg>
);

export default function PayoutToolbar({ month, onMonthChange, canAdjust, canExport, onAddAdjustment }: Props) {
  const [exporting, setExporting] = useState(false);
  const exportXlsx = async () => {
    setExporting(true);
    try {
      await downloadFile(`/api/export/breakdown-roster-payout?month=${month}`, `breakdown-roster-payout-${month}.xlsx`);
    } catch (e) {
      toast.error(downloadErrorMessage(e));
    } finally {
      setExporting(false);
    }
  };
  return (
    <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
      <MonthPicker month={month} onChange={onMonthChange} id="payout-month" />
      <div className="flex flex-wrap gap-2">
        {canAdjust && <Button variant="command" size="sm" onClick={onAddAdjustment}>+ Adjustment</Button>}
        <Button
          variant="primary"
          size="sm"
          icon={ExportIcon}
          onClick={() => { void exportXlsx(); }}
          loading={exporting}
          disabled={!canExport}
          title={canExport ? 'Download the payout workbook (xlsx)' : 'Not permitted for your role'}
        >
          Export
        </Button>
      </div>
    </div>
  );
}
