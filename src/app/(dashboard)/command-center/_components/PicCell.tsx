'use client';

interface PicCellProps {
  value: string;
}

/** Read-only PIC label — fixed at job creation from the logged-in user. */
export default function PicCell({ value }: PicCellProps) {
  return (
    <span className="inline-block rounded-md bg-neutral-100 px-2 py-0.5 text-xs font-medium text-neutral-700">
      {value || <span className="text-neutral-400">-</span>}
    </span>
  );
}
