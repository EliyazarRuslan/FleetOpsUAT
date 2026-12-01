import type { Metadata, Viewport } from 'next';
import MobileQueryProvider from '@/components/providers/MobileQueryProvider';
import { MobileAuthProvider } from '@/lib/mobile/auth';
import AppProxyServiceWorkerTeardown from '@/components/mobile/AppProxyServiceWorkerTeardown';

import { TENANT } from '@/lib/tenant';
export const metadata: Metadata = {
  title: `${TENANT.productName} Mobile — ${TENANT.name}`,
  manifest: '/manifest.webmanifest',
  // iPhone "Add to Home Screen": opens full-screen like an app (needed for
  // job alerts on iOS, which only reach a home-screen app) with this icon.
  appleWebApp: { capable: true, title: 'FleetOps', statusBarStyle: 'default' },
  icons: { apple: '/icons/apple-touch-icon.png' },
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
        {/* Fixed-height viewport shell: screens scroll inside it (the (app)
            layout's scroll area), so sticky action bars stay pinned above the
            bottom nav. Routes without that scroll area (login, SSO) scroll here. */}
        <div className="h-[100dvh] overflow-hidden bg-[var(--color-cream)]">
          <div className="relative mx-auto flex h-[100dvh] w-full max-w-md flex-col overflow-y-auto pt-[env(safe-area-inset-top)] md:max-w-3xl lg:max-w-5xl bg-[var(--color-cream)] shadow-sm">
            {children}
          </div>
        </div>
      </MobileAuthProvider>
    </MobileQueryProvider>
  );
}
