import type { NextRequest } from 'next/server';
import { z } from 'zod';
import { requireModuleView } from '@/server/accessControl';
import { checkRateLimit } from '@/lib/rate-limit';
import { agreementColumnsReady } from '@/server/detailing/agreementColumns';
import { lookupAgreementByPlate } from '@/server/maximo/agreementLookup';
import { failure, publicMatch, reply } from '../agreementResponse';

const query = z.object({ plate: z.string().trim().min(1).max(50), fresh: z.enum(['0','1']).optional() }).strict();

export async function GET(request: NextRequest) {
  try {
    const user = await requireModuleView(request, 'detailing');
    const parsed = query.safeParse(Object.fromEntries(request.nextUrl.searchParams));
    if (!parsed.success) return reply(400, 'Invalid plate or lookup options');
    const fresh = parsed.data.fresh === '1';
    const limit = await checkRateLimit(`agreement:${user.userId}`, { max: 60, windowMs: 60000 });
    if (!limit.allowed) return reply(429, 'Too many requests');
    if (fresh) {
      const forced = await checkRateLimit(`agreement:fresh:${user.userId}`, { max: 15, windowMs: 60000 });
      if (!forced.allowed) return reply(429, 'Too many requests');
    }
    // Nothing can be saved before the columns exist, so do not offer a number to fill in.
    if (!await agreementColumnsReady()) return reply(200, publicMatch({ kind: 'unavailable', reason: 'unconfigured' }));
    return reply(200, publicMatch(await lookupAgreementByPlate(parsed.data.plate, { fresh })));
  } catch (error) { return failure(error); }
}
