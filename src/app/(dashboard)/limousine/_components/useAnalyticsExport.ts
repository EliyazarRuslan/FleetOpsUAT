'use client';

import { useState } from 'react';

export interface AnalyticsExportRequest {
  year: number;
  report: 'drivers' | 'cars';
  driverView: string;
  months: number[];
  names: string[];
}

async function downloadHoursWorkbook(request: AnalyticsExportRequest) {
  const response = await fetch('/api/limousine/analytics', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(request),
  });
  if (!response.ok) {
    const error = await response.json().catch(() => ({})) as { error?: string };
    throw new Error(error.error ?? `Export failed (${response.status})`);
  }
  const blob = await response.blob();
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `limousine-${request.report}-hours-${request.year}.xlsx`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

/** Analytics → Export XLSX: the hours workbook as shown, with its busy and error state. */
export function useAnalyticsExport() {
  const [isExporting, setIsExporting] = useState(false);
  const [exportError, setExportError] = useState('');

  async function exportXlsx(request: AnalyticsExportRequest) {
    setIsExporting(true);
    setExportError('');
    try {
      await downloadHoursWorkbook(request);
    } catch (error) {
      setExportError(error instanceof Error ? error.message : 'Failed to export limousine analytics');
    } finally {
      setIsExporting(false);
    }
  }

  return { isExporting, exportError, exportXlsx };
}
