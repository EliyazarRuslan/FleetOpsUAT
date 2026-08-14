import { z } from 'zod';
import { CLOCK_PATTERN, OVERTIME_REASON_MAX } from './overtime';

/**
 * Overtime fields as they arrive on the wire. Spread into a route's payload
 * schema, then pair-check the object with `hasCompleteOvertimePair`:
 *
 *   z.object({ ...fields, ...overtimeShape })
 *     .refine(hasCompleteOvertimePair, {
 *       message: OVERTIME_PAIR_MESSAGE,
 *       path: ['overtimeEnd'],
 *     })
 *
 * No `overtimeHours` here on purpose — the server derives it from the pair
 * (`toOvertimeColumns`) so a tampered or stale device value can't land.
 */
const clock = z
  .string()
  .regex(new RegExp(CLOCK_PATTERN), 'Overtime time must be a 24-hour HH:mm value');

export const overtimeShape = {
  overtimeStart: clock.optional(),
  overtimeEnd: clock.optional(),
  overtimeReason: z.string().max(OVERTIME_REASON_MAX).optional(),
};
