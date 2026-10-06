import { z } from 'zod';

/** Body accepted by both the mobile and the web amend endpoints. */
export const amendSchema = z.object({
  numberOfDetail: z.number().int().min(1).max(20),
  majorJobClaim: z.string().max(20).nullable().optional(),
  remarks: z.string().max(2000).nullable().optional(),
  changeReason: z.string().trim().min(10, 'Reason must be at least 10 characters').max(500),
  clientReportId: z.string().uuid().optional(),
});
export type AmendBody = z.infer<typeof amendSchema>;
