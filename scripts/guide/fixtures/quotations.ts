import type { Scene } from '../scene';
import { FAKE, fakeDate } from './fake';

const STATUSES = ['draft', 'sent', 'approved', 'approved', 'rejected', 'sent', 'approved', 'draft', 'expired'];
const TOTALS = [1280, 640.5, 2150, 389.9, 905, 1740, 520, 3320.75, 460];

const quotations = STATUSES.map((status, i) => {
  const subtotal = Math.round((TOTALS[i] / 1.09) * 100) / 100;
  return {
    id: 100 + i,
    quotation_ref: `QT-202612${String(3 - (i % 3)).padStart(2, '0')}-00${i + 1}`,
    wo_num: i % 3 === 2 ? null : `WO${51200 + i}`,
    customer_code: `C${30010 + i}`,
    customer_name: FAKE.companies[i % FAKE.companies.length],
    vehicle_regno: FAKE.plates[i * 2],
    subtotal,
    tax_amount: Math.round((TOTALS[i] - subtotal) * 100) / 100,
    total_amount: TOTALS[i],
    status,
    valid_until: fakeDate(14).slice(0, 10),
    notes: null,
    item_count: (i % 4) + 1,
    created_at: fakeDate(-(i % 6), '11:20'),
    created_by: FAKE.people[1],
  };
});

const LIST = { quotations, pagination: { page: 1, limit: 50, total: 9, pages: 1 } };

export const scenes: Scene[] = [
  {
    id: 'quotations-list',
    kind: 'desktop',
    path: '/quotations',
    api: [{ match: '/api/quotations', body: LIST }],
    marks: [
      { n: 1, selector: 'button:has-text("Request from workshop")' },
      { n: 2, selector: 'button:has-text("New quotation"):visible' },
      { n: 3, selector: '[aria-label="Filter quotation status"]' },
      { n: 4, selector: 'th:has-text("Status")' },
      { n: 5, selector: 'tbody tr:first-child button:has-text("Approve")' },
      { n: 6, selector: 'tbody tr:first-child button[aria-label^="Actions for"]' },
    ],
  },
  {
    id: 'quotations-new',
    kind: 'desktop',
    path: '/quotations',
    api: [
      { match: '/api/quotations', body: LIST },
      { match: '/api/customers', body: { success: true, data: FAKE.companies.slice(0, 4).map((name, i) => ({ code: `C${30010 + i}`, name })) } },
      { match: '/api/detailing/vehicle-suggest', body: { success: true, data: [{ plate: FAKE.plates[0], model: FAKE.models[0], customer: FAKE.companies[0] }] } },
    ],
    prepare: async (page) => {
      await page.getByRole('button', { name: 'New quotation' }).first().click();
      await page.getByText('Saved as a draft; it then waits for approval.').waitFor();
      await page.getByLabel('Customer').first().fill(FAKE.companies[0]);
      await page.getByRole('option', { name: new RegExp(FAKE.companies[0]) }).first().click();
      await page.getByLabel('Vehicle plate').first().fill(FAKE.plates[0]);
      await page.getByRole('option', { name: new RegExp(FAKE.plates[0]) }).first().click();
      await page.getByLabel('Work order no.').fill('WO51300');
      await page.getByLabel('Line 1 description').fill('Replace front brake pads');
      await page.getByLabel('Line 1 unit price (SGD)').fill('180');
      await page.getByRole('button', { name: '+ Add line' }).click();
      await page.getByLabel('Line 2 description').fill('Brake fluid top-up');
      await page.getByLabel('Line 2 type').click();
      await page.getByRole('option', { name: 'Material' }).click();
      await page.getByLabel('Line 2 quantity').fill('2');
      await page.getByLabel('Line 2 unit price (SGD)').fill('24.50');
      await page.waitForTimeout(500);
    },
    marks: [
      { n: 1, selector: 'label:has-text("Customer")' },
      { n: 2, selector: 'label:has-text("Valid until")' },
      { n: 3, selector: 'button:has-text("+ Add line")' },
      { n: 4, selector: 'dt:has-text("GST (9%)")' },
      { n: 5, selector: 'button:has-text("Save draft")' },
    ],
  },
];
