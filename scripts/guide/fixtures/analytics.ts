import type { Scene } from '../scene';

const analytics = {
  success: true,
  data: {
    totalVehicles: 412,
    fabricVehicles: 0,
    totalCustomers: 138,
    totalJobs: 264,
    totalDetailingJobs: 3187,
    totalEvents: 5210,
    totalAccidents: 57,
    vehiclesByType: [
      { type: 'Sedan', count: 186 },
      { type: 'MPV', count: 74 },
      { type: 'SUV', count: 61 },
      { type: 'Van', count: 48 },
      { type: 'Hybrid', count: 29 },
      { type: 'Electric', count: 14 },
    ],
    statusBreakdown: [],
    servicingOverdue: [],
    jobsByType: [
      { type: 'WASH', count: 118 },
      { type: 'HANDOFF', count: 96 },
      { type: 'RENTAL_HANDOFF', count: 38 },
      { type: 'DETAILING', count: 12 },
    ],
    jobsByStatus: [
      { status: 'COMPLETED', count: 171 },
      { status: 'IN_PROGRESS', count: 38 },
      { status: 'PENDING', count: 41 },
      { status: 'CANCELLED', count: 14 },
    ],
  },
};

export const scenes: Scene[] = [
  {
    id: 'analytics-overview',
    kind: 'desktop',
    path: '/analytics',
    api: [{ match: '/api/analytics', body: analytics }],
    marks: [
      { n: 1, selector: 'text=GBCR customers' },
      { n: 2, selector: 'text=Planner jobs' },
      { n: 3, selector: 'text=Open Fleet' },
      { n: 4, selector: 'button:has-text("Export (.xlsx)")' },
      { n: 5, selector: 'section[aria-labelledby="analytics-status"]' },
    ],
  },
];
