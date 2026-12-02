import type { Scene } from '../scene';
import { FAKE, fakeDate } from './fake';

const STATUSES = ['COMPLETED', 'IN_PROGRESS', 'PENDING', 'PENDING'];
const TYPES = ['RTR', 'DETAILING', 'SERVICING', 'RECOVERY'];
const DRIVER_TYPES = ['RUNNER', 'RUNNER', 'DRIVER', 'RUNNER'];

const drivers = FAKE.people.slice(12, 17).map((name, d) => {
  const jobs = Array.from({ length: 3 + (d % 2) }, (_, j) => {
    const status = d === 0 ? 'COMPLETED' : STATUSES[(j + d) % 4];
    return {
      id: `fake-traffic-${d}-${j}`,
      title: `${TYPES[(j + d) % 4]} ${FAKE.plates[20 + d * 4 + j]}`,
      jobType: TYPES[(j + d) % 4],
      status,
      priority: 'NORMAL',
      time: `${9 + j * 2}:${j % 2 ? '30' : '00'}`,
      vehicle: FAKE.plates[20 + d * 4 + j],
      replacement: null,
      driverType: DRIVER_TYPES[(j + d) % 4],
      branchCode: null,
    };
  });
  const completed = jobs.filter((j) => j.status === 'COMPLETED').length;
  const inProgress = jobs.filter((j) => j.status === 'IN_PROGRESS').length;
  return {
    name,
    totalJobs: jobs.length,
    completed,
    incentiveEarned: completed * 12,
    inProgress,
    pending: jobs.length - completed - inProgress,
    jobs,
  };
});

const unassigned = [0, 1].map((i) => ({
  id: `fake-unassigned-${i}`,
  title: `Pick-up for ${FAKE.companies[i]}`,
  jobType: i ? 'DELIVERY' : 'RTR',
  status: 'PENDING',
  vehicle: FAKE.plates[45 + i],
}));

const totalJobs = drivers.reduce((s, d) => s + d.totalJobs, 0) + unassigned.length;
const TRAFFIC = {
  success: true,
  data: {
    date: '2026-12-03',
    dateLabel: 'Thu 3 Dec 2026',
    drivers,
    unassigned,
    summary: {
      totalJobs,
      totalDrivers: drivers.length,
      unassignedCount: unassigned.length,
      completedCount: drivers.reduce((s, d) => s + d.completed, 0),
    },
  },
};

const LIVE = {
  success: true,
  data: {
    datamallConfigured: true,
    fetchedAt: fakeDate(0, '10:00'),
    cameras: [],
    incidents: [
      { type: 'Accident', latitude: 1.3321, longitude: 103.7743, message: 'Accident on AYE towards Tuas, slow traffic ahead' },
      { type: 'Roadwork', latitude: 1.3721, longitude: 103.8943, message: 'Roadworks on PIE near Tampines, left lane closed' },
      { type: 'Vehicle breakdown', latitude: 1.2921, longitude: 103.8543, message: 'Vehicle breakdown on CTE towards city' },
    ],
    speedBands: [
      { roadName: 'PIE', band: 2, startLat: 1.3333, startLon: 103.7, endLat: 1.3353, endLon: 103.78 },
      { roadName: 'PIE', band: 4, startLat: 1.3353, startLon: 103.78, endLat: 1.3383, endLon: 103.86 },
      { roadName: 'PIE', band: 7, startLat: 1.3383, startLon: 103.86, endLat: 1.3453, endLon: 103.95 },
      { roadName: 'CTE', band: 3, startLat: 1.2921, startLon: 103.8543, endLat: 1.35, endLon: 103.8603 },
      { roadName: 'CTE', band: 6, startLat: 1.35, startLon: 103.8603, endLat: 1.4, endLon: 103.8503 },
      { roadName: 'AYE', band: 1, startLat: 1.2833, startLon: 103.78, endLat: 1.3321, endLon: 103.7343 },
      { roadName: 'ECP', band: 8, startLat: 1.2933, startLon: 103.86, endLat: 1.3033, endLon: 103.95 },
      { roadName: 'TPE', band: 5, startLat: 1.37, startLon: 103.89, endLat: 1.39, endLon: 103.93 },
    ],
  },
};

const FLEET = {
  success: true,
  data: {
    heat: [],
    live: [
      [1.3421, 103.7443], [1.3021, 103.8343], [1.3621, 103.8743], [1.2821, 103.8143], [1.3221, 103.9143],
    ].map(([lat, lon], i) => ({
      userName: FAKE.people[12 + i],
      vehicle: FAKE.plates[20 + i * 4],
      vehicleModel: FAKE.models[i],
      jobNumber: `D-2${1000 + i}`,
      lat,
      lon,
      accuracy: 12,
      at: fakeDate(0, `09:${50 + i}`),
    })),
  },
};

export const scenes: Scene[] = [
  {
    id: 'traffic-board',
    kind: 'desktop',
    path: '/traffic',
    roles: ['traffic_controller'],
    api: [
      { match: '/api/traffic', body: TRAFFIC },
      { match: '/api/traffic/live-map', body: LIVE },
      { match: '/api/traffic/fleet-locations', body: FLEET },
    ],
    prepare: async (page) => {
      // A clean, light base for the map; the road tiles themselves are not needed for this picture.
      await page.addStyleTag({ content: '.leaflet-container { background: var(--color-surface) !important; }' });
      await page.getByText('Driver assignments').waitFor();
      await page.waitForTimeout(600);
    },
    marks: [
      { n: 1, selector: 'input[type="date"]' },
      { n: 2, selector: 'button:has-text("Congestion")' },
      { n: 3, selector: 'button:has-text("Fleet")' },
      { n: 4, selector: 'section[aria-label="Unassigned jobs"]' },
      { n: 5, selector: 'article[aria-label]:first-of-type' },
    ],
  },
];
