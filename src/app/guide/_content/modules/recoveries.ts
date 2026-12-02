import type { GuideModule } from '../types';

export const recoveries: GuideModule = {
  slug: 'recoveries',
  href: '/recoveries',
  title: 'Recovery & Breakdown',
  group: 'today',
  purpose: 'Every live breakdown and accident recovery case, from first call until the vehicle is fixed or towed.',
  whoUsesIt: 'CCEs, the customer service desk and the recovery team.',
  tour: [
    {
      heading: 'Watch the open cases',
      shot: {
        id: 'recoveries-list',
        kind: 'desktop',
        alt: 'The Recovery & Breakdown page listing seven open cases with category, urgency, customer, summary and SRT status.',
        caption: 'Urgent cases are tinted red. Unclaimed cases come first.',
        marks: [
          { n: 1, label: 'New breakdown' },
          { n: 2, label: 'Search box' },
          { n: 3, label: 'Status filter' },
          { n: 4, label: 'Case row' },
          { n: 5, label: 'SRT and case status' },
          { n: 6, label: 'Close' },
        ],
      },
      steps: [
        { text: 'Open the page. The line under the title counts open cases. The list refreshes every 15 seconds.' },
        { text: 'Unclaimed cases sit at the top, then the oldest. Urgent rows are tinted red.', mark: 4 },
        { text: 'The SRT column shows who holds the case and its status: Unclaimed, Dispatched, On site or Recovered.', mark: 5 },
        { text: 'Search by plate, customer, reporter or SRT name.', mark: 2 },
        { text: 'Use the status menu to see one status only, including closed ones.', mark: 3 },
        { text: 'Customer rang in with a new problem? Press + New breakdown and fill in the job.', mark: 1, button: '+ New breakdown' },
        { text: 'Press Close when the case is finished. You must say why. The case moves to the closed list.', mark: 6, button: 'Close' },
      ],
    },
    {
      heading: 'Open a case',
      shot: {
        id: 'recoveries-case',
        kind: 'desktop',
        alt: 'A recovery case open in a side panel with its status, summary, customer, replacement controls and job details.',
        caption: 'Click a row and the case opens on the right.',
        marks: [
          { n: 1, label: 'Case status and tags' },
          { n: 2, label: 'Close case' },
          { n: 3, label: 'SRT form' },
          { n: 4, label: 'Replacement controls' },
        ],
      },
      steps: [
        { text: 'Click a row. The case opens in a panel on the right, with the list still behind it.' },
        { text: 'The header shows the plate, the case status, the category and the urgency.', mark: 1 },
        { text: 'Press SRT form to fill in the call details before the recovery crew goes out.', mark: 3, button: 'SRT form' },
        { text: 'If the customer needs a car, press Yes beside Replacement. Then press Assign and pick a vehicle from the list.', mark: 4, button: 'Yes' },
        { text: 'Scroll for photos from the phone, the job details and the case history.' },
        { text: 'Press Close case to finish. The ⋮ menu opens the Exchange voucher.', mark: 2, button: 'Close case' },
      ],
    },
  ],
  recipes: [
    {
      question: 'How do I log a new breakdown?',
      steps: [
        'Press + New breakdown at the top right.',
        'Fill in the vehicle, customer and what happened.',
        'Save. The case appears on this page, and the job lands in the Breakdown section of the Command Center.',
      ],
    },
    {
      question: 'How do I find a case for one car?',
      steps: [
        'Type the plate in the search box.',
        'Pick Resolved or Cancelled in the status menu to look at old cases.',
      ],
    },
    {
      question: 'How do I give the customer a replacement car?',
      steps: [
        'Click the case row.',
        'Press Yes beside Replacement.',
        'Press Assign and pick a vehicle. Assigning reserves it for the case.',
      ],
      tip: 'Changed your mind? Press undo next to the decision.',
    },
    {
      question: 'How do I close a case?',
      steps: [
        'Press Close on the row, or Close case in the panel.',
        'Write the reason, for example fixed on site or towed to workshop.',
        'Confirm. The case moves to the closed list.',
      ],
    },
  ],
  terms: [
    { term: 'SRT', meaning: 'A field staff member who attends recoveries and breakdowns on site and holds the case. Uses the phone app.' },
    { term: 'Unclaimed', meaning: 'Nobody in the recovery pool has picked the case up yet.' },
    { term: 'On site', meaning: 'The SRT has reached the vehicle.' },
    { term: 'Recovered', meaning: 'The vehicle has been recovered. The case still needs closing.' },
    { term: 'CCR', meaning: 'A field staff member who goes out on jobs: detailing visits and moving vehicles between the customer and the workshop. Uses the phone app.' },
  ],
  watchOut: [
    'Closing a case needs a reason. It clears the vehicle’s breakdown status.',
    'A case and its job on the Command Center are separate. Closing one does not close the other.',
    'Closed cases are tucked under a Show closed cases link below the list. Open it to look back.',
  ],
};
