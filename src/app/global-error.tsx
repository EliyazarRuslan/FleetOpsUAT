'use client';

import { useLayoutEffect } from 'react';
import { clearLook } from '@/lib/theme/dom';
import './global-error.css';

/** Root-layout failures replace the whole document, including its providers. */
export default function GlobalError({ error, retry }: {
  error: Error & { digest?: string };
  retry: () => void;
}) {
  useLayoutEffect(clearLook, []);

  return (
    <html lang="en-GB" suppressHydrationWarning>
      <head>
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <title>FleetOps — Something went wrong</title>
      </head>
      <body className="global-error-page">
        <main className="global-error-card" aria-labelledby="global-error-title">
          <p className="global-error-eyebrow">FleetOps</p>
          <h1 id="global-error-title">Something went wrong</h1>
          <p>We couldn’t load this page. Please try again.</p>
          {error.digest && <p className="global-error-reference">Ref: {error.digest}</p>}
          <div className="global-error-actions">
            <button type="button" onClick={retry}>Try again</button>
            {/* eslint-disable-next-line @next/next/no-html-link-for-pages -- Recover with a fresh document when the root layout or its router state failed. */}
            <a href="/">Back to FleetOps</a>{/* react-doctor-disable-line react-doctor/nextjs-no-a-element -- global-error replaces the root layout after a crash; the client router may be the broken part, so recovery must be a full document load, not a <Link> soft navigation */}
          </div>
        </main>
      </body>
    </html>
  );
}
