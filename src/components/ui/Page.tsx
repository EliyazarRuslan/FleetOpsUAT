import { cn } from '@/lib/utils';

/**
 * Standard page frame: full content width, one vertical rhythm. Every
 * dashboard route renders inside this so headers, tabs and tables line up
 * from page to page.
 */
export default function Page({ children, className }: { children: React.ReactNode; className?: string }) {
  return <div className={cn('page-container-fluid animate-fade-in space-y-5', className)}>{children}</div>;
}
