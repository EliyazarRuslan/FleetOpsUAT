import { todaySg } from '@/lib/sgTime';
import { PER_DETAIL_ALLOWANCE } from '../_components/tripAllowance';
import type { FormState } from '../_components/types';

export const EMPTY_FORM: FormState = {
  detailingJobId: '',
  dispatchId: '',
  detailNo: '',
  purposeOfDetail: [''],
  jobPic: '',
  reference: '',
  vehicleNumber: '',
  vehicleModel: '',
  replacementVehicle: '',
  replacementVehicleModel: '',
  agreementNo: null,
  agreementStatus: null,
  obuNumber: '',
  fuelType: '',
  vepNumber: '',
  replacementVepNumber: '',
  replacementFuelType: '',
  company: '',
  userName: '',
  contactNumber: '',
  detailDate: todaySg(),
  startTime: '',
  timeSlot: '',
  addressOfDetail: '',
  numberOfDetail: '1',
  detailReason: '',
  claim12: false,
  claim25: false,
  claim32: false,
  claim40: false,
  totalTripAllowance: String(PER_DETAIL_ALLOWANCE),
  overtimeStart: '',
  overtimeEnd: '',
  overtimeReason: '',
  expenses: [],
  remarks: '',
  actionTaken: '',
  vehicleOutcome: '',
  workshopName: '',
  towVendor: '',
  outsourceType: '',
};

/** SGT wall clock as "HH:mm" — formatter built once at module scope. */
const SG_CLOCK_FMT = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Asia/Singapore', hour: '2-digit', minute: '2-digit', hour12: false,
});
export function nowSgClock(): string {
  return SG_CLOCK_FMT.format(new Date());
}
