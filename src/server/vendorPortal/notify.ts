// Vendor e-mail notifications (spec §8). Fire-and-forget after commit: every
// export resolves (never rejects) and logs failures. No prices in e-mails.
import { getReadPool, sql } from '@/lib/db';
import { getMailerStatus, sendMail } from '@/lib/mailer';
import { redactContactInfo } from '@/lib/vendorPortal/redact';
import { resolveBaseUrl } from '@/server/quotationPortal';
import { trimmedOrNull } from './sqlRows';
import { vendorPortalEnabled } from './session';

export interface VendorReleasedNotice {
  quotationId: number;
  vendorId: string;
  vehicleNumber: string | null;
  workshopJobId: string;
}

let mailerWarned = false;
let urlWarned = false;

/** Test hook: re-arm the one-time configuration logs. */
export function resetNotifyWarnings(): void {
  mailerWarned = false;
  urlWarned = false;
}

/** Header values must never carry CR/LF (header injection). */
export const headerSafe = (value: string): string => value.replace(/[\r\n]+/g, ' ').trim();

export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * Public portal origin for e-mail links. Production refuses to guess (an
 * internal URL in a vendor's inbox is useless) → null = do not send; dev
 * falls back to the app URL with a warning.
 */
export function portalBaseUrl(): string | null {
  const configured = process.env.PORTAL_PUBLIC_URL?.trim();
  if (configured) return configured.replace(/\/+$/u, '');
  if (process.env.NODE_ENV === 'production') {
    if (!urlWarned) {
      urlWarned = true;
      console.error('[vendor-portal] PORTAL_PUBLIC_URL not set — vendor emails disabled');
    }
    return null;
  }
  if (!urlWarned) {
    urlWarned = true;
    console.warn('[vendor-portal] PORTAL_PUBLIC_URL not set — vendor email links use the app URL (dev only)');
  }
  return resolveBaseUrl();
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

export function releasedMessage(
  notice: VendorReleasedNotice,
  baseUrl: string,
): { subject: string; text: string; html: string } {
  const plate = notice.vehicleNumber?.trim() || 'Vehicle';
  const link = `${baseUrl}/v/jobs/${encodeURIComponent(notice.workshopJobId)}`;
  const subject = headerSafe(`FleetOps: ${plate} — new workshop job`);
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
  if (!vendorPortalEnabled()) return; // kill switch: no vendor e-mail at all
  try {
    if (!mailerReady()) return;
    const baseUrl = portalBaseUrl();
    if (!baseUrl) return;
    // A stored address with whitespace/CR/LF/list separators is dropped, not repaired.
    const to = (await vendorRecipients(notice.vendorId)).filter((e) => e !== '' && !/[\s,;]/.test(e));
    if (to.length === 0) {
      console.error(`[vendor-portal] no e-mail recipients for vendor ${notice.vendorId}; release notice skipped`);
      return;
    }
    await sendMail({ to, ...releasedMessage(notice, baseUrl) });
  } catch (error) {
    console.error('[vendor-portal] release notify failed:', error);
  }
}

export type VendorDecision = 'APPROVED' | 'REJECTED';

export interface VendorDecisionNotice {
  quotationId: number;
  decision: VendorDecision;
  reason?: string | null;
}

interface DecisionContext {
  vendorId: string;
  workshopJobId: string;
  kind: string;
  status: string;
  vehicleNumber: string | null;
  rejectionReason: string | null;
}

/** The vendor quote a decision is about; null for legacy (no vendor) quotes. */
async function loadDecisionContext(quotationId: number): Promise<DecisionContext | null> {
  const pool = await getReadPool();
  const r = await pool.request()
    .input('id', sql.Int, quotationId)
    .query<Record<string, unknown>>(`
      SELECT q.vendor_id, q.workshop_job_id, q.kind, q.status, q.rejection_reason,
             COALESCE(NULLIF(LTRIM(RTRIM(q.vehicle_regno)), ''), v.vehicle_number) AS vehicle_number
      FROM quotations q
      LEFT JOIN workshop_jobs wj ON wj.id = q.workshop_job_id
      LEFT JOIN vehicles v ON v.id = wj.vehicle_id
      WHERE q.id = @id
    `);
  const row = r.recordset?.[0];
  const vendorId = trimmedOrNull(row?.vendor_id);
  const workshopJobId = trimmedOrNull(row?.workshop_job_id);
  if (!row || !vendorId || !workshopJobId) return null;
  return {
    vendorId,
    workshopJobId,
    kind: String(row.kind ?? 'ORIGINAL').toUpperCase(),
    status: String(row.status ?? '').toUpperCase(),
    vehicleNumber: trimmedOrNull(row.vehicle_number),
    rejectionReason: trimmedOrNull(row.rejection_reason),
  };
}

export function decisionMessage(
  args: { decision: VendorDecision; vehicleNumber: string | null; kind: string; workshopJobId: string; reason: string | null },
  baseUrl: string,
): { subject: string; text: string; html: string } {
  const plate = args.vehicleNumber?.trim() || 'Vehicle';
  const approved = args.decision === 'APPROVED';
  const link = `${baseUrl}/v/jobs/${encodeURIComponent(args.workshopJobId)}`;
  const which = args.kind === 'SUPPLEMENTARY' ? 'supplementary quote' : 'quote';
  const subject = headerSafe(`FleetOps: ${plate} — quote ${approved ? 'approved' : 'needs changes'}`);
  const reason = args.reason ? redactContactInfo(args.reason).trim() : '';
  const lead = approved
    ? `Your ${which} for ${plate} has been approved. You are authorised to proceed.`
    : `Your ${which} for ${plate} needs changes before it can be approved.`;
  const text = [
    lead,
    ...(!approved && reason ? [`Reason: ${reason}`] : []),
    approved ? 'Job details:' : 'Please sign in to revise and resubmit:',
    link,
  ].join('\n\n');
  const html = [
    `<p>${escapeHtml(lead)}</p>`,
    ...(!approved && reason ? [`<p><strong>Reason:</strong> ${escapeHtml(reason)}</p>`] : []),
    `<p>${approved ? 'Job details:' : 'Please sign in to revise and resubmit:'}</p>`,
    `<p><a href="${escapeHtml(link)}">${escapeHtml(link)}</a></p>`,
  ].join('\n');
  return { subject, text, html };
}

/**
 * E-mail the vendor's users that their quote was approved / needs changes.
 * No-op for legacy quotes (no vendor) and when the stored status does not
 * match the decision (e.g. a mid-chain approval that moved to the next step).
 * No prices. Never throws.
 */
export async function notifyVendorDecision(notice: VendorDecisionNotice): Promise<void> {
  if (!vendorPortalEnabled()) return; // kill switch: no vendor e-mail at all
  try {
    const ctx = await loadDecisionContext(notice.quotationId);
    if (!ctx || ctx.status !== notice.decision) return;
    if (!mailerReady()) return;
    const baseUrl = portalBaseUrl();
    if (!baseUrl) return;
    const to = (await vendorRecipients(ctx.vendorId)).filter((e) => e !== '' && !/[\s,;]/.test(e));
    if (to.length === 0) {
      console.error(`[vendor-portal] no e-mail recipients for vendor ${ctx.vendorId}; decision notice skipped`);
      return;
    }
    const reason = notice.reason?.trim() || ctx.rejectionReason;
    await sendMail({
      to,
      ...decisionMessage({
        decision: notice.decision, vehicleNumber: ctx.vehicleNumber, kind: ctx.kind,
        workshopJobId: ctx.workshopJobId, reason,
      }, baseUrl),
    });
  } catch (error) {
    console.error('[vendor-portal] decision notify failed:', error);
  }
}

/**
 * Post-decision hook for every route that approves/rejects a QUOTATION
 * (called after the engine — or the legacy inline path — returned success).
 * Resolves, never rejects.
 */
export async function afterQuotationDecided(
  quotationId: number,
  decision: VendorDecision,
  reason?: string | null,
): Promise<void> {
  if (!vendorPortalEnabled() || !Number.isInteger(quotationId) || quotationId <= 0) return;
  await notifyVendorDecision({ quotationId, decision, reason });
}

/**
 * Generic workflow decide routes: forward only a QUOTATION instance that has
 * reached a terminal approved/rejected state. Resolves, never rejects.
 */
export async function afterWorkflowDecided(
  instance: { objectType?: string; objectId?: string; status?: string } | null | undefined,
  reason?: string | null,
): Promise<void> {
  if (!instance || instance.objectType !== 'QUOTATION') return;
  const status = String(instance.status ?? '').toLowerCase();
  if (status !== 'approved' && status !== 'rejected') return;
  await afterQuotationDecided(Number(instance.objectId), status === 'approved' ? 'APPROVED' : 'REJECTED', reason);
}
