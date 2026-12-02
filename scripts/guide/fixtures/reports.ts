import type { Scene } from '../scene';
import { FAKE } from './fake';

type Meta = { key: string; group: 'management' | 'manager'; label: string; description: string; hasDashboard?: boolean };

const REPORTS: Meta[] = [
  { key: 'total-jobs-created', group: 'management', label: 'Total Jobs Scheduled', description: 'Every planner job scheduled in the range, with a month-by-month split.', hasDashboard: true },
  { key: 'total-jobs-completed', group: 'management', label: 'Total Jobs Completed', description: 'Jobs that reached COMPLETED, counted against their planner date.', hasDashboard: true },
  { key: 'total-jobs-failed', group: 'management', label: 'Total Jobs Failed', description: 'Month-by-month count of jobs with at least one unsuccessful workshop visit or a MARKED_FAILED action.', hasDashboard: true },
  { key: 'completion-percentage', group: 'management', label: 'Completion Percentage', description: 'Completed jobs as a share of all jobs in the range.', hasDashboard: true },
  { key: 'jobs-by-scope', group: 'management', label: 'Jobs by Scope', description: 'Volume per workshop scope, with completion and failure counts alongside.', hasDashboard: true },
  { key: 'replacement-percentage', group: 'management', label: 'Replacement Percentage', description: 'Share of jobs that needed a replacement vehicle, month by month.', hasDashboard: true },
  { key: 'jobs-by-driver', group: 'manager', label: 'Jobs by Driver', description: 'Jobs handled per driver in the range.', hasDashboard: true },
  { key: 'failure-reasons', group: 'manager', label: 'Failure Reasons', description: 'Why jobs failed, ranked by how often.', hasDashboard: true },
  { key: 'unassigned-jobs', group: 'manager', label: 'Unassigned Jobs', description: 'Jobs on the board with no driver yet.', hasDashboard: true },
  { key: 'time-slot-utilisation', group: 'manager', label: 'Time Slot Utilisation', description: 'How full each time slot ran against its capacity.', hasDashboard: true },
];

const registry = { success: true, data: { reports: REPORTS, defaultRange: { from: '2026-12-01', to: '2026-12-31' } } };

const SCOPES = ['Servicing', 'Detailing', 'Tyre change', 'Body repair'];
const SLOTS = ['0930', '1130', '1330'];
const MONTHS = ['Jul 2026', 'Aug 2026', 'Sep 2026', 'Oct 2026', 'Nov 2026', 'Dec 2026'];
const BY_MONTH = [312, 338, 351, 329, 374, 96];

const completedPayload = {
  success: true,
  key: 'total-jobs-completed',
  label: 'Total Jobs Completed',
  description: 'Jobs that reached COMPLETED, counted against their planner date.',
  group: 'management',
  from: '2026-07-01',
  to: '2026-12-03',
  viz: {
    kpis: [{ label: 'Jobs Completed', sheet: 'Summary', agg: 'first', column: 'value', format: 'int' }],
    charts: [{ type: 'bar', title: 'Jobs Completed by Month', sheet: 'By Month', x: 'month', y: 'value', format: 'int' }],
    tableSheet: 'Completed Jobs',
  },
  sheets: [
    {
      name: 'Summary',
      columns: [{ key: 'metric', label: 'Metric' }, { key: 'value', label: 'Value' }, { key: 'from', label: 'From' }, { key: 'to', label: 'To' }],
      rows: [{ metric: 'Total jobs completed', value: BY_MONTH.reduce((a, b) => a + b, 0), from: '1 Jul 2026', to: '3 Dec 2026' }],
    },
    {
      name: 'By Month',
      columns: [{ key: 'month', label: 'Month' }, { key: 'value', label: 'Jobs Completed' }],
      rows: MONTHS.map((month, i) => ({ month, value: BY_MONTH[i] })),
    },
    {
      name: 'Completed Jobs',
      columns: [
        { key: 'jobDate', label: 'Job Date' }, { key: 'timeSlot', label: 'Slot' }, { key: 'vehicleNumber', label: 'Vehicle' },
        { key: 'company', label: 'Company' }, { key: 'scope', label: 'Job Scope' }, { key: 'status', label: 'Status' },
        { key: 'assignedTo', label: 'Assigned To' }, { key: 'createdAt', label: 'Created At' },
      ],
      rows: Array.from({ length: 10 }, (_, i) => ({
        jobDate: `${2 + i} Nov 2026`,
        timeSlot: SLOTS[i % 3],
        vehicleNumber: FAKE.plates[i],
        company: FAKE.companies[i],
        scope: SCOPES[i % 4],
        status: 'COMPLETED',
        assignedTo: FAKE.ccrs[i],
        createdAt: `${1 + i} Nov 2026 16:20`,
      })),
    },
  ],
};

export const scenes: Scene[] = [
  {
    id: 'reports-list',
    kind: 'desktop',
    path: '/reports',
    api: [{ match: '/api/reports', body: registry }],
    marks: [
      { n: 1, selector: 'input[type="date"] >> nth=0' },
      { n: 2, selector: 'button:has-text("This month")' },
      { n: 3, selector: 'input[aria-label="Search reports by name"]' },
      { n: 4, selector: 'a:has-text("Total Jobs Completed")' },
      { n: 5, selector: 'button[aria-label="Download Total Jobs Completed as Excel"]' },
    ],
  },
  {
    id: 'reports-dashboard',
    kind: 'desktop',
    path: '/reports/total-jobs-completed?from=2026-07-01&to=2026-12-03',
    api: [{ match: '/api/reports/total-jobs-completed/data', body: completedPayload }],
    // The harness freezes animations, which leaves `.stagger-in` children at opacity 0.
    prepare: async (page) => {
      await page.addStyleTag({ content: '.stagger-in > * { opacity: 1 !important; }' });
    },
    marks: [
      { n: 1, selector: 'a:has-text("All reports")' },
      { n: 2, selector: 'input[type="date"] >> nth=0' },
      { n: 3, selector: 'button:has-text("Download Excel")' },
      { n: 4, selector: 'text=Jobs Completed by Month' },
      { n: 5, selector: 'button:has-text("Show rows")' },
    ],
  },
];
