'use client';

interface PicCellProps {
  value: string;
}

/** Job PIC as a read-only row label. Seeded at creation from the job's
 *  creator; edited from the job's expanded panel, not from the row. */
export default function PicCell({ value }: PicCellProps) {
  return (
    <span className="inline-block rounded-md bg-neutral-100 px-2 py-0.5 text-xs font-medium text-neutral-700">
      {value || <span className="text-neutral-400">-</span>}
    </span>
  );
}
