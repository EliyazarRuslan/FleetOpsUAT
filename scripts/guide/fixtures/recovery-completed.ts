import type { Scene } from '../scene';
import { FAKE, fakeDate } from './fake';

const OUTCOMES = [
  { outcome: 'RETURNED', destination: null, inferred: false, outsourceType: null },
  { outcome: 'WORKSHOP', destination: FAKE.workshops[0], inferred: false, outsourceType: null },
  { outcome: 'OUTSOURCED', destination: 'Towing · Eastside Auto Works', inferred: false, outsourceType: 'TOWING' },
  { outcome: 'RETURNED', destination: null, inferred: false, outsourceType: null },
  { outcome: 'WORKSHOP', destination: FAKE.workshops[2], inferred: false, outsourceType: null },
  { outcome: 'OUTSOURCED', destination: 'Tyre · Bayfront Motor Care', inferred: false, outsourceType: 'TYRE' },
  { outcome: 'RETURNED', destination: null, inferred: false, outsourceType: null },
  { outcome: 'WORKSHOP', destination: FAKE.workshops[4], inferred: false, outsourceType: null },
];
const SCOPES = ['Flat battery', 'Puncture', 'Accident recovery', 'Engine warning light', 'Flat tyre', 'Overheating', 'Flat battery', 'Gearbox fault'];

function fakeRows() {
  return OUTCOMES.map((o, i) => ({
    id: `fake-rec-${i}`,
    detail_id: `R-${7700 + i}`,
    vehicle_number: FAKE.plates[10 + i],
    vehicle_model: FAKE.models[(i * 3) % FAKE.models.length],
    company: FAKE.companies[(i + 2) % FAKE.companies.length],
    username: FAKE.people[(i + 5) % FAKE.people.length],
    contact_number: '+65 6555 0140',
    address: '21 Fakeville Avenue, Singapore 000021',
    job_pic: FAKE.ccrs[(i + 4) % FAKE.ccrs.length],
    completed_by: FAKE.people[(i + 8) % FAKE.people.length],
    attended_by: FAKE.people[(i + 8) % FAKE.people.length],
    job_scope: SCOPES[i],
    send_to_workshop: o.outcome === 'WORKSHOP' ? o.destination : null,
    remarks: null,
    action_taken: o.outcome === 'RETURNED' ? 'Jump-started on site and checked the charging system.' : null,
    replacement_vehicle: i === 1 ? FAKE.plates[40] : null,
    replacement_vehicle_model: i === 1 ? FAKE.models[2] : null,
    workshop_scopes: null,
    job_time: `${8 + i}:15`,
    ret_by: null,
    back_to_back: null,
    rpl_veh_location: null,
    user_email: null,
    veh_repl_remarks: null,
    photo_urls: [],
    checklist_photos: { front: [], back: [], obu: [], replacement: [] },
    job_date: fakeDate(-(i % 3) - 1).slice(0, 10),
    completed_at: fakeDate(-(i % 3) - 1, `${10 + i}:40`),
    case_summary: SCOPES[i],
    case_location: null,
    recovery_status: 'COMPLETED',
    vehicle_outcome: o,
    outcome_by: FAKE.people[(i + 8) % FAKE.people.length],
    outcome_at: fakeDate(-(i % 3) - 1, `${10 + i}:35`),
  }));
}

const LIST = { success: true, data: fakeRows(), meta: { total: 41, page: 1, limit: 100, totalPages: 1 } };

export const scenes: Scene[] = [
  {
    id: 'recovery-completed-list',
    kind: 'desktop',
    path: '/recovery-completed',
    api: [{ match: '/api/recoveries/completed', body: LIST }],
    marks: [
      { n: 1, selector: 'input[aria-label="Search completed recoveries"]' },
      { n: 2, selector: '#recovery-completed-from' },
      { n: 3, selector: 'a:has-text("Export"), button:has-text("Export")' },
      { n: 4, selector: 'th:has-text("Job scope")' },
      { n: 5, selector: 'tbody tr:nth-child(2)' },
    ],
  },
  {
    id: 'recovery-completed-detail',
    kind: 'desktop',
    path: '/recovery-completed',
    api: [
      { match: '/api/recoveries/completed', body: LIST },
      { match: '/api/detailing/journey', body: { success: true, data: { events: [] } } },
    ],
    prepare: async (page) => {
      await page.locator(`tr button:has-text("${FAKE.plates[11]}")`).first().click();
      await page.getByText('Attended by (SRT)').waitFor();
      await page.waitForTimeout(600);
      await page.waitForTimeout(800);
    },
    marks: [
      { n: 1, selector: 'button:has-text("Reopen job")' },
      { n: 2, selector: 'text=Sent to workshop >> nth=-1' },
      { n: 3, selector: 'text=Attended by (SRT)' },
    ],
  },
];
