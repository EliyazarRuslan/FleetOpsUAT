'use client';

import { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { useMobileAuth } from '@/lib/mobile/auth';
import Spinner from '@/components/ui/spinner';

/** `/m` entry — route to the app or to login based on session. */
// react-doctor-disable-next-line react-doctor/nextjs-missing-metadata -- client component; metadata in layout
export default function MobileIndexPage() {
  const { isAuthenticated, loading } = useMobileAuth();
  const router = useRouter();

  useEffect(() => {
    if (loading) return;
    router.replace(isAuthenticated ? '/m/assignments' : '/m/login');
  }, [loading, isAuthenticated, router]);

  return (
    <div className="flex flex-1 items-center justify-center py-20">
      <Spinner size="lg" />
    </div>
  );
}
