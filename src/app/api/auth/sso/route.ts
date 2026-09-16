import { NextRequest, NextResponse } from 'next/server';
import { SignJWT } from 'jose';
import { resolveSsoStartRedirect } from '@/lib/sso-redirect';

const TENANT_ID = process.env.AZURE_AD_TENANT_ID;
const CLIENT_ID = process.env.AZURE_AD_CLIENT_ID;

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

async function signState(redirect: string, redirectUri: string): Promise<string> {
  return new SignJWT({ redirect, redirectUri })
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
  const choice = resolveSsoStartRedirect(request, 'web');
  if (!choice) {
    console.error(
      '[sso] no redirect URI: set AZURE_AD_REDIRECT_URI / PUBLIC_APP_URL (LAN) or AZURE_AD_PUBLIC_REDIRECT_URI / MOBILE_PUBLIC_HOSTS (public edge)',
    );
    return NextResponse.json(
      {
        success: false,
        error:
          'SSO not configured: set AZURE_AD_REDIRECT_URI or PUBLIC_APP_URL (and AZURE_AD_PUBLIC_REDIRECT_URI or MOBILE_PUBLIC_HOSTS for the public mobile host)',
      },
      { status: 500 },
    );
  }

  const params = new URLSearchParams({
    client_id: CLIENT_ID,
    response_type: 'code',
    redirect_uri: choice.redirectUri,
    response_mode: 'query',
    scope: 'openid profile email User.Read',
    state: await signState(safeRedirect, choice.redirectUri),
    prompt: 'select_account',
  });

  const authUrl = `https://login.microsoftonline.com/${TENANT_ID}/oauth2/v2.0/authorize?${params}`;

  return NextResponse.redirect(authUrl);
}
