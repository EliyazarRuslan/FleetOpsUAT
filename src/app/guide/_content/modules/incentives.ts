import type { GuideModule } from '../types';

export const INCENTIVES: GuideModule = {
  slug: 'incentives',
  href: '/incentives',
  title: 'Incentives',
  group: 'finance',
  purpose: 'One monthly time record per CCR or SRT that shows what they earned, day by day, from their mobile reports.',
  whoUsesIt: 'CCEs, managers and finance who check and pay the monthly incentives.',
  tour: [
    {
      heading: 'The monthly record',
      shot: {
        id: 'incentives-record',
        kind: 'desktop',
        alt: 'The Incentives page with the employee and month pickers, an earnings summary and the Detailing incentive table.',
        caption: 'Pick a person and a month. The sheet fills itself from their mobile reports.',
        marks: [
          { n: 1, label: 'Employee' },
          { n: 2, label: 'Month' },
          { n: 3, label: 'Earnings summary' },
          { n: 4, label: 'Detailing incentive table' },
          { n: 5, label: 'Export' },
        ],
      },
      steps: [
        { text: 'Pick the employee. Search by name or code.', mark: 1 },
        { text: 'Pick the month with the arrows or the month box.', mark: 2 },
        { text: 'Earnings shows the net total, job incentives, recovery duty, OT trips and deductions.', mark: 3 },
        { text: 'The bars show the net amount for each day of the month.' },
        { text: 'The Detailing and Recovery tables list each incentive type with an Auto amount.', mark: 4 },
        { text: 'Click an Auto amount to see why it is that amount.' },
        { text: 'Download the payroll sheet for this person, or all incentive records.', mark: 5, button: 'Export' },
      ],
    },
    {
      heading: 'Open a day',
      shot: {
        id: 'incentives-day',
        kind: 'desktop',
        alt: 'A day receipt listing each job with its detail count, major claim, detail amount and a Deduct button.',
        caption: 'The receipt is the proof behind every amount. Deduct from a line, never from the whole day.',
        marks: [
          { n: 1, label: 'No. of Detail' },
          { n: 2, label: 'Major claim $' },
          { n: 3, label: 'Deduct' },
          { n: 4, label: 'Net for the day' },
        ],
      },
      steps: [
        { text: 'Click a day in the grid. Its receipt opens below the row.' },
        { text: 'Each job line shows how many details the runner claimed.', mark: 1 },
        { text: 'Major claim $ holds the tier amount when the visit qualified for one.', mark: 2 },
        { text: 'Detail × $2 is the number of details times $2.' },
        { text: 'To take money off one line, click Deduct and give a reason.', mark: 3, button: 'Deduct' },
        { text: 'Net for the day is the gross minus deductions.', mark: 4 },
        { text: 'Use Hide days with no activity to keep the grid short.' },
      ],
    },
  ],
  recipes: [
    {
      question: 'How do I check one runner’s month?',
      steps: [
        'Pick the employee, then the month.',
        'Read the Earnings numbers and the two incentive tables.',
        'Click any Auto amount to see which days it came from.',
      ],
    },
    {
      question: 'How do I deduct from a job?',
      steps: [
        'Click the day in the grid.',
        'Click Deduct on the line you want to change.',
        'Enter the amount and the reason, then save.',
        'The line shows the old amount struck through and the new one.',
      ],
      tip: 'A deduction can be removed again from the same receipt. The line goes back to its full amount.',
    },
    {
      question: 'How do I key an amount by hand?',
      steps: [
        'Click Edit on the Detailing or Recovery table.',
        'Pick the incentive type and type Amount $ (CCR).',
        'Click + Add incentive for more rows, then Save table.',
      ],
      tip: 'An amount you key always wins over the Auto suggestion.',
    },
    {
      question: 'How do I get the payroll file?',
      steps: ['Pick the employee and month.', 'Open Export.', 'Choose the payroll Excel for that person.'],
    },
    {
      question: 'Why did a runner not get the $25?',
      steps: [
        'Open the day and read the job line.',
        'Check the tier rules in the Terms below.',
        'For an Early Job, the Depart must be before 08:30 on the job’s day.',
      ],
    },
  ],
  terms: [
    { term: 'Auto amount', meaning: 'A figure FleetOps works out from the mobile reports, after deductions.' },
    { term: 'Detailing $2', meaning: 'Pays $2 for each detail on a report.' },
    { term: 'Daily WD / Saturday', meaning: 'A $10 weekday line or $20 Saturday line. Paid when the CCE assigned the runner a job that day.' },
    { term: 'KPI Incentive $50', meaning: 'Paid for the month when the Detailing or Recovery table reaches 90 jobs.' },
    { term: 'Major claim tier', meaning: 'Extra pay of $25 or $40. The job must start before 09:00 or from 16:30, and be the 5th or later of the day.' },
    { term: 'Job 5 and Job 6', meaning: 'A full visit pays $25 on Job 5 and $40 from Job 6. A failed visit pays $12.' },
    { term: 'Early Job $25', meaning: 'The office tags a job with a time between 06:00 and 09:15. The runner earns $25 by tapping Depart before 08:30.' },
    { term: 'Job 0', meaning: 'An Early Job visit. It is not counted, so the next visit is Job 1.' },
  ],
  watchOut: [
    'Tier pay needs both conditions: Job 5 or later and an early or late start. One alone does not qualify.',
    'Depart for an Early Job opens at 07:00. A tap at 08:30 or later is late and does not pay.',
    'A runner earns the Early Job $25 once a day. A second one that day does not pay and is noted Cap reached.',
    'Deduct works on one line at a time. Amounts are in SGD to 2 decimals.',
  ],
};
