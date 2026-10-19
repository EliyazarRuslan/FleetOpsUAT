// Vendor e-mail notifications (spec §8). Fire-and-forget after commit: every
// export resolves (never rejects) and logs failures. No prices in e-mails.
import { getReadPool, sql } from '@/lib/db';
import { getMailerStatus, sendMail } from '@/lib/mailer';
import { resolveBaseUrl } from '@/server/quotationPortal';

export interface VendorReleasedNotice {
  quotationId: number;
  vendorId: string;
  vehicleNumber: string | null;
  workshopJobId: string;
}

let mailerWarned = false;

/** Test hook: re-arm the one-time "mailer not configured" log. */
export function resetNotifyWarnings(): void {
  mailerWarned = false;
}

export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function portalBaseUrl(): string {
  const configured = process.env.PORTAL_PUBLIC_URL?.trim();
  return configured ? configured.replace(/\/+$/u, '') : resolveBaseUrl();
}

/** Active vendor users with an e-mail; falls back to fc_vendors.email. */
export async function vendorRecipients(vendorId: string): Promise<string[]> {
  const pool = await getReadPool();
  const r = await pool.request()
    .input('vendorId', sql.NVarChar(100), vendorId)
    .query<{ email: string | null }>(`
      SELECT u.email FROM fc_vendor_users u
      WHERE u.vendor_id = @vendorId AND u.active = 1 AND u.email IS NOT NULL AND LTRIM(RTRIM(u.email)) <> ''
      UNION ALL
      SELECT v.email FROM fc_vendors v
      WHERE v.id = @vendorId AND v.email IS NOT NULL AND LTRIM(RTRIM(v.email)) <> ''
        AND NOT EXISTS (
          SELECT 1 FROM fc_vendor_users u2
          WHERE u2.vendor_id = @vendorId AND u2.active = 1 AND u2.email IS NOT NULL AND LTRIM(RTRIM(u2.email)) <> ''
        )
    `);
  const emails = (r.recordset ?? []).map((row) => String(row.email ?? '').trim().toLowerCase()).filter(Boolean);
  return [...new Set(emails)];
}

function mailerReady(): boolean {
  if (getMailerStatus().enabled) return true;
  if (!mailerWarned) {
    mailerWarned = true;
    console.error('[vendor-portal] mailer not configured — vendor e-mails skipped');
  }
  return false;
}

export function releasedMessage(notice: VendorReleasedNotice): { subject: string; text: string; html: string } {
  const plate = notice.vehicleNumber?.trim() || 'Vehicle';
  const link = `${portalBaseUrl()}/v/jobs/${encodeURIComponent(notice.workshopJobId)}`;
  const subject = `FleetOps: ${plate} — new workshop job`;
  const text = [
    `A new workshop job for ${plate} has been released to you on the FleetOps vendor portal.`,
    'Please sign in to review the job and submit your quotation:',
    link,
  ].join('\n\n');
  const html = [
    `<p>A new workshop job for <strong>${escapeHtml(plate)}</strong> has been released to you on the FleetOps vendor portal.</p>`,
    '<p>Please sign in to review the job and submit your quotation:</p>',
    `<p><a href="${escapeHtml(link)}">${escapeHtml(link)}</a></p>`,
  ].join('\n');
  return { subject, text, html };
}

/** E-mail the vendor's users that a job was released to them. Never throws. */
export async function notifyVendorReleased(notice: VendorReleasedNotice): Promise<void> {
  try {
    if (!mailerReady()) return;
    const to = await vendorRecipients(notice.vendorId);
    if (to.length === 0) {
      console.error(`[vendor-portal] no e-mail recipients for vendor ${notice.vendorId}; release notice skipped`);
      return;
    }
    await sendMail({ to, ...releasedMessage(notice) });
  } catch (error) {
    console.error('[vendor-portal] release notify failed:', error);
  }
}
