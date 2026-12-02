import type { GuideModule } from '../types';

export const RECOVERY_COMPLETED: GuideModule = {
  slug: 'recovery-completed',
  href: '/recovery-completed',
  title: 'Recovery Completed',
  group: 'records',
  purpose: 'The archive of finished recovery and breakdown jobs, showing where each customer vehicle ended up.',
  whoUsesIt: 'CCEs, the rental desk, customer service and the recovery team.',
  tour: [
    {
      heading: 'Browse finished recoveries',
      shot: {
        id: 'recovery-completed-list',
        kind: 'desktop',
        alt: 'The Recovery Completed list with search, date filters and an outcome shown under each job scope.',
        caption: 'Jobs land here the moment the SRT completes them.',
        marks: [
          { n: 1, label: 'Search box' },
          { n: 2, label: 'Completed from' },
          { n: 3, label: 'Export' },
          { n: 4, label: 'Job scope and outcome' },
          { n: 5, label: 'A job row' },
        ],
      },
      steps: [
        { text: 'Search by vehicle, job ref, company, SRT or workshop.', mark: 1 },
        { text: 'Set the Completed from and To dates to look at a period.', mark: 2, button: 'Completed from' },
        { text: 'Download the list. The file uses the same filters as the screen.', mark: 3, button: 'Export (.xlsx)' },
        { text: 'The coloured line under each scope tells you what happened to the vehicle.', mark: 4 },
        { text: 'Click a row to open the job.', mark: 5 },
      ],
    },
    {
      heading: 'Open a job and reopen it if needed',
      shot: {
        id: 'recovery-completed-detail',
        kind: 'desktop',
        alt: 'The completed recovery drawer with the vehicle outcome card, job details and a Reopen job button.',
        caption: 'The drawer has the same layout as a live recovery case.',
        marks: [
          { n: 1, label: 'Reopen job' },
          { n: 2, label: 'Vehicle outcome' },
          { n: 3, label: 'Attended by (SRT)' },
        ],
      },
      steps: [
        { text: 'The Vehicle outcome card says what the SRT recorded on the Recovery Form.', mark: 2 },
        { text: 'Job shows the reference, dates, customer, scope, workshop and any replacement vehicle.' },
        { text: 'See who attended and who completed the job.', mark: 3, button: 'Attended by (SRT)' },
        { text: 'Scroll down for attachments, SRT progress, the claim and allowance, and History.' },
        { text: 'Send the job back to the Command Center board.', mark: 1, button: 'Reopen job' },
      ],
    },
  ],
  recipes: [
    {
      question: 'Where did the customer’s vehicle end up?',
      steps: [
        'Search the plate.',
        'Read the outcome under Job scope: Fixed on site, Sent to workshop or Outsourced.',
        'Open the job for who recorded it and when.',
      ],
    },
    {
      question: 'How do I reopen a recovery job?',
      steps: [
        'Click the job row.',
        'Click Reopen job at the top of the drawer.',
        'The job returns to the Command Center board.',
      ],
    },
    {
      question: 'How do I list one SRT’s jobs for a month?',
      steps: [
        'Type the SRT name in Search.',
        'Set Completed from and To.',
        'Click Export (.xlsx) if you need a file.',
      ],
    },
  ],
  terms: [
    { term: 'SRT', meaning: 'The recovery runner who attends breakdowns and recoveries.' },
    { term: 'Fixed on site', meaning: 'The customer keeps the vehicle.' },
    { term: 'Sent to workshop', meaning: 'The vehicle was towed or driven in for repair.' },
    { term: 'Outsourced', meaning: 'An outside vendor took over. It can be tyre, battery or towing.' },
    { term: 'Job ref', meaning: 'The reference number of the recovery job.' },
  ],
  watchOut: [
    'Reopen job puts the job back on the board straight away. There is no confirm step.',
    'An outcome marked inferred was read from the tow vendor on an older job, not recorded by the SRT.',
  ],
};
