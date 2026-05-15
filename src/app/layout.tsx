import type { Metadata, Viewport } from 'next';
import { Sora, JetBrains_Mono, Archivo } from 'next/font/google';
import './globals.css';
import { ThemeProvider, themePreloadScript } from '@/components/theme/ThemeProvider';

const sora = Sora({
  variable: '--font-sora',
  subsets: ['latin'],
  weight: ['200', '300', '400', '500', '600', '700', '800'],
  display: 'swap',
});

const jetbrainsMono = JetBrains_Mono({
  variable: '--font-jetbrains-mono',
  subsets: ['latin'],
  weight: ['400', '500', '600', '700'],
  display: 'swap',
});

const archivo = Archivo({
  variable: '--font-archivo',
  subsets: ['latin'],
  weight: ['400', '500', '600', '700', '800', '900'],
  display: 'swap',
});

export const metadata: Metadata = {
  title: 'FleetOps Command Center',
  description: 'Fleet management command center — Goldbell',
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
      className={`${sora.variable} ${jetbrainsMono.variable} ${archivo.variable} h-full antialiased`}
      suppressHydrationWarning
    >
      <head>
        {/* Pre-paint: stamp data-theme on <html> BEFORE React hydrates so the
            first frame already reflects the user's preference. Without this,
            dark-mode users would see a light flash. */}
        <script dangerouslySetInnerHTML={{ __html: themePreloadScript }} />
      </head>
      <body className="min-h-full flex flex-col">
        <ThemeProvider>{children}</ThemeProvider>
      </body>
    </html>
  );
}
