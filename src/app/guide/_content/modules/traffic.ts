import type { GuideModule } from '../types';

export const TRAFFIC: GuideModule = {
  slug: 'traffic',
  href: '/traffic',
  title: 'Traffic',
  group: 'team',
  purpose: 'Shows who is driving what today, which jobs still have no driver, and where the fleet is on the road.',
  whoUsesIt: 'Traffic controllers, the rental desk and managers.',
  tour: [
    {
      heading: 'Today’s board and live map',
      shot: {
        id: 'traffic-board',
        kind: 'desktop',
        alt: 'The Traffic page with summary numbers, a live map with traffic layers and driver cards on the right.',
        caption: 'Coloured roads show congestion. Markers show incidents and your field staff.',
        marks: [
          { n: 1, label: 'Date' },
          { n: 2, label: 'Congestion layer' },
          { n: 3, label: 'Fleet layer' },
          { n: 4, label: 'Unassigned jobs' },
          { n: 5, label: 'Driver card' },
        ],
      },
      steps: [
        { text: 'Pick the date at the top. The page starts on today.', mark: 1, button: 'Date' },
        { text: 'The four numbers cover total jobs, active drivers, completed and unassigned.' },
        { text: 'Turn road congestion on or off on the map.', mark: 2, button: 'Congestion' },
        { text: 'Fleet shows where field staff are right now. A marker has the plate and name.', mark: 3, button: 'Fleet' },
        { text: 'A red box titled "N unassigned jobs" lists jobs with no driver. Assign them on the Command Center.', mark: 4 },
        { text: 'Each driver card lists the day\'s jobs. Click a status badge to Start, Complete or Send to QC.', mark: 5 },
      ],
    },
  ],
  recipes: [
    {
      question: 'Which jobs still need a driver today?',
      steps: ['Open Traffic.', 'Read the red "unassigned jobs" box above the driver cards.', 'Assign them on the Command Center.'],
    },
    {
      question: 'Where is a runner right now?',
      steps: ['Make sure Fleet is switched on.', 'Find the marker with their name and plate.'],
      tip: 'The Updated time next to Live traffic shows how fresh the data is.',
    },
    {
      question: 'How do I check a past day?',
      steps: ['Change the Date at the top.', 'The drivers, jobs and counts reload for that day.'],
    },
    {
      question: 'How do I see where the traffic is bad?',
      steps: ['Switch on Congestion and Incidents.', 'Red roads are jams. Incident markers carry the traffic message.'],
    },
  ],
  terms: [
    { term: 'Unassigned', meaning: 'A job for the day that has no driver yet.' },
    { term: 'Active drivers', meaning: 'Drivers who have at least one job on the selected date.' },
    { term: 'Congestion', meaning: 'Road colours from red (jam) to green (fast).' },
    { term: 'Heatmap', meaning: 'Where field staff pinged their location over the last 7 days.' },
    { term: 'Incidents', meaning: 'Accidents, roadworks and breakdowns reported on the road, shown as markers.' },
  ],
  watchOut: [
    'The board refreshes every 30 seconds. Your own status change shows straight away.',
    'From here a Pending job can only be started. An In Progress job can be completed or sent to QC, which moves it to Pending QC.',
    'The map needs the internet. If it is slow, the driver list still works.',
  ],
};
