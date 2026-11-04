// Every id the pre-open bodywork condition can carry on this phone: the
// server's, the unsynced draft's, and the one SectionCondition minted before
// either existed. Photos queued for this voucher name one of them in
// `fields.conditionId`, so a pre-open sign waits only for those (plan Task 2.2:
// "for that voucher's conditions"), never for another voucher's photo.
import { getStableClientId } from '@/lib/offline/clientId';
import { PREOPEN_BODYWORK_SECTION } from '@/lib/preopen/types';
import { conditionClientIdScope } from '../condition/conditionScope';
import type { VoucherConditions } from '../condition/useVoucherConditions';

/** Called at sign time only (reads the minted id from storage). */
export function bodyworkConditionIds(conditions: VoucherConditions, voucherId: string): string[] {
  const ids = [
    conditions.conditions.get(PREOPEN_BODYWORK_SECTION)?.condition?.id,
    conditions.drafts.get(PREOPEN_BODYWORK_SECTION)?.payload.id,
    getStableClientId(conditionClientIdScope(voucherId, PREOPEN_BODYWORK_SECTION)),
  ];
  return [...new Set(ids.filter((id): id is string => Boolean(id)))];
}
