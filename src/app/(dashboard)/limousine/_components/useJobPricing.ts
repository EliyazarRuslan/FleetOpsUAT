'use client';

import type { AdditionalItems } from '@/lib/limousineTrip';
import { buildNewJob, type NewJobAccount, type NewJobExtras, type NewJobRoute } from '../_lib/newJob';
import { useLinkedSubcon } from './useLinkedSubcon';
import { useMasterCreditAvailability, useNewJobCosts } from './useNewJobCosts';

/**
 * The booking the panels' drafts build, and its live price + subcon cost. A saved
 * Farm-Out source (by name) links to its Subcon Rates entry here.
 */
export function useJobPricing({ accountDraft, route, items, extras, editing, claimCredit }: {
  accountDraft: NewJobAccount;
  route: NewJobRoute;
  items: AdditionalItems;
  extras: NewJobExtras | undefined;
  editing: boolean;
  claimCredit: boolean;
}) {
  const linkedSubcon = useLinkedSubcon(accountDraft.subcon);
  const account: NewJobAccount = { ...accountDraft, subcon: linkedSubcon ? { id: linkedSubcon.id, name: linkedSubcon.name } : null };
  const draftJob = buildNewJob(account, route, items, extras);
  const farmOut = account.assignmentType === 'FARM_OUT';
  // New Transfer job only: its base fare can be paid with a Master contract's Limousine credit.
  const creditClaimable = !editing && route.serviceType === 'Transfer';
  const claiming = claimCredit && creditClaimable;
  const subconId = farmOut ? account.subcon?.id || null : null;
  const costs = useNewJobCosts(draftJob.ok ? draftJob.fare : null, subconId, { compareSubcons: farmOut, claimCredit: claiming });
  // The claim switch shows once Transfer + an account are picked: credits are checked from the account and the first PU Date alone.
  const creditPickupDate = route.steps.find((step) => step.type !== 'Wait')?.pickupDate ?? '';
  const creditAvailability = useMasterCreditAvailability(account.account?.id, creditPickupDate, creditClaimable);
  // A Master contract's rates are final: a discount typed earlier is not saved with the job.
  const dropDiscount = costs.masterContractApplies && Boolean(items.discountPercent);
  return {
    account,
    farmOut,
    costs,
    creditClaimable,
    claimingCredit: claiming && costs.masterContractApplies && costs.creditsLeft > 0,
    creditPickupDate,
    creditAvailability,
    newJob: dropDiscount ? buildNewJob(account, route, { ...items, discountPercent: 0 }, extras) : draftJob,
  };
}
