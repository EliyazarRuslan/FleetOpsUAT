import type { GuideModule } from '../types';

export const QUOTATIONS: GuideModule = {
  slug: 'quotations',
  href: '/quotations',
  title: 'Quotations',
  group: 'finance',
  purpose: 'Collects workshop and customer quotations and gets them approved or rejected before work or billing.',
  whoUsesIt: 'Finance, customer service and managers.',
  tour: [
    {
      heading: 'The quotation list',
      shot: {
        id: 'quotations-list',
        kind: 'desktop',
        alt: 'The Quotations page with summary numbers, a status filter and a table of quotations with Approve buttons.',
        caption: 'Draft and Sent quotations wait for a decision. Approved and Rejected are final.',
        marks: [
          { n: 1, label: 'Request from workshop' },
          { n: 2, label: 'New quotation' },
          { n: 3, label: 'Status filter' },
          { n: 4, label: 'Status column' },
          { n: 5, label: 'Approve' },
          { n: 6, label: 'More actions' },
        ],
      },
      steps: [
        { text: 'The four numbers at the top cover the quotations on this page.' },
        { text: 'Filter by status. Pending approval means Draft plus Sent.', mark: 3, button: 'All statuses' },
        { text: 'Read the Status column to see where each quotation stands.', mark: 4 },
        { text: 'Approve a Draft or Sent quotation with one click.', mark: 5, button: 'Approve' },
        { text: 'Open the ⋮ menu to Reject. You must give a reason.', mark: 6 },
        { text: 'Ask a workshop to quote for an open job.', mark: 1, button: 'Request from workshop' },
        { text: 'Write a quotation yourself.', mark: 2, button: 'New quotation' },
      ],
    },
    {
      heading: 'Write a new quotation',
      shot: {
        id: 'quotations-new',
        kind: 'desktop',
        alt: 'The New quotation dialog with customer, plate, work order, lines and a GST total.',
        caption: 'A new quotation is saved as a draft and then waits for approval.',
        marks: [
          { n: 1, label: 'Customer' },
          { n: 2, label: 'Valid until' },
          { n: 3, label: '+ Add line' },
          { n: 4, label: 'GST (9%)' },
          { n: 5, label: 'Save draft' },
        ],
      },
      steps: [
        { text: 'Search and pick the customer from the list. The customer code fills in.', mark: 1 },
        { text: 'Pick the vehicle plate and, if you have one, the work order number.' },
        { text: 'Set the date until which the quotation is valid.', mark: 2 },
        { text: 'Add a line for each item. Choose Labour, Material, Service or Other.', mark: 3, button: '+ Add line' },
        { text: 'Quantity and unit price are in SGD. A line cannot be $0.' },
        { text: 'GST at 9% and the total update as you type.', mark: 4 },
        { text: 'Save it as a draft.', mark: 5, button: 'Save draft' },
      ],
    },
  ],
  recipes: [
    {
      question: 'How do I get a quotation from a workshop?',
      steps: [
        'Click Request from workshop.',
        'Search and find the open workshop job, then click Create link.',
        'Click Copy link or Share via WhatsApp and send it to the workshop.',
        'The workshop fills in its quotation. It then shows in the list for approval.',
      ],
      tip: 'The link is private and works for 7 days. Nothing is sent until you share it.',
    },
    {
      question: 'How do I approve a quotation?',
      steps: ['Find it in the list, or filter by Pending approval.', 'Click Approve on its row.'],
    },
    {
      question: 'How do I reject a quotation?',
      steps: [
        'Click the ⋮ menu on the row and choose Reject.',
        'Type the reason. It is saved with the quotation.',
        'Click Reject quotation.',
      ],
    },
    {
      question: 'How do I send the quotations to a spreadsheet?',
      steps: ['Click Export (.xlsx) at the top right.', 'The file lists all quotations.'],
    },
    {
      question: 'How do I raise a quotation myself?',
      steps: ['Click New quotation.', 'Fill in the customer, plate and lines.', 'Click Save draft, then approve it from the list.'],
    },
  ],
  terms: [
    { term: 'Draft', meaning: 'Saved but not yet decided.' },
    { term: 'Sent', meaning: 'Submitted and waiting for a decision.' },
    { term: 'Pending approval', meaning: 'Draft and Sent quotations together.' },
    { term: 'Expired', meaning: 'Shown for quotations marked expired. Check the valid-until date before you rely on the prices.' },
    { term: 'WO#', meaning: 'The work order number the quotation is linked to.' },
    { term: 'Valid until', meaning: 'The last day the quoted prices hold.' },
  ],
  watchOut: [
    'Only Draft and Sent quotations can be approved or rejected. A decision cannot be undone from this page.',
    'A rejection needs a reason, or the button stays off.',
    'The top numbers count only the quotations on the page you are viewing.',
    'Approve and Reject are greyed out if your role is not an approver.',
  ],
};
