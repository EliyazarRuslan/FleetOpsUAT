import type { DetailingCard } from '@/lib/mobile/types';
import { todaySg } from '@/lib/sgTime';
import type { FormState } from '../_components/types';
import { splitJobTypes } from './draftHydration';

/**
 * Form fields from the job card plus a restored draft — moved verbatim out of
 * the page's prefill. Precedence: card values, then the saved draft, then
 * the planner's replacement plate and the job's Detail No. on top.
 */
export function formFromCard(card: DetailingCard, draftPatch: Partial<FormState>): Partial<FormState> {
  const detailNo = card.detailNo ?? card.jobRef ?? '';
  return {
    detailingJobId: card.id,
    dispatchId: card.dispatchId,
    vehicleNumber: card.vehicleNumber ?? '',
    vehicleModel: card.vehicleModel ?? '',
    addressOfDetail: card.addressOfDetail ?? '',
    purposeOfDetail: splitJobTypes(card.purposeOfDetail),
    jobPic: card.jobPic ?? '',
    replacementVehicle: card.replacementVehicle ?? '',
    replacementVehicleModel: card.replacementVehicleModel ?? '',
    startTime: card.startTime ?? '',
    timeSlot: card.timeSlot ?? '',
    userName: card.userName ?? '',
    contactNumber: card.contactNumber ?? '',
    obuNumber: card.obuNumber ?? '',
    fuelType: card.fuelType ?? '',
    replacementFuelType: card.replacementFuelType ?? '',
    company: card.company ?? '',
    remarks: card.remarks ?? '',
    // Each visit writes its own Action Taken (job column = latest). Only a
    // completed job shows the stored text; an open one starts blank so a
    // later visit cannot submit on the previous CCR's words.
    actionTaken: card.status === 'COMPLETED' ? card.actionTaken ?? '' : '',
    detailDate: card.detailDate ? card.detailDate.slice(0, 10) : todaySg(),
    // A saved mid-job draft restores the exact form state — it wins over
    // the job-card values for every field it carries. (OBU + fuel type
    // are fleet-sourced read-only fields — excluded from hydrateDraft so
    // the fleet master always wins.)
    ...draftPatch,
    agreementNo: card.agreementNo ?? null,
    agreementStatus: card.agreementStatus ?? null,
    // The planner's replacement assignment is authoritative: a draft saved
    // BEFORE the CCE assigned the plate carries '' and would blank it out.
    // When the job has a plate, it wins; the draft only fills a blank job.
    ...(card.replacementVehicle
      ? {
          replacementVehicle: card.replacementVehicle,
          replacementVehicleModel: card.replacementVehicleModel ?? '',
        }
      : {}),
    // Detail No. is the CRSVC running number from the dispatch/job ref.
    // Keep it stable even if an older draft had a blank manual value.
    detailNo,
  };
}
