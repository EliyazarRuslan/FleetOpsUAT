'use client';

interface CreateJobModalHeaderProps {
  breakdownFlow: boolean;
  /** Formatted board date shown after the title. */
  headerDate: string;
  onClose: () => void;
}

/** Sticky header — mirrors the RunnerClaimsTab Dialog header pattern. */
export default function CreateJobModalHeader({ breakdownFlow, headerDate, onClose }: CreateJobModalHeaderProps) {
  return (
    <div className="flex items-center justify-between border-b border-neutral-100 px-4 sm:px-6 py-3 sm:py-4 sticky top-0 bg-surface-raised z-10 shrink-0">
      <h2 className="text-base sm:text-lg font-semibold text-ink truncate pr-2">
        {breakdownFlow ? 'Add Recovery/Breakdown Job' : 'Add New Job'}: {headerDate}
      </h2>
      <button
        type="button"
        onClick={onClose}
        aria-label="Close"
        className="size-9 shrink-0 flex items-center justify-center rounded-lg hover:bg-neutral-100 text-neutral-400"
      >
        <svg className="size-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}>
          <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
        </svg>
      </button>
    </div>
  );
}
