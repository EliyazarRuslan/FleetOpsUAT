'use client';

import { useState } from 'react';
import { downloadReportWorkbook } from './downloadReport';

/** Excel download state for one report + range. */
export function useReportDownload(reportKey: string, range: { from: string; to: string }, rangeInvalid: boolean) {
  const [downloading, setDownloading] = useState(false);
  const [downloadError, setDownloadError] = useState<string | null>(null);

  async function download() {
    if (rangeInvalid) return;
    setDownloading(true);
    setDownloadError(null);
    try {
      await downloadReportWorkbook(reportKey, { from: range.from, to: range.to });
    } catch (caught) {
      setDownloadError(caught instanceof Error ? caught.message : 'Download failed');
    } finally {
      setDownloading(false);
    }
  }

  return { downloading, downloadError, download };
}
