import { NextRequest, NextResponse } from 'next/server';
import { SignJWT } from 'jose';
import { resolvePublicAppUrl } from '@/lib/public-url';

const TENANT_ID = process.env.AZURE_AD_TENANT_ID;
const CLIENT_ID = process.env.AZURE_AD_CLIENT_ID;
const STATIC_REDIRECT_URI = process.env.AZURE_AD_REDIRECT_URI;

function sanitizeRedirect(url: string | null): string {
  if (!url) return '/';
  // Allow only relative paths starting with a single '/' (reject '//' and absolute URLs)
  if (url.startsWith('/') && !url.startsWith('//') && !/^[a-z][a-z\d+\-.]*:/i.test(url)) return url;
  return '/';
}

function getStateSecret(): Uint8Array {
  const raw = process.env.JWT_SECRET;
  if (!raw) throw new Error('JWT_SECRET environment variable is required');
  return new TextEncoder().encode(raw);
}

async function signState(redirect: string): Promise<string> {
  return new SignJWT({ redirect })
    .setProtectedHeader({ alg: 'HS256' })
    .setExpirationTime('10m')
    .sign(getStateSecret());
}

export async function GET(request: NextRequest) {
  if (!TENANT_ID || !CLIENT_ID) {
    return NextResponse.json(
      { success: false, error: 'SSO not configured: missing AZURE_AD_TENANT_ID or AZURE_AD_CLIENT_ID' },
      { status: 500 },
    );
  }

  const safeRedirect = sanitizeRedirect(request.nextUrl.searchParams.get('redirect'));

  const staticUri = STATIC_REDIRECT_URI?.trim();
  let redirectUri: string;
  if (staticUri) {
    // Explicit match to Entra app registration (recommended for HTTPS + custom port).
    redirectUri = staticUri;
  } else {
    // Build from trusted public URL — never from attacker-controllable Host /
    // X-Forwarded-* in production. Initiation and callback MUST agree.
    const base = resolvePublicAppUrl(request);
    if (!base) {
      console.error(
        '[sso] PUBLIC_APP_URL is not set in production; refusing to build redirect URI from request headers',
      );
      return NextResponse.json(
        { success: false, error: 'SSO not configured: PUBLIC_APP_URL is required in production' },
        { status: 500 },
      );
    }
    redirectUri = `${base}/api/auth/sso/callback`;
  }

  const params = new URLSearchParams({
    client_id: CLIENT_ID,
    response_type: 'code',
    redirect_uri: redirectUri,
    response_mode: 'query',
    scope: 'openid profile email User.Read',
    state: await signState(safeRedirect),
    prompt: 'select_account',
  });

  const authUrl = `https://login.microsoftonline.com/${TENANT_ID}/oauth2/v2.0/authorize?${params}`;

  return NextResponse.redirect(authUrl);
}
