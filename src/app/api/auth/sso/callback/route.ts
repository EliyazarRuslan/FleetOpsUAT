import { NextRequest, NextResponse } from 'next/server';
import { randomBytes } from 'crypto';
import { jwtVerify } from 'jose';
import { signToken, setTokenCookie, hashPassword } from '@/lib/auth';
import { getPool, sql } from '@/lib/db';
import { logAudit } from '@/lib/audit';
import { resolveSsoCallbackRedirect } from '@/lib/sso-redirect';
import { fetchWithTimeout } from '@/server/http/fetchWithTimeout';
import type { Role } from '@/types/auth';
import { parseRolesCsv } from '@/types/auth';

const TENANT_ID = process.env.AZURE_AD_TENANT_ID;
const CLIENT_ID = process.env.AZURE_AD_CLIENT_ID;
const CLIENT_SECRET = process.env.AZURE_AD_CLIENT_SECRET;

// New SSO users default to CCE — the planner is the primary surface, and
// admins can raise/adjust roles from Settings → Users afterwards.
const DEFAULT_SSO_ROLE: Role = 'cce';

function getStateSecret(): Uint8Array {
  const raw = process.env.JWT_SECRET;
  if (!raw) throw new Error('JWT_SECRET environment variable is required');
  return new TextEncoder().encode(raw);
}

async function verifyState(
  raw: string,
): Promise<{ redirect: string; redirectUri?: string } | null> {
  if (!raw) return null;
  try {
    const { payload } = await jwtVerify(raw, getStateSecret());
    const redirect =
      typeof payload.redirect === 'string' &&
      payload.redirect.startsWith('/') &&
      !payload.redirect.startsWith('//')
        ? payload.redirect
        : '/';
    const redirectUri =
      typeof payload.redirectUri === 'string' ? payload.redirectUri : undefined;
    return { redirect, redirectUri };
  } catch {
    return null;
  }
}

interface GraphProfile {
  mail?: string;
  userPrincipalName?: string;
  displayName?: string;
}

interface TokenResponse {
  access_token?: string;
  id_token?: string;
}

interface UserRow {
  id: number;
  email: string;
  role: Role;
  roles?: string | null;
  branch_id: number | null;
  status: string;
  is_locked?: number | boolean | null;
}

// OAuth2 mandates the redirect URI be GET; the IdP redirects the user-agent here.
// The POST fetch to the token endpoint is required (Azure AD spec) and not a CSRF
// surface: the authorization code is single-use, tied to redirect_uri, and the
// signed `state` JWT is verified above (verifyState) before any side effect.
// react-doctor-disable-next-line react-doctor/nextjs-no-side-effect-in-get-handler
export async function GET(request: NextRequest) {
  if (!TENANT_ID || !CLIENT_ID || !CLIENT_SECRET) {
    const missing = ['AZURE_AD_TENANT_ID', 'AZURE_AD_CLIENT_ID', 'AZURE_AD_CLIENT_SECRET']
      .filter((k) => !process.env[k]);
    console.error('SSO callback misconfigured: missing env vars:', missing.join(', '));
    return NextResponse.json(
      { success: false, error: `SSO not configured: missing env vars: ${missing.join(', ')}` },
      { status: 500 },
    );
  }

  const code = request.nextUrl.searchParams.get('code');
  const rawState = request.nextUrl.searchParams.get('state') || '';
  const state = await verifyState(rawState);
  const error = request.nextUrl.searchParams.get('error');

  // Prefer redirect_uri embedded in state (public edge vs LAN). Fall back to
  // AZURE_AD_REDIRECT_URI / PUBLIC_APP_URL for legacy states.
  const choice = resolveSsoCallbackRedirect(request, state?.redirectUri, 'web');
  if (!choice) {
    console.error(
      '[sso/callback] no redirect URI: set AZURE_AD_REDIRECT_URI / PUBLIC_APP_URL (LAN) or carry redirectUri in state from public-edge start',
    );
    return NextResponse.json(
      { success: false, error: 'SSO not configured: missing redirect URI' },
      { status: 500 },
    );
  }
  const { base, redirectUri } = choice;

  if (!state) {
    console.error('[sso/callback] invalid or missing state JWT');
    return NextResponse.redirect(`${base}/login?error=sso_invalid_state`);
  }

  if (error || !code) {
    console.error('SSO error:', error);
    return NextResponse.redirect(`${base}/login?error=sso_denied`);
  }

  try {
    const tokenRes = await fetchWithTimeout(
      `https://login.microsoftonline.com/${TENANT_ID}/oauth2/v2.0/token`,
      {
        timeoutMs: 10_000,
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          client_id: CLIENT_ID,
          client_secret: CLIENT_SECRET,
          code,
          redirect_uri: redirectUri,
          grant_type: 'authorization_code',
          scope: 'openid profile email User.Read',
        }),
        // OAuth token exchange uses a one-time code; responses must never be cached.
        cache: 'no-store',
      },
    );

    if (!tokenRes.ok) {
      console.error('Token exchange failed:', tokenRes.status);
      return NextResponse.redirect(`${base}/login?error=sso_error`);
    }

    const tokens: TokenResponse = await tokenRes.json();

    let userEmail = '';
    let userName = '';

    if (tokens.access_token) {
      try {
        const graphRes = await fetchWithTimeout('https://graph.microsoft.com/v1.0/me', {
          // Short: on timeout we fall back to the ID token below.
          timeoutMs: 5_000,
          headers: { Authorization: `Bearer ${tokens.access_token}` },
          // Per-user identity lookup, must not be cached server-side.
          cache: 'no-store',
        });
        if (graphRes.ok) {
          const profile: GraphProfile = await graphRes.json();
          userEmail = (profile.mail || profile.userPrincipalName || '').toLowerCase().trim();
          userName = profile.displayName || '';
        }
      } catch {
        // fall through to ID token
      }
    }

    if (!userEmail && tokens.id_token) {
      try {
        const payload = JSON.parse(
          Buffer.from(tokens.id_token.split('.')[1], 'base64url').toString(),
        );
        userEmail = (payload.email || payload.preferred_username || '').toLowerCase().trim();
        userName = payload.name || '';
      } catch {
        // ignore
      }
    }

    if (!userEmail) {
      return NextResponse.redirect(`${base}/login?error=sso_no_email`);
    }

    const pool = await getPool();
    const lookup = await pool
      .request()
      .input('email', sql.NVarChar(255), userEmail)
      .query<UserRow>(
        `SELECT id, email, role, roles, branch_id, status,
                CASE WHEN locked_until IS NOT NULL AND locked_until > GETDATE() THEN 1 ELSE 0 END AS is_locked
         FROM users
         WHERE LOWER(email) = @email`,
      );

    let user = lookup.recordset[0];

    if (!user) {
      // Auto-provision: SSO-only user cannot password login (random hash never matches)
      const dummyHash = await hashPassword(randomBytes(32).toString('hex'));
      const fullName = userName || userEmail.split('@')[0];

      const insert = await pool
        .request()
        .input('email', sql.VarChar(255), userEmail)
        .input('full_name', sql.NVarChar(100), fullName)
        .input('role', sql.VarChar(30), DEFAULT_SSO_ROLE)
        .input('password_hash', sql.VarChar(255), dummyHash)
        .query<UserRow>(
          `INSERT INTO users (email, full_name, role, status, password_hash, must_change_password, last_login_at)
           OUTPUT INSERTED.id, INSERTED.email, INSERTED.role, INSERTED.branch_id, INSERTED.status
           VALUES (@email, @full_name, @role, 'active', @password_hash, 0, GETDATE())`,
        );

      user = insert.recordset[0];

      await logAudit({
        userId: user.id,
        action: 'SSO_USER_PROVISIONED',
        entityType: 'user',
        entityId: user.id,
        newValues: { sso_email: userEmail, sso_name: userName, default_role: DEFAULT_SSO_ROLE },
      });
    } else {
      if (user.status !== 'active') {
        await logAudit({
          userId: user.id,
          action: 'SSO_LOGIN_FAILED',
          entityType: 'user',
          entityId: user.id,
          newValues: { reason: 'Inactive' },
        });
        return NextResponse.redirect(`${base}/login?error=sso_account_inactive`);
      }

      if (user.is_locked) {
        await logAudit({
          userId: user.id,
          action: 'SSO_LOGIN_FAILED',
          entityType: 'user',
          entityId: user.id,
          newValues: { reason: 'Locked' },
        });
        return NextResponse.redirect(`${base}/login?error=account_locked`);
      }

      await pool
        .request()
        .input('id', sql.Int, user.id)
        .query(
          `UPDATE users SET must_change_password = 0, last_login_at = GETDATE(),
                  failed_login_count = 0, locked_until = NULL, updated_at = GETDATE() WHERE id = @id`,
        )
        .catch(() => {
          // Non-critical
        });
    }

    const token = await signToken({
      userId: user.id,
      email: user.email,
      role: user.role,
      roles: parseRolesCsv(user.roles, user.role),
      branchId: user.branch_id,
    });

    await logAudit({
      userId: user.id,
      action: 'SSO_LOGIN_SUCCESS',
      entityType: 'user',
      entityId: user.id,
      newValues: { sso_email: userEmail, sso_name: userName },
    });

    const redirectPath =
      state.redirect && state.redirect.startsWith('/') && !state.redirect.startsWith('//')
        ? state.redirect
        : '/';
    const response = NextResponse.redirect(`${base}${redirectPath}`);
    return setTokenCookie(response, token, request);
  } catch (err) {
    console.error('SSO callback error:', err);
    return NextResponse.redirect(`${base}/login?error=sso_error`);
  }
}
