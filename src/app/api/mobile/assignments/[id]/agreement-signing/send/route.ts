/**
 * POST /api/mobile/assignments/[id]/agreement-signing/send — email the
 * customer the signed copy. Body `{ to: email[1..3] }`. No stamped copy →
 * 409 AGREEMENT_SIGN_NOT_STAMPED; 10 sends per mobile user per hour (429);
 * mailer not configured → 503; a PDF over the attachment cap → 413.
 */
import { NextResponse, type NextRequest } from 'next/server';
import { z } from 'zod';
import { getMailerStatus, MAX_ATTACHMENT_BYTES, MailAttachmentTooLarge } from '@/lib/mailer';
import { checkRateLimit } from '@/lib/rate-limit';
import { mobileFail, mobileSigningRoute } from '@/server/agreementSigning/mobileAccess';
import { jobPlate } from '@/server/agreementSigning/jobFiles';
import { readSignedCopy } from '@/server/agreementSigning/mobileView';
import { readJson } from '@/server/agreementSigning/routeKit';
import { sendSigningCopy } from '@/server/agreementSigning/sendCopy';
import { getActiveForJob } from '@/server/agreementSigning/store';

const SEND_LIMIT = { max: 10, windowMs: 60 * 60 * 1000 };
const bodySchema = z.strictObject({ to: z.array(z.email().max(254)).min(1).max(3) });

export function POST(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  return mobileSigningRoute(request, context, 'write', 'send', async ({ mobileUser, pool, access }) => {
    const parsed = bodySchema.safeParse(await readJson(request));
    if (!parsed.success) return mobileFail('Give 1–3 valid email addresses', 400);
    const to = [...new Set(parsed.data.to.map(e => e.trim().toLowerCase()))];

    const row = await getActiveForJob(pool, access.jobId);
    if (!row || row.status !== 'signed' || row.stampStatus !== 'done' || !row.signedUrl) {
      return mobileFail("The signed copy isn't ready yet", 409, 'AGREEMENT_SIGN_NOT_STAMPED');
    }
    const limit = await checkRateLimit(`agreement-send:${mobileUser.id}`, SEND_LIMIT);
    if (!limit.allowed) return mobileFail('Too many emails sent — try again later', 429);
    if (!getMailerStatus().enabled) return mobileFail('Email is not set up', 503);

    const pdf = await readSignedCopy(row);
    if (!pdf) return mobileFail('The signed copy could not be read', 404);
    if (pdf.byteLength > MAX_ATTACHMENT_BYTES) return mobileFail('The PDF is too large to email', 413);

    try {
      const plate = await jobPlate(pool, access.jobId);
      const result = await sendSigningCopy({
        pool, row, plate, pdf, to,
        actor: { mobileUserId: mobileUser.id, name: mobileUser.fullName || mobileUser.email },
      });
      return NextResponse.json({
        success: true,
        data: { sentTo: to, sentAt: new Date().toISOString(), accepted: result.accepted, rejected: result.rejected },
      });
    } catch (error) {
      if (error instanceof MailAttachmentTooLarge) return mobileFail('The PDF is too large to email', 413);
      throw error;
    }
  });
}
