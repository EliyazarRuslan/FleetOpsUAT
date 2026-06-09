'use client';

import { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { useMobileAuth } from '@/lib/mobile/auth';
import BottomNav from '@/components/mobile/BottomNav';
import Spinner from '@/components/ui/spinner';

/**
 * Authenticated shell for the mobile console. Guards every `/m/(app)/*` screen
 * behind a valid mobile session and frames them with the bottom nav.
 */
export default function MobileAppLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const { isAuthenticated, loading } = useMobileAuth();
  const router = useRouter();

  useEffect(() => {
    if (!loading && !isAuthenticated) {
      router.replace('/m/login');
    }
  }, [loading, isAuthenticated, router]);

  if (loading || !isAuthenticated) {
    return (
      <div className="flex flex-1 items-center justify-center py-20">
        <Spinner size="lg" />
      </div>
    );
  }

  return (
    <>
      <div className="flex flex-1 flex-col overflow-y-auto">{children}</div>
      <BottomNav />
    </>
  );
}
