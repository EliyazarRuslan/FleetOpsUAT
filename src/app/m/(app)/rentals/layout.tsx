import { Suspense } from 'react';
import Spinner from '@/components/ui/spinner';

export default function RentalsLayout({ children }: { children: React.ReactNode }) {
  return (
    <Suspense
      fallback={(
        <div className="flex flex-1 items-center justify-center py-20">
          <Spinner size="lg" />
        </div>
      )}
    >
      {children}
    </Suspense>
  );
}
