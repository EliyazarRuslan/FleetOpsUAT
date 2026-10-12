'use client';

import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';

interface CaseDetailProps {
  /** A CaseHeader, when the detail is not inside a Dialog that draws its own header. */
  header?: ReactNode;
  /** CaseSection, CaseHistory and CaseAttachments blocks, in reading order. */
  children: ReactNode;
  className?: string;
}

/**
 * Body of a case detail view — the shared rhythm every case type uses:
 * header (optional), then sections, history and attachments. Inside a drawer
 * pass the CaseHeader to Dialog's `header` and render CaseDetail as the body.
 */
export default function CaseDetail({ header, children, className }: CaseDetailProps) {
  return (
    <div className={cn('space-y-6 px-6 py-5', className)}>
      {header && <div className="border-b border-[var(--color-warm-border)] pb-4">{header}</div>}
      {children}
    </div>
  );
}
