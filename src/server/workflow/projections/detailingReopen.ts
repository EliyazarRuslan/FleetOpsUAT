/**
 * DETAILING_REOPEN projector.
 *
 * Drives the reopen-request columns added in scripts/migrate-detailing-reopen.ts
 * (reopen_status, reopen_requested_by, reopen_requested_at) plus the job's own
 * status:
 *   - onStart:   mark the completed job as having a pending reopen request.
 *   - onApprove: flip the job back to IN_PROGRESS and clear the reopen flag.
 *   - onReject:  leave the job completed; clear the pending reopen flag.
 *
 * All mutations run inside the engine transaction via `ctx.request`.
 */
import { sql } from '@/lib/db';
import type { ProjectionContext, Projector } from './index';

export const detailingReopenProjector: Projector = {
  async onStart(objectId: string, ctx: ProjectionContext): Promise<void> {
    await ctx.request
      .input('jobId', sql.NVarChar(100), objectId)
      .input('requestedBy', sql.NVarChar(255), String(ctx.actorUserId))
      .query(`
        UPDATE fc_detailing_jobs
        SET reopen_status = 'PENDING',
            reopen_requested_by = @requestedBy,
            reopen_requested_at = SYSDATETIME()
        WHERE id = @jobId
      `);
  },

  async onApprove(objectId: string, ctx: ProjectionContext): Promise<void> {
    await ctx.request
      .input('jobId', sql.NVarChar(100), objectId)
      .query(`
        UPDATE fc_detailing_jobs
        SET status = 'IN_PROGRESS', reopen_status = NULL
        WHERE id = @jobId
      `);
  },

  async onReject(objectId: string, ctx: ProjectionContext): Promise<void> {
    await ctx.request
      .input('jobId', sql.NVarChar(100), objectId)
      .query(`
        UPDATE fc_detailing_jobs
        SET reopen_status = NULL
        WHERE id = @jobId
      `);
  },
};
