'use client';

import { Suspense, useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { useMobileAuth } from '@/lib/mobile/auth-context';
import { requestPersistentStorage } from '@/lib/offline/persistentStorage';
import BottomNav from '@/components/mobile/BottomNav';
import OfflineBanner from '@/components/mobile/OfflineBanner';
import FlashToast from '@/components/mobile/FlashToast';
import ReceiptHost from '@/components/mobile/ReceiptHost';
import ServiceWorkerRegister from '@/components/mobile/ServiceWorkerRegister';
import ChunkErrorRecovery from '@/components/ChunkErrorRecovery';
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
      // react-doctor-disable-next-line react-doctor/nextjs-no-client-side-redirect -- mobile auth is client-side (JWT in localStorage); the server cannot know auth state, so a server redirect() is impossible here
      router.replace('/m/login');
    }
  }, [loading, isAuthenticated, router]);

  // Ask for durable storage once the user is in — the offline queue (and its
  // photo blobs) must survive Android storage pressure.
  useEffect(() => {
    if (isAuthenticated) void requestPersistentStorage();
  }, [isAuthenticated]);

  if (loading || !isAuthenticated) {
    return (
      <div className="flex flex-1 items-center justify-center py-20">
        <Spinner size="lg" />
      </div>
    );
  }

  return (
    <>
      <ChunkErrorRecovery />
      <ServiceWorkerRegister />
      <OfflineBanner />
      <FlashToast />
      <ReceiptHost />
      {/* The one scroll area: min-h-0 lets it shrink inside the fixed-height
          shell so headers / action bars stick and the bottom nav stays put;
          `relative` keeps absolutely placed bits (sr-only labels) inside it;
          screens never shrink below their content (a squeezed screen's
          sticky header would scroll away). */}
      <div className="relative flex min-h-0 flex-1 flex-col overflow-y-auto overscroll-contain [&>*]:shrink-0">
        {/* Detail screens read their record id via useSearchParams, which needs a
            Suspense boundary above it for the static prerender. */}
        <Suspense fallback={<SuspenseSpinner />}>{children}</Suspense>
      </div>
      <BottomNav />
    </>
  );
}

function SuspenseSpinner() {
  return (
    <div className="flex flex-1 items-center justify-center py-20">
      <Spinner size="lg" />
    </div>
  );
}
