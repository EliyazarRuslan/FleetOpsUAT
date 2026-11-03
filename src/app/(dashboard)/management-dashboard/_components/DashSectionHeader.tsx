'use client';

interface Props {
  title: string;
  action?: React.ReactNode;
}

/** Section heading between clusters on every Management Dashboard tab. */
export default function DashSectionHeader({ title, action }: Props) {
  return (
    <div className="flex items-end justify-between gap-3">
      <h2 className="section-title">{title}</h2>
      {action}
    </div>
  );
}
