import type { Metadata, Viewport } from 'next';
import MobileQueryProvider from '@/components/providers/MobileQueryProvider';
import { MobileAuthProvider } from '@/lib/mobile/auth';
import AppProxyServiceWorkerTeardown from '@/components/mobile/AppProxyServiceWorkerTeardown';

import { TENANT } from '@/lib/tenant';
export const metadata: Metadata = {
  title: `${TENANT.productName} Mobile — ${TENANT.name}`,
  manifest: '/manifest.webmanifest',
  robots: { index: false, follow: false },
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  // No maximumScale: pinch-zoom stays available (WCAG 1.4.4). Inputs are
  // ≥16px on phones (globals.css), so iOS does not auto-zoom on focus.
  viewportFit: 'cover',
  themeColor: '#F5A623',
};

/**
 * Root layout for the mobile-web console (`/m/*`).
 *
 * Wraps every mobile screen in the auth context + React Query. The cream page
 * background and a phone-width centered column keep the surface usable on
 * desktop while feeling native on a handset.
 */
export default function MobileRootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <MobileQueryProvider>
      <MobileAuthProvider>
        <AppProxyServiceWorkerTeardown />
        <div className="min-h-[100dvh] bg-[var(--color-cream)]">
          <div className="mx-auto flex min-h-[100dvh] w-full max-w-md flex-col md:max-w-3xl lg:max-w-5xl bg-[var(--color-cream)] shadow-sm">
            {children}
          </div>
        </div>
      </MobileAuthProvider>
    </MobileQueryProvider>
  );
}
