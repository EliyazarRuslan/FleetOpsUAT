import path from 'node:path';
import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  output: 'standalone',
  poweredByHeader: false,
  allowedDevOrigins: ['127.0.0.1', '10.10.0.71', '10.10.0.80', '10.10.0.88', '10.10.0.93', '10.10.0.95', '10.10.0.121', '10.10.0.139', '10.10.0.179', '10.10.0.198', '10.10.0.213', '192.168.0.14', '192.168.65.75'],
  turbopack: {
    root: path.resolve(__dirname),
  },
  serverExternalPackages: ['mssql'],
  experimental: {
    // Proxy buffers request bodies (10MB default) — CCE fleet listing Excel
    // uploads run ~13MB, which truncated the multipart body and broke
    // FormData parsing on /api/fleet/upload/preview. Mobile video evidence
    // (/api/mobile/photos) is capped at 100MB per clip, hence the headroom.
    proxyClientMaxBodySize: '110mb',
  },
  // Defense-in-depth for the public workshop quotation portal (exposed via the
  // DMZ reverse proxy). The proxy is the primary gate; these headers harden the
  // app itself. Everything else stays VPN-only.
  // Bare /uploads/* links that are NOT on this host's disk fall through to
  // the media proxy, which serves SharePoint-mapped files (and 404s cleanly
  // otherwise). afterFiles = files present under public/uploads still serve
  // statically; only misses reach the proxy.
  // Pre-2026-09 mobile detail URLs carried the id as a path segment. Static
  // ?id= routes replaced them so the service worker can precache every screen;
  // keep old bookmarks / notification links working.
  async redirects() {
    return [
      // The static guide was replaced by the in-app /guide.
      { source: '/user-guide.html', destination: '/guide', permanent: false },
      { source: '/m/assignments/breakdown/:id', destination: '/m/assignments/breakdown?id=:id', permanent: false },
      { source: '/m/assignments/detailing/:id((?!agreement$).*)', destination: '/m/assignments/detailing?id=:id', permanent: false },
      { source: '/m/recoveries/job/:id', destination: '/m/recoveries/job?id=:id', permanent: false },
      { source: '/m/recoveries/:id((?!new$|detail$|job$).*)', destination: '/m/recoveries/detail?id=:id', permanent: false },
      { source: '/m/voucher-forms/:id((?!detail$).*)', destination: '/m/voucher-forms/detail?id=:id', permanent: false },
    ];
  },
  async rewrites() {
    return {
      afterFiles: [{ source: '/uploads/:path*', destination: '/api/media/:path*' }],
      // Condition photos always go through /api/media, even when on this
      // host's disk, so the route can refuse `*.orig.*` originals (full EXIF).
      // The second rule catches any other `*.orig.*` before static serving;
      // the media route then answers 404 (or 400 if the slashes arrive encoded).
      beforeFiles: [
        { source: '/uploads/vehicle-condition/:path*', destination: '/api/media/vehicle-condition/:path*' },
        // Accident statement files (NRIC, IC copies, the signed PDF) are never
        // served from disk or the media route — access-checked routes only.
        // Case-insensitive: Windows / macOS disks would serve /uploads/Accident-Reports/… otherwise.
        {
          source: '/uploads/:bucket([aA][cC][cC][iI][dD][eE][nN][tT]-[rR][eE][pP][oO][rR][tT][sS])/:path*',
          destination: '/api/media/:bucket/:path*',
        },
        // Damage settlement PDFs (customer data) — same rule; staff fetch them
        // via GET /api/damage-assessments/[id]/pdf only.
        {
          source: '/uploads/:bucket([dD][aA][mM][aA][gG][eE]-[sS][eE][tT][tT][lL][eE][mM][eE][nN][tT][sS])/:path*',
          destination: '/api/media/:bucket/:path*',
        },
        // Pre-open QC Log PDFs (staff names, typed signatures) — same rule;
        // staff fetch them via GET /api/pre-open/[id]/pdf only.
        {
          source: '/uploads/:bucket([pP][rR][eE][oO][pP][eE][nN]-[qQ][cC])/:path*',
          destination: '/api/media/:bucket/:path*',
        },
        { source: '/uploads/:path(.*\\.[oO][rR][iI][gG]\\.[A-Za-z0-9]+)', destination: '/api/media/:path' },
      ],
      fallback: [],
    };
  },
  async headers() {
    const hardened = [
      { key: 'X-Content-Type-Options', value: 'nosniff' },
      { key: 'X-Frame-Options', value: 'DENY' },
      { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
      // Same-origin camera + location for the mobile condition check (see src/proxy.ts).
      { key: 'Permissions-Policy', value: 'camera=(self), microphone=(), geolocation=(self), payment=()' },
    ];
    return [
      // HTML/RSC documents must not sit in a proxy or browser cache across
      // deploys — otherwise Command Center keeps the previous JS shell and
      // operators still see the old Claim / Allowance card after a rebuild.
      {
        source: '/:path((?!_next/static|_next/image|uploads/).*)',
        headers: [{ key: 'Cache-Control', value: 'private, no-cache, no-store, must-revalidate' }],
      },
      {
        source: '/',
        headers: [{ key: 'Cache-Control', value: 'private, no-cache, no-store, must-revalidate' }],
      },
      { source: '/q/:path*', headers: hardened },
      {
        source: '/api/quotations/portal/:path*',
        headers: [...hardened, { key: 'Cache-Control', value: 'no-store' }],
      },
      // The service worker script must never be HTTP-cached — a stale sw.js
      // delays cache-strategy fixes reaching installed PWA clients by up to 24h.
      {
        source: '/sw.js',
        headers: [{ key: 'Cache-Control', value: 'no-cache, must-revalidate' }],
      },
      // Job alerts worker + its shared handlers (also imported by sw.js).
      {
        source: '/:file(sw-push|sw-push-handlers).js',
        headers: [{ key: 'Cache-Control', value: 'no-cache, must-revalidate' }],
      },
    ];
  },
};

export default nextConfig;
