'use client';

import type { ReactNode } from 'react';

interface FieldRowProps {
  label: string;
  children: ReactNode;
}

/** Two-line label-on-top field used inside the mobile expanded job card. */
export default function FieldRow({ label, children }: FieldRowProps) {
  return (
    <div>
      <span className="field-label text-xs font-semibold uppercase tracking-wider text-neutral-400">{label}</span>
      <div className="mt-0.5">{children}</div>
    </div>
  );
}
