import type { Scene } from '../scene';
import { FAKE, fakeDate } from './fake';

const ymd = (d: number) => fakeDate(d).slice(0, 10);

const customers = Array.from({ length: 10 }, (_, i) => {
  const plates = Array.from({ length: (i % 4) + 1 }, (_, k) => FAKE.plates[i * 4 + k]);
  return {
    id: `fake-cust-${i}`,
    code: `C${30010 + i}`,
    name: FAKE.companies[i % FAKE.companies.length],
    address: `${10 + i} Fakeville Street, Singapore 0000${10 + i}`,
    phone: `+65 6555 02${10 + i}`,
    email: `accounts${i}@example.test`,
    agreementCount: (i % 3) + 1,
    agreementList: null,
    earliestStart: ymd(-700 + i * 20),
    latestEnd: i === 4 ? ymd(-12) : ymd(120 + i * 35),
    salesman: FAKE.people[(i + 6) % FAKE.people.length],
    assetRegistrationNos: plates.join(','),
  };
});

const agreement = (n: string, plate: string, model: string, endOffset: number, rental: number, withVehicle: boolean) => ({
  agreement: n,
  startDate: ymd(-540),
  endDate: ymd(endOffset),
  salesman: FAKE.people[6],
  assetNum: withVehicle ? plate : null,
  billCycle: 'Monthly',
  periodOfHire: 36,
  unitRate: rental,
  rentalAmount: rental,
  depositAmount: rental * 2,
  advanceBillCount: 1,
  lastBillDate: ymd(-20),
  transportCharges: null,
  liquidatedDamage: null,
  deliveryOrderNo: 'DO-5521',
  customerPoNo: 'PO-8890',
  creditNote: null,
  thirdPartyDamage: 500000,
  thirdPartyExcess: 1000,
  ownDamageExcess: 1500,
  malaysiaExcess: null,
  windscreenExcess: 300,
  airsideInsurance: null,
  collisionDamage: null,
  personalAccidentInsurance: null,
  gstRate: 9,
  vehicleModel: withVehicle ? model : null,
  vehicleType: withVehicle ? 'Sedan' : null,
  vehicleClass: withVehicle ? 'Class A' : null,
  vehicleLocation: withVehicle ? 'Customer site' : null,
  assetRegistrationNo: withVehicle ? plate : null,
});

const AGREEMENTS = [
  agreement('AG-2024-0118', FAKE.plates[0], FAKE.models[0], 180, 1450, false),
  agreement('AG-2024-0118', FAKE.plates[0], FAKE.models[0], 180, 1450, true),
  agreement('AG-2024-0118', FAKE.plates[1], FAKE.models[2], 180, 1450, true),
  agreement('AG-2025-0042', FAKE.plates[2], FAKE.models[4], 95, 2890, false),
  agreement('AG-2025-0042', FAKE.plates[2], FAKE.models[4], 95, 2890, true),
];

const base = [
  { match: '/api/customers', body: { success: true, data: customers, meta: { total: 214, page: 1, limit: 50, totalPages: 5 } } },
  { match: /^\/api\/customers\/C\d+\/agreements/, body: { success: true, data: AGREEMENTS } },
];

export const scenes: Scene[] = [
  {
    id: 'customers-list',
    kind: 'desktop',
    path: '/customers',
    api: base,
    marks: [
      { n: 1, selector: 'input[aria-label="Search customers"]' },
      { n: 2, selector: 'th:has-text("Reg no")' },
      { n: 3, selector: 'th:has-text("Agreements")' },
      { n: 4, selector: 'span:has-text("Expired")' },
      { n: 5, selector: 'a:has-text("Export"), button:has-text("Export")' },
    ],
  },
  {
    id: 'customers-expanded',
    kind: 'desktop',
    path: '/customers',
    api: base,
    prepare: async (page) => {
      await page.locator(`tr button:has-text("${FAKE.companies[0]}")`).first().click();
      const row = page.locator('button[aria-label*="AG-2024-0118"]:visible').first();
      await row.waitFor();
      await row.click();
      await page.locator('section[aria-label="Agreement AG-2024-0118 details"]:visible').first().waitFor();
    },
    marks: [
      { n: 1, selector: 'section[aria-label="Customer information"]:visible' },
      { n: 2, selector: 'section[aria-label="Agreements"] th:visible:has-text("Agreement")' },
      { n: 3, selector: 'section[aria-label="Agreement AG-2024-0118 details"]:visible' },
      { n: 4, selector: 'dt:visible:has-text("Own damage excess")' },
    ],
  },
];
