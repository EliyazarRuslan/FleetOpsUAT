import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';

/**
 * Standard page frame: full content width, one vertical rhythm. Every
 * dashboard route renders inside this so headers, tabs and tables line up
 * from page to page.
 *
 * `layout="flat"` opts into the flat sheet (edge-to-edge, sections split by
 * 1px rules); styling lives in `src/app/flat/*.css`, keyed on `data-layout`.
 */
export default function Page({ children, className, layout }: { children: ReactNode; className?: string; layout?: 'flat' }) {
  if (layout === 'flat') {
    return (
      <div data-layout="flat" className={cn('page-flat animate-fade-in flex min-h-full flex-col [container:list-page/inline-size]', className)}>
        {children}
      </div>
    );
  }
  return <div className={cn('page-container-fluid animate-fade-in space-y-5 [container:list-page/inline-size]', className)}>{children}</div>;
}
