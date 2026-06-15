/**
 * USER_REGISTRATION projector (FUTURE — implemented but not yet wired).
 *
 * Approving a registration activates the user; rejecting disables them. The
 * `users` table is shared/external, so this only updates `status` and never
 * inserts/alters schema.
 *
 * objectId is the users.id of the account under review. All mutations run
 * inside the engine transaction via `ctx.request`.
 */
import { sql } from '@/lib/db';
import type { ProjectionContext, Projector } from './index';

export const userRegistrationProjector: Projector = {
  async onApprove(objectId: string, ctx: ProjectionContext): Promise<void> {
    const userId = Number(objectId);
    if (!Number.isFinite(userId)) return;
    await ctx.request
      .input('uid', sql.Int, userId)
      .query(`UPDATE users SET status = 'active', updated_at = SYSDATETIME() WHERE id = @uid`);
  },

  async onReject(objectId: string, ctx: ProjectionContext): Promise<void> {
    const userId = Number(objectId);
    if (!Number.isFinite(userId)) return;
    await ctx.request
      .input('uid', sql.Int, userId)
      .query(`UPDATE users SET status = 'disabled', updated_at = SYSDATETIME() WHERE id = @uid`);
  },
};
