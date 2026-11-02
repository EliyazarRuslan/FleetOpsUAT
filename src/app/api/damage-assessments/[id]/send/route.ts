import type { NextRequest } from 'next/server';
import { z } from 'zod';
import { getPool } from '@/lib/db';
import { sendSettlementSchema } from '@/lib/damageBilling/assessmentSchemas';
import { getMailerStatus, MailAttachmentTooLarge } from '@/lib/mailer';
import { checkRateLimit } from '@/lib/rate-limit';
import { actorOf, damageRoute, fail, invalid, jsonBody, ok } from '@/server/damageBilling/http';
import { sendSettlement } from '@/server/damageBilling/settle';

/**
 * POST /api/damage-assessments/[id]/send { rowVersion, to[1-5], cc[0-5], message? }
 * — email the signed statement PDF to the customer, then (one transaction)
 * status SENT + a DRAFT Customer Charge (source DAMAGE). Same guards as the
 * quotation send: same-origin, JSON, zod, 20 / hour / user, 503 when mail is
 * off, 413 when the PDF is over the attachment cap. damage:send.
 */
const SEND_LIMIT = { max: 20, windowMs: 60 * 60 * 1000 };

export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  return damageRoute(request, 'send', { actions: ['damage:send'], write: true }, async (user) => {
    const id = z.uuid().safeParse((await params).id);
    if (!id.success) return fail(404, 'Not found');
    const parsed = sendSettlementSchema.safeParse(await jsonBody(request));
    if (!parsed.success) return invalid(parsed.error.issues);
    const limit = await checkRateLimit(`damage-send:${user.userId}`, SEND_LIMIT);
    if (!limit.allowed) return fail(429, 'Too many settlement emails — try again later', { code: 'RATE_LIMITED' });
    if (!getMailerStatus().enabled) return fail(503, 'Email is not set up', { code: 'MAIL_OFF' });
    try {
      return ok(await sendSettlement(await getPool(), id.data, parsed.data, actorOf(user)));
    } catch (error) {
      if (error instanceof MailAttachmentTooLarge) return fail(413, error.message, { code: 'TOO_LARGE' });
      throw error;
    }
  });
}
