import { agreementColumnsReady } from '@/server/detailing/agreementColumns';
import type { NextRequest } from 'next/server';
import { z } from 'zod';
import { requireModuleView } from '@/server/accessControl';
import { canEditField } from '@/server/fieldPermissions';
import { rolesOf } from '@/types/auth';
import { checkRateLimit } from '@/lib/rate-limit';
import { agreementStatusLabel } from '@/lib/agreementStatus';
import { refreshJobAgreements } from '@/server/detailing/agreementRefresh';
import { failure, publicMatch, reply } from '../agreementResponse';

const body = z.object({ id: z.string().trim().min(1).max(100), fresh: z.boolean().optional() }).strict();

export async function POST(request: NextRequest) {
  try {
    const user = await requireModuleView(request, 'detailing');
    const parsed = body.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return reply(400, 'Invalid refresh request');
    const limit = await checkRateLimit(`agreement:refresh:${user.userId}`, { max: 30, windowMs: 60000 });
    if (!limit.allowed) return reply(429, 'Too many requests');
    const { id, fresh } = parsed.data;
    if (!await agreementColumnsReady()) return reply(200, {
      agreementNo: null, agreementStatus: null, agreementSource: null, agreementCheckedAt: null,
      agreementStatusLabel: null, maximo: { kind: 'unavailable', reason: 'unconfigured' },
    });
    // Anyone who can see the job may bring its status up to date. Only someone allowed to edit
    // the agreement may have a blank one filled in.
    const fill = await canEditField(rolesOf(user), 'detailing', 'agreementNo');
    const { jobs } = await refreshJobAgreements({ jobIds: [id], fresh, fill, actor: user });
    const job = jobs?.[0];
    if (!job) return reply(404, 'Job not found');
    const { agreementNo, agreementStatus, agreementSource, agreementCheckedAt, maximo } = job;
    return reply(200, {
      agreementNo, agreementStatus, agreementSource, agreementCheckedAt,
      agreementStatusLabel: agreementStatusLabel(agreementStatus), maximo: publicMatch(maximo),
    });
  } catch (error) { return failure(error); }
}
