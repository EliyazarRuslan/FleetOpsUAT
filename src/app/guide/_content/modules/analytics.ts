import type { GuideModule } from '../types';

export const analytics: GuideModule = {
  slug: 'analytics',
  href: '/analytics',
  title: 'Analytics',
  group: 'insights',
  purpose: 'A quick all-time picture of customers, jobs and the fleet, with downloads for deeper digging.',
  whoUsesIt: 'Managers, branch managers and finance.',
  tour: [
    {
      heading: 'Read the overview',
      shot: {
        id: 'analytics-overview',
        kind: 'desktop',
        alt: 'Analytics page with three headline counts and charts of jobs by status, type and vehicles by type',
        caption: 'Analytics: headline counts first, then the charts.',
        marks: [
          { n: 1, label: 'GBCR customers count' },
          { n: 2, label: 'Planner jobs count' },
          { n: 3, label: 'Link to the Fleet dashboard' },
          { n: 4, label: 'Export menu' },
          { n: 5, label: 'Wash & handoff jobs by status' },
        ],
      },
      steps: [
        { text: 'Start with the three tiles. GBCR customers counts active agreements.', mark: 1 },
        { text: 'Planner jobs is every job ever planned. Reports count the same jobs by their planner date.', mark: 2 },
        { text: 'Read the status chart. It splits wash and handoff jobs only (not planner jobs) into completed, in progress and pending.', mark: 5 },
        { text: 'The type chart is also wash and handoff jobs. The vehicle chart counts vehicles by type.' },
        { text: 'Want fleet status? Follow the link to the Fleet dashboard.', mark: 3, button: 'Open Fleet →' },
        { text: 'Open the export menu to download a full report as Excel.', mark: 4, button: 'Export (.xlsx)' },
      ],
    },
  ],
  recipes: [
    {
      question: 'How do I download wash and handoff jobs?',
      steps: ['Press Export (.xlsx) at the top right.', 'Pick jobs report.', 'The file holds wash and handoff jobs, the latest 5,000 rows.'],
      tip: 'Planner jobs are not in this file. Use Reports for those, by date range.',
    },
    {
      question: 'Where do I see which vehicles are overdue for service?',
      steps: ['Tap Open Fleet → under the tiles.', 'Fleet opens on its overdue servicing summary.'],
    },
    {
      question: 'Why does a report show fewer jobs than Analytics?',
      steps: ['Analytics counts every planner job, all time.', 'A report counts only the dates you pick.', 'Widen the report dates to compare.'],
    },
  ],
  terms: [
    { term: 'Planner jobs', meaning: 'Jobs scheduled on the planner board, counted all time.' },
    { term: 'Wash & handoff jobs', meaning: 'Wash and rental handoff jobs only. Planner jobs are counted separately.' },
    { term: 'GBCR customers', meaning: 'Customers with an active rental agreement.' },
    { term: 'Export (.xlsx)', meaning: 'Downloads a report as an Excel file.' },
  ],
  watchOut: [
    'Totals here are all time. Use Reports when you need a date range.',
    'A chart may not appear when there is nothing to draw for it. That is normal.',
    'Each export is a whole report, not just what the charts show. The jobs report stops at the latest 5,000 rows.',
  ],
};
