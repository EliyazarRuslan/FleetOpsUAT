export interface Customer {
  id: string;
  code: string;
  name: string;
  address: string | null;
  phone: string | null;
  email: string | null;
  agreementCount: number;
  agreementList: string | null;
  earliestStart: string | null;
  latestEnd: string | null;
  salesman: string | null;
  assetRegistrationNos: string | null;
}

export interface Agreement {
  agreement: string;
  startDate: string | null;
  endDate: string | null;
  salesman: string | null;
  assetNum: string | null;
  billCycle: string | null;
  periodOfHire: number | null;
  unitRate: number | null;
  rentalAmount: number | null;
  depositAmount: number | null;
  advanceBillCount: number | null;
  lastBillDate: string | null;
  transportCharges: string | null;
  liquidatedDamage: number | null;
  deliveryOrderNo: string | null;
  customerPoNo: string | null;
  creditNote: string | null;
  thirdPartyDamage: number | null;
  thirdPartyExcess: number | null;
  ownDamageExcess: number | null;
  malaysiaExcess: number | null;
  windscreenExcess: number | null;
  airsideInsurance: string | null;
  collisionDamage: string | null;
  personalAccidentInsurance: string | null;
  gstRate: number | null;
  vehicleModel: string | null;
  vehicleType: string | null;
  vehicleClass: string | null;
  vehicleLocation: string | null;
  assetRegistrationNo: string | null;
}

export interface CustomersMeta {
  total: number;
  page: number;
  limit: number;
  totalPages: number;
}

/** Row-expansion state shared by the mobile card list and the desktop table. */
export interface CustomerExpansion {
  expandedId: string | null;
  expandedCode: string | null;
  onToggle: (customer: Customer) => void;
}
