import { NextRequest, NextResponse } from 'next/server';
import { requireRole, AuthError } from '@/lib/auth';
import { getMailerStatus } from '@/lib/mailer';
import { publicMailerStatus } from './publicStatus';

/**
 * Email / outbound-mailer status (Settings → Email Settings).
 *
 * GET — super_admin only. Read-only snapshot of the mailer config exposed by
 * the server runtime. Sensitive values (SMTP host, user and password, OAuth
 * client secret) are NEVER returned — only boolean "configured" flags. They remain managed
 * via server environment variables and cannot be edited from the admin UI.
 */
export async function GET(request: NextRequest) {
  try {
    await requireRole(request, ['super_admin']);
    return NextResponse.json({ success: true, data: publicMailerStatus(getMailerStatus()) });
  } catch (error) {
    if (error instanceof AuthError) {
      return NextResponse.json({ success: false, error: error.message }, { status: error.status });
    }
    console.error('[settings/email GET]', error);
    return NextResponse.json({ success: false, error: 'Failed to load email settings' }, { status: 500 });
  }
}
