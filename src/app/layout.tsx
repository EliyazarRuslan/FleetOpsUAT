import type { Metadata, Viewport } from 'next';
import { connection } from 'next/server';
import { headers } from 'next/headers';
import localFont from 'next/font/local';
import './globals.css';
import './csp-static.css';
import { CspStyleProvider } from '@/components/security/CspStyleProvider';
import { WebVitals } from '@/components/perf/WebVitals';

import { THEME_BOOT_SOURCE } from '@/lib/theme/boot';
import DashboardThemeBoot from './DashboardThemeBoot';
import { TENANT } from '@/lib/tenant';
// Shared desktop/mobile typography: Inter Tight, with JetBrains Mono for
// technical readouts. Self-hosted (src/app/fonts) so builds have no
// Google Fonts network dependency.
const interTight = localFont({
  src: './fonts/InterTight-latin.woff2',
  variable: '--font-inter-tight',
  weight: '100 900',
  display: 'swap',
});

const jetbrainsMono = localFont({
  src: './fonts/JetBrainsMono-latin.woff2',
  variable: '--font-jetbrains-mono',
  weight: '100 800',
  display: 'swap',
});

export const metadata: Metadata = {
  title: 'FleetOps Command Center',
  description: `Fleet management command center — ${TENANT.name}`,
  robots: { index: false, follow: false },
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
};

export default async function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  // Per-request CSP nonces cannot be attached to prerendered HTML.
  await connection();
  const nonce = (await headers()).get('x-nonce') ?? undefined;
  return (
    <html
      lang="en-GB"
      className={`${interTight.variable} ${jetbrainsMono.variable} h-full antialiased`}
      suppressHydrationWarning
    >
      <head>
        <DashboardThemeBoot>
          <script nonce={nonce} dangerouslySetInnerHTML={{ __html: THEME_BOOT_SOURCE }} />
        </DashboardThemeBoot>
      </head>
      <body className="min-h-full flex flex-col">
        <WebVitals />
        <CspStyleProvider nonce={nonce}>{children}</CspStyleProvider>
      </body>
    </html>
  );
}
