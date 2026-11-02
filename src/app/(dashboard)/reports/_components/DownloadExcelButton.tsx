'use client';

import Spinner from '@/components/ui/spinner';

const NO_EXPORT_RIGHT = 'Your role cannot download reports — ask an admin for the Reports export permission.';

interface DownloadExcelButtonProps {
  canExport: boolean;
  downloading: boolean;
  rangeInvalid: boolean;
  onClick: () => void;
}

export default function DownloadExcelButton({ canExport, downloading, rangeInvalid, onClick }: DownloadExcelButtonProps) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={!canExport || downloading || rangeInvalid}
      title={canExport ? 'Download this report as Excel' : NO_EXPORT_RIGHT}
      className="interactive inline-flex h-9 items-center justify-center gap-2 rounded-lg bg-[var(--color-primary)] px-3 text-sm font-semibold text-[var(--color-on-primary)] hover:bg-[var(--color-primary-dark)] disabled:cursor-not-allowed disabled:opacity-50"
    >
      {downloading ? (
        <Spinner size="sm" />
      ) : (
        <svg className="size-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.75} aria-hidden>
          <path strokeLinecap="round" strokeLinejoin="round" d="M3 16.5v2.25A2.25 2.25 0 005.25 21h13.5A2.25 2.25 0 0021 18.75V16.5M16.5 12L12 16.5m0 0L7.5 12m4.5 4.5V3" />
        </svg>
      )}
      {downloading ? 'Preparing' : 'Download Excel'}
    </button>
  );
}
