import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { requireRole, AuthError } from '@/lib/auth';
import { getMailerStatus, sendMail } from '@/lib/mailer';

/**
 * Send a test email (Settings → Email Settings → "Send test email").
 *
 * POST — super_admin only. Sends a fixed diagnostic message to the supplied
 * address using the server-side mailer config. Used to verify SMTP works
 * end-to-end without exposing credentials.
 */
const bodySchema = z.object({
  to: z.string().email('A valid recipient email is required'),
});

export async function POST(request: NextRequest) {
  try {
    const user = await requireRole(request, ['super_admin']);

    const status = getMailerStatus();
    if (!status.enabled) {
      return NextResponse.json(
        { success: false, error: 'Mailer is not fully configured (host, user, and password required).' },
        { status: 400 },
      );
    }

    const parsed = bodySchema.safeParse(await request.json().catch(() => ({})));
    if (!parsed.success) {
      return NextResponse.json(
        { success: false, error: parsed.error.issues[0]?.message ?? 'Invalid request' },
        { status: 422 },
      );
    }

    const result = await sendMail({
      to: parsed.data.to,
      subject: 'FleetOps test email',
      text: `This is a test email from FleetOps Command Center.\n\nTriggered by: ${user.email ?? 'admin'}\nTransport: ${status.transport} via ${status.smtp.host}:${status.smtp.port}`,
      html: `
        <div style="font-family:system-ui,sans-serif;font-size:14px;color:#1f2937">
          <h2 style="margin:0 0 8px">FleetOps test email</h2>
          <p>This is a test email from <strong>FleetOps Command Center</strong>.</p>
          <p style="color:#6b7280;font-size:12px">
            Triggered by: ${user.email ?? 'admin'}<br/>
            Transport: ${status.transport} via ${status.smtp.host}:${status.smtp.port}
          </p>
        </div>`,
    });

    return NextResponse.json({ success: true, data: result });
  } catch (error) {
    if (error instanceof AuthError) {
      return NextResponse.json({ success: false, error: error.message }, { status: error.status });
    }
    const message = error instanceof Error ? error.message : 'Failed to send test email';
    console.error('[settings/email/test POST]', error);
    return NextResponse.json({ success: false, error: message }, { status: 500 });
  }
}
