import type { Scene } from '../scene';
import { FAKE, fakeDate } from './fake';
import { getVoucherTemplate } from '@/lib/vehicleVouchers/registry';
import { voucherFieldValueKey } from '@/lib/vehicleVouchers/registry';

type Card = Record<string, unknown>;

const SCOPES = ['Servicing', 'Detailing', 'Tyre change', 'Servicing', 'Body repair', 'Detailing', 'Servicing'];
const PURPOSES = ['Workshop visit', 'Wash and detail', 'Tyre job', 'Service run', 'Body shop visit', 'Wash and detail', 'Workshop visit'];
const TIMES = ['09:30', '11:30', '13:30', '14:30', '15:30', '16:30', '17:00'];
const ADDRESSES = [
  '12 Harbour View Road', '88 Tampines Industrial Avenue', '5 Kallang Way', '31 Jurong Gateway Road',
  '20 Woodlands Link', '9 Ubi Crescent', '47 Pasir Panjang Road',
];

/** One fake detailing card; `visitStarted` makes it the "Continue your visit" job. */
function detailingCard(i: number, started: boolean): Card {
  const plate = FAKE.plates[i * 3];
  return {
    type: 'DETAILING',
    category: 'DETAILING',
    id: `guide-job-${i}`,
    dispatchId: `guide-dispatch-${i}`,
    detailNo: `CRSVC${String(40 + i).padStart(5, '0')}`,
    vehicleNumber: plate,
    vehicleModel: FAKE.models[(i * 2) % FAKE.models.length],
    addressOfDetail: ADDRESSES[i],
    purposeOfDetail: PURPOSES[i],
    pickUpBy: 'Guide Demo',
    jobPic: FAKE.ccrs[0],
    replacementVehicle: i === 1 ? FAKE.plates[i * 3 + 1] : null,
    replacementVehicleModel: i === 1 ? FAKE.models[5] : null,
    startTime: TIMES[i],
    timeSlot: i < 2 ? '0930' : i < 4 ? '1130' : '1330',
    userName: FAKE.people[i + 4],
    contactNumber: '+65 8000 0000',
    obuNumber: null,
    fuelType: 'Petrol',
    company: FAKE.companies[i],
    jobScope: SCOPES[i],
    remarks: null,
    detailDate: fakeDate(0).slice(0, 10),
    dispatchedAt: fakeDate(-1, '16:00'),
    jobRef: `CRSVC${String(40 + i).padStart(5, '0')}`,
    status: 'PENDING',
    assignedScope: SCOPES[i],
    assignedPairSeq: 1,
    assignedDetailNo: `CRSVC${String(40 + i).padStart(5, '0')}-01`,
    anyPairOutstanding: true,
    workshopPairs: [{
      workshop: FAKE.workshops[i % FAKE.workshops.length], scope: SCOPES[i], seq: 1, ccr: FAKE.ccrs[0],
      completed: false, unsuccessful: false, mine: true, started, collected: false, returned: false,
      delivered: false, replacementKept: false, photos: [],
    }],
    replacementDecision: i === 1 ? 'NEEDED' : 'NONE',
    visitStarted: started,
    visitCollected: false,
    visitReturned: false,
    visitDelivered: false,
    earlyJob: null,
    currentMileage: started ? 48210 : null,
    customerReadVisitSeqs: started ? [1] : [],
  };
}

const CARDS: Card[] = Array.from({ length: 7 }, (_, i) => detailingCard(i, i === 0));

/** An open-rental voucher with every answer of its first stage filled in, so only the signature is left. */
function voucherForm() {
  const template = getVoucherTemplate('rental-st-passenger');
  const formData: Record<string, string | number | boolean | null> = {};
  for (const section of template?.sections.slice(0, 2) ?? []) {
    for (const f of section.fields) {
      const key = voucherFieldValueKey(section.key, f.key);
      if (f.prefill === 'vehicleNumber') formData[key] = FAKE.plates[3];
      else if (f.prefill === 'company') formData[key] = FAKE.companies[0];
      else if (f.prefill === 'vehicleModel') formData[key] = FAKE.models[0];
      else if (f.prefill === 'hirerName' || f.prefill === 'userName') formData[key] = FAKE.people[4];
      else if (f.options?.length) formData[key] = f.ok ?? f.options[0];
      else if (f.kind === 'fuel') formData[key] = '3/4';
      else if (f.kind === 'number' || f.kind === 'qty') formData[key] = 2;
      else if (f.kind === 'date') formData[key] = fakeDate(0).slice(0, 10);
      else if (f.kind === 'time') formData[key] = '09:30';
      else if (f.kind === 'checkbox') formData[key] = true;
      else formData[key] = 'Sample';
    }
  }
  return {
    id: 35, voucherNo: 'VF-000035', voucherType: 'rental-st-passenger', status: 'DRAFT', jobId: 'guide-job-0',
    vehicleNumber: FAKE.plates[3], company: FAKE.companies[0], formData, signatures: [], pdfUrl: null, pdfCurrent: false,
    createdByName: 'Guide Demo', createdAt: fakeDate(0, '09:40'), updatedAt: fakeDate(0, '09:45'), signedAt: null,
  };
}

const NOTIFICATIONS = {
  success: true,
  data: {
    items: [
      { id: 3, kind: 'JOB_ASSIGNED', title: `New job: ${FAKE.plates[12]}`, body: 'Servicing at 14:30 today', url: '/m/assignments', createdAt: fakeDate(0, '09:50'), readAt: null },
      { id: 2, kind: 'JOB_ASSIGNED', title: `New job: ${FAKE.plates[9]}`, body: 'Tyre change at 11:30 today', url: '/m/assignments', createdAt: fakeDate(0, '08:20'), readAt: null },
      { id: 1, kind: 'JOB_ASSIGNED', title: `New job: ${FAKE.plates[3]}`, body: 'Detailing at 09:30 today', url: '/m/assignments', createdAt: fakeDate(-1, '17:10'), readAt: fakeDate(-1, '17:30') },
    ],
    unread: 2,
    push: { configured: true, publicKey: 'guide-demo-key' },
    ready: true,
  },
};

const API = [
  { match: /^\/api\/mobile\/voucher-forms\/35/, body: () => ({ success: true, data: voucherForm() }) },
  { match: '/api/mobile/assignments', body: { success: true, data: CARDS } },
  { match: '/api/mobile/notifications', method: 'GET', body: NOTIFICATIONS },
];

export const scenes: Scene[] = [
  {
    id: 'phone-voucher',
    kind: 'phone',
    path: '/m/voucher-forms/detail?id=35&from=job',
    api: API,
    // Scroll to the first signature card, type the customer's name and draw a signature.
    prepare: async (page) => {
      const card = page.locator('[data-slot]').first();
      await card.scrollIntoViewIfNeeded();
      await card.getByLabel('Name in full').fill(FAKE.people[4]);
      const pad = card.locator('canvas').first();
      await pad.scrollIntoViewIfNeeded();
      const box = await pad.boundingBox();
      if (!box) throw new Error('signature pad not found');
      const x = box.x;
      const y = box.y + box.height / 2;
      await page.mouse.move(x + box.width * 0.15, y);
      await page.mouse.down();
      for (let i = 1; i <= 24; i += 1) {
        await page.mouse.move(x + box.width * (0.15 + 0.03 * i), y + Math.sin(i / 2) * box.height * 0.25);
      }
      await page.mouse.up();
      await card.getByRole('button', { name: 'Confirm signature' }).scrollIntoViewIfNeeded();
    },
    marks: [
      { n: 1, selector: 'input[id^="sig-name"]' },
      { n: 2, selector: 'canvas' },
      { n: 3, selector: 'button:has-text("Confirm signature")' },
      { n: 4, selector: 'button:has-text("Preview PDF")' },
    ],
  },
  {
    id: 'phone-job',
    kind: 'phone',
    path: '/m/assignments/detailing?id=guide-job-0',
    api: API,
    marks: [
      { n: 1, selector: 'text=Job details' },
      { n: 2, selector: 'text=Mark visit done' },
      { n: 3, selector: 'button:has-text("Collected")' },
      { n: 4, selector: 'button:has-text("Save")' },
      { n: 5, selector: 'button:has-text("Completed Job")' },
    ],
  },
  {
    id: 'phone-jobs',
    kind: 'phone',
    path: '/m/assignments',
    api: API,
    marks: [
      { n: 1, selector: 'button[aria-label^="Notifications"]' },
      { n: 2, selector: 'button[aria-label="Refresh assignments"]' },
      { n: 3, selector: 'h2:has-text("Continue your visit")' },
      { n: 4, selector: 'button:text-is("Continue visit")' },
      { n: 5, selector: 'h2:has-text("Other jobs")' },
    ],
  },
  {
    id: 'phone-bell',
    kind: 'phone',
    path: '/m/assignments',
    api: API,
    prepare: async (page) => {
      // Headless Chromium has notifications denied; show the phone as one that can still turn them on.
      await page.evaluate("Object.defineProperty(Notification, 'permission', { get: () => 'default' })");
      await page.getByRole('button', { name: /^Notifications/ }).click();
      await page.getByRole('dialog', { name: 'Notifications' }).waitFor();
    },
    marks: [
      { n: 1, selector: 'section[aria-label="Job alerts"]' },
      { n: 2, selector: 'ul[aria-label="Latest alerts"]' },
      { n: 3, selector: 'a:has-text("Help & guides")' },
    ],
  },
];
