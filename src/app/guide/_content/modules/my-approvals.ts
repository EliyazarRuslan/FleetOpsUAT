import type { GuideModule } from '../types';

export const myApprovals: GuideModule = {
  slug: 'my-approvals',
  href: '/my-approvals',
  title: 'My Approvals',
  group: 'today',
  purpose: 'Your inbox of requests that need a yes or no from you, plus a record of what you decided.',
  whoUsesIt: 'Managers, CCEs, customer service and finance staff who approve requests.',
  tour: [
    {
      heading: 'Decide a request',
      shot: {
        id: 'my-approvals-pending',
        kind: 'desktop',
        alt: 'The My Approvals page with a Pending tab showing overdue and due soon counts and quotation requests with Review quote, Reject and Approve buttons.',
        caption: 'Each request is one card with its own note box.',
        marks: [
          { n: 1, label: 'Pending and Approved / rejected tabs' },
          { n: 2, label: 'Overdue badge' },
          { n: 3, label: 'Review quote' },
          { n: 4, label: 'Optional note' },
          { n: 5, label: 'Approve' },
          { n: 6, label: 'Reject' },
        ],
      },
      steps: [
        { text: 'Pending lists what waits for you. The number beside the tab is how many. It refreshes every 30 seconds.', mark: 1 },
        { text: 'Requests are grouped, for example Quotations and Job reopens. The cards on top count Overdue and Due soon.', mark: 2 },
        { text: 'Read who asked, and how long ago. For a quotation, press Review quote to see the lines and amounts.', mark: 3, button: 'Review quote' },
        { text: 'Add a note if you like. It goes into the record with your decision.', mark: 4 },
        { text: 'Press Approve to say yes.', mark: 5, button: 'Approve' },
        { text: 'Press Reject to say no. You must write a reason, then press Confirm reject.', mark: 6, button: 'Reject' },
        { text: 'The ⋮ menu on a card opens its history. Switch to Approved / rejected to see your past decisions.', mark: 1 },
      ],
    },
  ],
  recipes: [
    {
      question: 'How do I approve a quotation?',
      steps: [
        'Press Review quote and check the lines.',
        'Close the review.',
        'Press Approve. Add a note first if you want one.',
      ],
    },
    {
      question: 'How do I reject something?',
      steps: [
        'Press Reject on the card.',
        'Write the reason. It cannot be empty.',
        'Press Confirm reject.',
      ],
      tip: 'Anything you typed in the note box is copied into the reason to save time.',
    },
    {
      question: 'How do I check what I decided last week?',
      steps: [
        'Open the Approved / rejected tab.',
        'Scan the list. Each line says when you decided.',
      ],
    },
    {
      question: 'How do I see who asked and what happened so far?',
      steps: [
        'Open the ⋮ menu on the card.',
        'Choose View history.',
      ],
    },
  ],
  terms: [
    { term: 'Pending', meaning: 'Waiting for your decision.' },
    { term: 'Overdue', meaning: 'The time allowed to decide has passed.' },
    { term: 'Due soon', meaning: 'Little time is left to decide.' },
    { term: 'Job reopen', meaning: 'A request to reopen a job that was marked complete.' },
    { term: 'Quotation', meaning: 'A workshop price for repair work that needs approval.' },
  ],
  watchOut: [
    'Rejecting needs a written reason. Approving does not.',
    'Once you decide, the request leaves Pending. Look under Approved / rejected for it.',
    'Overdue items are worth doing first. Other people may be waiting on them.',
  ],
};
