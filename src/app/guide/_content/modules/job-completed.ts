import type { GuideModule } from '../types';

export const JOB_COMPLETED: GuideModule = {
  slug: 'job-completed',
  href: '/job-completed',
  title: 'Job Completed',
  group: 'records',
  purpose: 'The archive of every detailing job that has been marked completed, with the option to reopen one.',
  whoUsesIt: 'CCEs, the rental desk, customer service and traffic controllers.',
  tour: [
    {
      heading: 'Find a finished job',
      shot: {
        id: 'job-completed-list',
        kind: 'desktop',
        alt: 'The Job Completed list with search, job date filters and one row per finished job.',
        caption: 'Every row is a job that is already done. Click a row to read it.',
        marks: [
          { n: 1, label: 'Search box' },
          { n: 2, label: 'Job date from' },
          { n: 3, label: 'Export' },
          { n: 4, label: 'Reopen requested badge' },
          { n: 5, label: 'Reopen button' },
        ],
      },
      steps: [
        { text: 'Type a plate, customer or detail number to narrow the list.', mark: 1 },
        { text: 'Pick a start and an end date. The list then shows jobs from that range.', mark: 2, button: 'Job date from' },
        { text: 'The end date cannot be before the start date. The list ignores an impossible range.' },
        { text: 'Download the list as a spreadsheet.', mark: 3, button: 'Export (.xlsx)' },
        { text: 'A yellow badge means a CCR or SRT asked to reopen the job.', mark: 4 },
        { text: 'Send a finished job back to the board.', mark: 5, button: 'Reopen' },
      ],
    },
    {
      heading: 'Read the full record',
      shot: {
        id: 'job-completed-detail',
        kind: 'desktop',
        alt: 'The completed job drawer showing who completed it, the job details and the customer.',
        caption: 'The drawer is read only. Close it to go back to the list.',
        marks: [
          { n: 1, label: 'Completed by' },
          { n: 2, label: 'Customer section' },
          { n: 3, label: 'Photos and attachments' },
        ],
      },
      steps: [
        { text: 'Click any row. A drawer opens on the right.' },
        { text: 'The green card at the top shows who completed the job and when.', mark: 1 },
        { text: 'Below it you see the job, then the customer, address and Job PIC.', mark: 2 },
        { text: 'Photos and documents from the visit are listed here.', mark: 3 },
        { text: 'If the CCR or SRT filed a claim, a Claim section shows the tier and approval.' },
        { text: 'History at the bottom lists each check-in and the completion, newest first.' },
      ],
    },
  ],
  recipes: [
    {
      question: 'How do I find one customer’s finished jobs?',
      steps: [
        'Type the customer name or plate in Search.',
        'Optionally set Job date from and Job date to.',
        'Click the row to read the full record.',
      ],
    },
    {
      question: 'How do I reopen a job that was closed by mistake?',
      steps: [
        'Find the job in the list.',
        'Click Reopen on its row.',
        'Confirm with Reopen to Ready To Return.',
        'The job leaves this list and returns to Ready To Return Vehicles on the Command Center.',
      ],
      tip: 'If the button is greyed out, your role cannot reopen jobs. Ask a CCE or your admin.',
    },
    {
      question: 'A CCR asked to reopen a job. How do I answer?',
      steps: [
        'Look for the Reopen requested badge in the Completed column.',
        'Click Review reopen on that row.',
        'Check who asked, then click Approve.',
        'The job goes back to In Progress and leaves this list.',
      ],
    },
    {
      question: 'How do I see only Back-To-Back jobs?',
      steps: ['Tick Back-To-Back only in the filters.', 'Untick it to see every completed job again.'],
    },
    {
      question: 'How do I send the list to finance?',
      steps: ['Set any filters you want.', 'Click Export (.xlsx).'],
      tip: 'The button says "All completed jobs" and exports the full list, not just the filtered rows.',
    },
  ],
  terms: [
    { term: 'Detail #', meaning: 'The number FleetOps gives each detailing job.' },
    { term: 'CCR/SRT', meaning: 'The runner who carried out the visit.' },
    { term: 'Job PIC', meaning: 'The person in charge of the job: the creator, or the Fleet CCE of the vehicle, for detailing, the CCR or SRT picked for recovery and breakdown.' },
    { term: 'Recovery badge', meaning: 'Marks a recovery job that also appears in this list.' },
    { term: 'Ready To Return', meaning: 'The Command Center section where a reopened job waits for its vehicle to go back.' },
  ],
  watchOut: [
    'Recovery rows have no Reopen button. Recovery jobs reopen from Recovery Completed.',
    'The drawer is read only. To change a job, reopen it first.',
    'Reopening restarts the Day count in Ready To Return.',
  ],
};
