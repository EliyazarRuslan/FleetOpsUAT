import type { GuideModule } from '../types';

export const reports: GuideModule = {
  slug: 'reports',
  href: '/reports',
  title: 'Reports',
  group: 'insights',
  purpose: 'Open a report as a dashboard, or download it as Excel, for the dates you choose.',
  whoUsesIt: 'Managers, branch managers and finance.',
  tour: [
    {
      heading: 'Find a report',
      shot: {
        id: 'reports-list',
        kind: 'desktop',
        alt: 'Reports page listing reports in two groups with a date range bar and search box',
        caption: 'The report list: pick dates once, then open or download any report.',
        marks: [
          { n: 1, label: 'From date' },
          { n: 2, label: 'This month button' },
          { n: 3, label: 'Search reports box' },
          { n: 4, label: 'A report row' },
          { n: 5, label: 'Excel download button' },
        ],
      },
      steps: [
        { text: 'Set the From and To dates first. They apply to every report.', mark: 1 },
        { text: 'Press This month to jump back to the current month.', mark: 2, button: 'This month' },
        { text: 'Type a word to filter the list by name or description.', mark: 3 },
        { text: 'Reports are grouped: Higher management on top, Direct manager below.' },
        { text: 'Click a row to open its dashboard with the same dates.', mark: 4 },
        { text: 'Tap the download icon to get the Excel file without opening it.', mark: 5 },
      ],
    },
    {
      heading: 'Read a report dashboard',
      shot: {
        id: 'reports-dashboard',
        kind: 'desktop',
        alt: 'A report dashboard showing one headline figure, a bar chart by month and a collapsed table of rows',
        caption: 'A report dashboard: figure, chart, then the rows behind them.',
        marks: [
          { n: 1, label: 'Back to all reports' },
          { n: 2, label: 'Date range' },
          { n: 3, label: 'Download Excel' },
          { n: 4, label: 'Chart' },
          { n: 5, label: 'Show rows' },
        ],
      },
      steps: [
        { text: 'The headline figure is the answer for your dates.' },
        { text: 'Change the dates here and the figure and chart update.', mark: 2 },
        { text: 'The chart breaks the figure down, often by month.', mark: 4 },
        { text: 'Open the rows table to see each job behind the number.', mark: 5, button: 'Show rows' },
        { text: 'Download the same report as a workbook.', mark: 3, button: 'Download Excel' },
        { text: 'Go back to the list to pick another report.', mark: 1, button: 'All reports' },
      ],
    },
  ],
  recipes: [
    {
      question: 'How do I get last month\'s completed jobs?',
      steps: ['Set From to the 1st and To to the last day of last month.', 'Open Total Jobs Completed.', 'Press Download Excel for the full list.']
    },
    {
      question: 'How do I find a report quickly?',
      steps: ['Type part of the name into Search reports.', 'Clear the box to see the full list again.'],
    },
    {
      question: 'How do I see where replacements were not on site?',
      steps: ['Open the Back-To-Back report under Direct manager.', 'Read it per customer and per reason.', 'Check how long replacements stay pending.'],
      tip: 'It has data only once Back-To-Back is switched on.',
    },
    {
      question: 'Why can I not download?',
      steps: ['The download button is greyed out when your role has no export right.', 'Check the dates too. From must not be after To.', 'Ask an admin for the Reports export permission.'],
    },
    {
      question: 'How do I see the jobs behind a number?',
      steps: ['Open the report dashboard.', 'Press Show rows under the chart.', 'Download Excel if you need all rows.'],
    },
  ],
  terms: [
    { term: 'Higher management', meaning: 'Reports on volume, throughput, fleet load and spend.' },
    { term: 'Direct manager', meaning: 'Reports on today\'s board, driver workload and exception lists.' },
    { term: 'Planner date', meaning: 'The date a job was scheduled for, which reports use for the date range.' },
    { term: 'Dashboard', meaning: 'The on-screen view of a report, with charts, before you download.' },
  ],
  watchOut: [
    'Every report follows the From and To dates. Check them before you trust a number.',
    'Reports count jobs by planner date, so totals can differ from Analytics.',
    'A report with no rows in your dates shows "Nothing in this date range". Widen the dates.',
  ],
};
