import type { Scene } from '../scene';
import { NAV_ITEMS } from '@/components/layout/nav-config';
import { FAKE, fakeDate } from './fake';

const ROLE_SETS: string[][] = [
  ['super_admin'], ['manager'], ['cce'], ['cce'], ['ccr'], ['srt'], ['customer_service'],
  ['rental_officer'], ['finance'], ['traffic_controller'], ['admin_team', 'cce'], ['asset'],
];

const users = ROLE_SETS.map((roles, i) => {
  const full = FAKE.people[i];
  const [first, last] = full.split(' ');
  return {
    id: 100 + i,
    email: `${first.toLowerCase()}.${last.toLowerCase()}@example.test`,
    full_name: full,
    first_name: first,
    last_name: last,
    phone: null,
    role: roles[0],
    roles,
    branch_id: 1,
    status: i === 11 ? 'inactive' : 'active',
    must_change_password: false,
    last_login_at: i === 11 ? null : fakeDate(-(i % 5), `0${8 + (i % 2)}:${10 + i}`),
    created_at: fakeDate(-200),
    failed_login_count: 0,
    locked_until: null,
  };
});

const BUILT_IN = [
  'super_admin', 'manager', 'branch_manager', 'cce', 'ccr', 'srt', 'customer_service', 'rental_officer',
  'finance', 'traffic_controller', 'admin_team', 'asset', 'qc_lead',
];
const roles = {
  success: true,
  data: [
    ...BUILT_IN.map((key) => ({ key, builtIn: true, hidden: false })),
    { key: 'claims_officer', label: 'Claims Officer', builtIn: false, hidden: false },
  ],
};

const V2_NAV = { success: true, data: NAV_ITEMS.map((i) => i.href), mode: 'v2' };

/** CCE role: sees the daily modules, edits a few fields. */
const matrix = {
  success: true,
  data: {
    cce: {
      detailing: { __module__: true, __create__: true, vehicleNumber: true, jobScope: true, remarks: true },
      recoveries: { __module__: true, __create__: true },
      fleet: { __module__: true },
      'job-completed': { __module__: true },
      'mgmt-dash-jobs': { __module__: false },
    },
  },
};

const API = [
  { match: '/api/settings/users', body: { success: true, data: users } },
  { match: '/api/settings/roles', body: roles },
  { match: '/api/settings/field-permissions', method: 'GET', body: matrix },
  { match: '/api/me/nav', body: V2_NAV },
];

export const scenes: Scene[] = [
  {
    id: 'settings-users',
    kind: 'desktop',
    path: '/settings?section=users',
    api: API,
    marks: [
      { n: 1, selector: 'button:has-text("+ Add User")' },
      { n: 2, selector: 'input[aria-label="Search users"]' },
      { n: 3, selector: 'th:has-text("Roles")' },
      { n: 4, selector: 'button[aria-label^="More actions for"] >> nth=0' },
      { n: 6, selector: 'button:has-text("Edit") >> nth=0' },
      { n: 5, selector: 'input[placeholder="Find a setting…"], input[aria-label*="setting" i]' },
    ],
  },
  {
    id: 'settings-access-control',
    kind: 'desktop',
    path: '/settings?section=access-control',
    api: API,
    prepare: async (page) => {
      await page.getByRole('button', { name: 'Command Center' }).first().click();
    },
    marks: [
      { n: 1, selector: 'p:has-text("Roles")' },
      { n: 2, selector: 'input[aria-label="Search modules, fields and actions"]' },
      { n: 3, selector: 'button:has-text("Copy from role")' },
      { n: 4, selector: 'text=Enforced (deny-by-default)' },
      { n: 5, selector: 'button:has-text("Visible") >> nth=0' },
    ],
  },
];
