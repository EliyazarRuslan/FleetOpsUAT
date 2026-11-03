import type { RecoveryDetailDto } from '@/lib/mobile/types';

/** Detail-page view of the DTO: the API also returns the source detailing ref. */
export type RecoveryDetail = RecoveryDetailDto & {
  detailId?: string | null;
  /** Source detailing job — opens the Recoveries Form (claims live there). */
  sourceJobId?: string | null;
};
