import type { Metadata } from 'next';
import { connection } from 'next/server';
import { vendorPortalEnabled } from '@/server/vendorPortal/session';
import ToastContainer from '@/components/ui/Toast';
import VendorQueryProvider from './_lib/VendorQueryProvider';
import VendorHeader from './_components/VendorHeader';

export const metadata: Metadata = {
  title: 'Vendor portal · GBCR FleetOps',
  robots: { index: false, follow: false },
};

/**
 * Shell for the vendor portal (`/v/*`). Fonts come from the root layout
 * (Inter Tight body, Fraunces display, JetBrains Mono figures); this layer
 * pins the cream "workshop ledger" surface, the vendor-only query client, the
 * skip link and the landmarks. The header renders only for a signed-in vendor.
 */
export default async function VendorLayout({ children }: { children: React.ReactNode }) {
  // Evaluate the kill switch per request (not at build time).
  await connection();
  if (!vendorPortalEnabled()) return <PortalUnavailable />;
  return (
    <VendorQueryProvider>
      <div className="flex min-h-[100dvh] flex-col bg-cream font-sans text-charcoal">
        <a
          href="#main"
          className="sr-only z-50 rounded-md bg-primary px-4 py-2 text-mobile-support font-semibold text-charcoal focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:outline-2 focus:outline-offset-2 focus:outline-charcoal"
        >
          Skip to content
        </a>
        <VendorHeader />
        <main id="main" tabIndex={-1} className="flex flex-1 flex-col focus:outline-none">
          {children}
        </main>
        <ToastContainer />
      </div>
    </VendorQueryProvider>
  );
}

/** Kill switch (VENDOR_PORTAL_ENABLED !== '1'): no portal UI, no API calls. */
function PortalUnavailable() {
  return (
    <main className="flex min-h-[100dvh] items-center justify-center bg-cream px-4 font-sans text-charcoal">
      <div className="card max-w-md p-6 text-center">
        <h1 className="text-lg font-semibold">The vendor portal is not available</h1>
        <p className="mt-2 text-sm text-neutral-600">Please contact Goldbell Car Rental for your workshop jobs.</p>
      </div>
    </main>
  );
}
