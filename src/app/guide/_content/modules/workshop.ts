import type { GuideModule } from '../types';

export const workshop: GuideModule = {
  slug: 'workshop',
  href: '/workshop',
  title: 'Workshop',
  group: 'today',
  purpose: 'Tracks every vehicle sitting in a workshop, how long it has been there and when it will be ready.',
  whoUsesIt: 'CCEs, the rental desk and workshop staff.',
  tour: [
    {
      heading: 'See what is in the workshops',
      shot: {
        id: 'workshop-list',
        kind: 'desktop',
        alt: 'The Workshop page with the overview open showing status counts, overdue jobs and the busiest workshops, above the job list.',
        caption: 'Overview on top, one row per job below.',
        marks: [
          { n: 1, label: 'Check in vehicle' },
          { n: 2, label: 'Workshop overview' },
          { n: 3, label: 'Search box' },
          { n: 4, label: 'Group by' },
          { n: 5, label: 'Send update' },
        ],
      },
      steps: [
        { text: 'Open Workshop Overview to see jobs per status. The numbers ignore the filters below.', mark: 2 },
        { text: 'Overdue & due soon lists vehicles that should be ready within three days. Overdue dates are red.', mark: 2 },
        { text: 'Search by plate, workshop, CCE or notes. A search also finds completed jobs.', mark: 3 },
        { text: 'Use the status menu to narrow the list. Group by Workshop or CCE to split it into sections.', mark: 4 },
        { text: 'The days under the status show time in the workshop. Long stays turn amber, then red.' },
        { text: 'A car just arrived at a workshop? Press + Check in vehicle. Add plate, workshop and repair type.', mark: 1, button: '+ Check in vehicle' },
        { text: 'Press Send update to preview a WhatsApp message for the customer. It sends only after you confirm.', mark: 5, button: 'Send update' },
      ],
    },
    {
      heading: 'Open a job',
      shot: {
        id: 'workshop-job',
        kind: 'desktop',
        alt: 'A workshop job open in a side panel with job facts, the plan, a pending quotation with Approve and Reject buttons, and workshop history.',
        caption: 'Click a plate to open the job.',
        marks: [
          { n: 1, label: 'Send update' },
          { n: 2, label: 'Plan: ready date and next job' },
          { n: 3, label: 'Quotations' },
          { n: 4, label: 'Workshop history' },
        ],
      },
      steps: [
        { text: 'Click a plate, or choose Open job details in the ⋮ menu. The job opens on the right.' },
        { text: 'Change the status in the ⋮ menu of the panel or the row, such as Start repair or Mark complete.', mark: 1 },
        { text: 'Under Plan, press Edit to set the est. ready date and the next job planned for the vehicle.', mark: 2, button: 'Edit' },
        { text: 'Quotations lists every quote from the workshop. Approve or Reject a pending one, or press + New quotation.', mark: 3, button: '+ New quotation' },
        { text: 'Workshop history shows every visit this vehicle has made, newest first.', mark: 4 },
      ],
    },
  ],
  recipes: [
    {
      question: 'How do I check a car into a workshop?',
      steps: [
        'Press + Check in vehicle.',
        'Pick the plate, the workshop and the repair type.',
        'Add the mileage and a note if you have them.',
        'Press Check in.',
      ],
    },
    {
      question: 'How do I tell the customer the car is progressing?',
      steps: [
        'Find the job in the list.',
        'Press Send update.',
        'Read the WhatsApp message, then confirm to send it.',
      ],
    },
    {
      question: 'How do I mark a repair finished?',
      steps: [
        'If the job is still at Check in, choose Start repair first.',
        'Open the ⋮ menu on the job row.',
        'Choose Mark complete. For an accident repair it reads Mark repair completed.',
      ],
      tip: 'Marking an accident repair complete also moves its case on the Accident page.',
    },
    {
      question: 'How do I find an old job for a car?',
      steps: [
        'Type the plate in the search box.',
        'Completed jobs now show. Or choose Show all jobs for that plate in the ⋮ menu.',
      ],
    },
  ],
  terms: [
    { term: 'Check in', meaning: 'The vehicle has arrived at the workshop. This starts the clock.' },
    { term: 'Pending', meaning: 'The vehicle is waiting, for example for parts.' },
    { term: 'Ongoing', meaning: 'Repair work has started.' },
    { term: 'Additional quote', meaning: 'The workshop found more work and needs a new quote approved.' },
    { term: 'Est. ready', meaning: 'The date the workshop expects to hand the vehicle back.' },
  ],
  watchOut: [
    'Without a search, the list shows active jobs only. Search for a plate to see completed ones.',
    'Send update never sends by itself. You see the message first and confirm.',
    'If you cannot see a button, your role may not allow it. Hover over it to read the note.',
  ],
};
