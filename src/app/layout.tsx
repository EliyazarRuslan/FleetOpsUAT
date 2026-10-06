import type { Metadata, Viewport } from 'next';
import localFont from 'next/font/local';
import './globals.css';

import { TENANT } from '@/lib/tenant';
// Aligned with the GBCR CRM type system: Inter Tight (sans body) + Fraunces
// (serif display/headings). Self-hosted (src/app/fonts) so builds have no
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

const fraunces = localFont({
  src: './fonts/Fraunces-latin.woff2',
  variable: '--font-fraunces',
  weight: '100 900',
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

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html
      lang="en-GB"
      className={`${interTight.variable} ${jetbrainsMono.variable} ${fraunces.variable} h-full antialiased`}
      suppressHydrationWarning
    >
      <body className="min-h-full flex flex-col">{children}</body>
    </html>
  );
}
