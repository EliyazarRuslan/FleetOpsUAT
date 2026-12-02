import type { Scene } from '../scene';
import { FAKE, fakeDate } from './fake';

/** One pending workflow item in the shape GET /api/workflow/my-approvals returns. */
function pending(n: number, over: Record<string, unknown>) {
  return {
    instanceId: 900 + n,
    processId: 1,
    objectType: 'QUOTATION',
    objectId: String(500 + n),
    currentStepKey: 'MANAGER_REVIEW',
    status: 'IN_PROGRESS',
    assignedUserId: 1,
    initiatedBy: 2,
    initiatorName: FAKE.people[n % FAKE.people.length],
    createdAt: fakeDate(0, '07:30'),
    dueAt: fakeDate(1, '12:00'),
    slaMinutes: 1440,
    ...over,
  };
}

const items = [
  pending(1, { title: `${FAKE.plates[3]} · DJ-004211`, subtitle: `${FAKE.workshops[0]} · Brake pad change · SGD 486.00`, createdAt: fakeDate(-2, '15:00'), dueAt: fakeDate(-1, '15:00') }),
  pending(2, { title: `${FAKE.plates[8]} · DJ-004198`, subtitle: `${FAKE.workshops[3]} · Body repair · SGD 1,240.00`, createdAt: fakeDate(0, '06:40'), dueAt: fakeDate(0, '12:00') }),
  pending(3, { title: `${FAKE.plates[12]} · DJ-004230`, subtitle: `${FAKE.workshops[5]} · Servicing · SGD 320.00`, createdAt: fakeDate(0, '09:10') }),
  pending(4, { objectType: 'DETAILING_REOPEN', currentStepKey: 'CCE_APPROVAL', title: `${FAKE.plates[15]} · DJ-004150`, subtitle: 'Reopen a completed job', requestedBy: 'Gareth', createdAt: fakeDate(0, '08:55'), dueAt: fakeDate(0, '16:00') }),
  pending(5, { objectType: 'USER_REGISTRATION', currentStepKey: 'ADMIN_APPROVAL', title: 'Priya Nair', subtitle: 'New CCR account', createdAt: fakeDate(-1, '17:20'), dueAt: fakeDate(2, '17:20') }),
];

export const scenes: Scene[] = [
  {
    id: 'my-approvals-pending',
    kind: 'desktop',
    path: '/my-approvals',
    api: [{ match: '/api/workflow/my-approvals', body: { success: true, data: items } }],
    prepare: async (page) => {
      await page.getByRole('heading', { name: 'Quotations' }).waitFor();
    },
    marks: [
      { n: 1, selector: '[role="tablist"][aria-label="Approvals"]' },
      { n: 2, selector: 'article:first-of-type [class*="badge"], article:first-of-type span:has-text("Overdue")' },
      { n: 3, selector: 'article:first-of-type button:has-text("Review quote")' },
      { n: 4, selector: 'article:first-of-type textarea' },
      { n: 5, selector: 'article:first-of-type button:has-text("Approve")' },
      { n: 6, selector: 'article:first-of-type button:has-text("Reject")' },
    ],
  },
];
