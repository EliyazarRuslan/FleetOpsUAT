import type { GuideModule } from '../types';

export const managementDashboard: GuideModule = {
  slug: 'management-dashboard',
  href: '/management-dashboard',
  title: 'Management Dashboard',
  group: 'insights',
  purpose: 'See how many jobs came in, how many were finished, and how each team is performing.',
  whoUsesIt: 'Managers, branch managers and finance.',
  tour: [
    {
      heading: 'Read the day and the month',
      shot: {
        id: 'management-dashboard-jobs',
        kind: 'desktop',
        alt: 'Management Dashboard on the Daily jobs tab with four headline figures and charts',
        caption: 'The Daily jobs tab: headline figures, jobs per day and outcome rates.',
        marks: [
          { n: 1, label: 'Daily jobs tab' },
          { n: 2, label: 'Date range' },
          { n: 3, label: 'Job category filter' },
          { n: 4, label: 'TV mode button' },
          { n: 5, label: 'Headline figures' },
          { n: 6, label: 'Outcome rates chart' },
        ],
      },
      steps: [
        { text: 'Pick a tab. Daily jobs counts what was created, completed and cancelled.', mark: 1, button: 'Daily jobs' },
        { text: 'Choose the dates. This week and Month to date are the quickest.', mark: 2, button: 'This week' },
        { text: 'Narrow to one kind of work with the category buttons.', mark: 3, button: 'Recovery' },
        { text: 'Read the four tiles first. They answer "how are we doing today?".', mark: 5 },
        { text: 'Use Outcome rates to spot a day when more jobs failed or were cancelled.', mark: 6 },
        { text: 'Open a day row in the Per period table to see the jobs behind it.' },
        { text: 'Put the dashboard on a wall screen. It flips through the tabs every 20 seconds.', mark: 4, button: 'TV mode' },
      ],
    },
    {
      heading: 'Compare your crew',
      shot: {
        id: 'management-dashboard-crew',
        kind: 'desktop',
        alt: 'Management Dashboard on the Crew performance tab with completed jobs per crew member',
        caption: 'The Crew performance tab: who finished how much work.',
        marks: [
          { n: 1, label: 'Crew performance tab' },
          { n: 2, label: 'Export to Excel' },
          { n: 3, label: 'Crew completion tile' },
          { n: 4, label: 'Completed work by crew' },
        ],
      },
      steps: [
        { text: 'Open Crew performance to compare assigned and completed jobs.', mark: 1, button: 'Crew performance' },
        { text: 'Crew completion % is jobs finished out of jobs handled.', mark: 3 },
        { text: 'The bars show each person\'s completed jobs, split into detailing and recovery.', mark: 4 },
        { text: 'Scroll down to the ranked table. You can sort it by Completed or Crew completion %.' },
        { text: 'Need the numbers in a spreadsheet? Export what is on screen.', mark: 2, button: 'Export to Excel' },
      ],
    },
  ],
  recipes: [
    {
      question: 'How do I see only this week?',
      steps: ['Open the Daily jobs tab.', 'Tap This week in the date row.', 'Read the tiles and the table again. They follow the dates.'],
    },
    {
      question: 'How do I see jobs for one team only?',
      steps: ['Pick Detailing or Recovery beside the date row.', 'Every figure on the tab now counts only that work.'],
      tip: 'Incentives always show a whole month and both categories.',
    },
    {
      question: 'How do I find the jobs behind a busy day?',
      steps: ['Set Group by to Day.', 'Scroll to the Per period table.', 'Open the day\'s row to list its jobs.'],
      tip: 'Week and Month grouping show totals only.',
    },
    {
      question: 'How do I show the dashboard on a TV?',
      steps: ['Open the tab you want to start on.', 'Press TV mode.', 'It cycles through your tabs. Move the mouse over it to pause.', 'Press Esc to leave.'],
    },
    {
      question: 'How do I take the figures into Excel?',
      steps: ['Set the dates and filters you want.', 'Press Export to Excel.', 'The file covers exactly the window on screen.'],
      tip: 'The button only shows if your role may export.',
    },
  ],
  terms: [
    { term: 'Created today', meaning: 'How many new jobs were entered into FleetOps today.' },
    { term: 'Open backlog', meaning: 'Every job that is not yet finished or cancelled.' },
    { term: 'Jobs closed %', meaning: 'Completed jobs divided by jobs created, leaving out cancelled ones.' },
    { term: 'Crew completion %', meaning: 'Jobs a crew member finished their part of, out of jobs they handled.' },
    { term: 'Group by', meaning: 'Whether the charts add up per day, week or month.' },
    { term: 'TV mode', meaning: 'A full-screen view that rotates through the tabs.' },
  ],
  watchOut: [
    'You only see the tabs your role is allowed to open. Ask an admin if one is missing.',
    'The page refreshes about once a minute. The Live dot shows when it last updated.',
    'A multi-visit job stays open until its last visit is closed, so it counts in the backlog until then.',
  ],
};
