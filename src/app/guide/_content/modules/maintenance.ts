import type { GuideModule } from '../types';

export const maintenance: GuideModule = {
  slug: 'maintenance',
  href: '/maintenance',
  title: 'Preventive Maintenance',
  group: 'fleet',
  purpose: 'Plans servicing, tyre, brake and battery checks for every vehicle and flags what is due.',
  whoUsesIt: 'Administrators, and any role granted access to the module.',
  tour: [
    {
      heading: 'Spot what is due across the fleet',
      shot: {
        id: 'maintenance-list',
        kind: 'desktop',
        alt: 'The Preventive Maintenance list with filters, a mileage warning banner and a status column for each maintenance item.',
        caption: 'One row per vehicle, one status per maintenance item.',
        marks: [
          { n: 1, label: 'Search' },
          { n: 2, label: 'Maintenance item filter' },
          { n: 3, label: 'Due status filter' },
          { n: 4, label: 'Mileage update warning' },
          { n: 5, label: 'Servicing status' },
          { n: 6, label: 'Manage a vehicle' },
        ],
      },
      steps: [
        { text: 'Search by plate, model or CCE name. The list updates as you type.', mark: 1 },
        { text: 'Pick a maintenance item: Routine servicing, Tyre inspection, Brake inspection or Battery inspection.', mark: 2 },
        { text: 'Then pick a due status such as Overdue. This menu stays off until you choose an item.', mark: 3 },
        { text: 'The yellow banner counts vehicles with no dated mileage reading in the last 30 days.', mark: 4 },
        { text: 'Press Show only these to list just those vehicles.', mark: 4, button: 'Show only these' },
        { text: 'A dash means the plan is not set up. Needs data says what is missing.', mark: 5 },
        { text: 'Press Manage to open one vehicle.', mark: 6, button: 'Manage' },
      ],
    },
    {
      heading: 'Set up, book and record a check',
      shot: {
        id: 'maintenance-vehicle',
        kind: 'desktop',
        alt: 'One vehicle’s maintenance page with four plan cards for servicing, tyres, brakes and battery.',
        caption: 'Each plan card has its own due dates and three actions.',
        marks: [
          { n: 1, label: 'Update mileage' },
          { n: 2, label: 'Plan card' },
          { n: 3, label: 'Configure' },
          { n: 4, label: 'Schedule' },
          { n: 5, label: 'Complete' },
        ],
      },
      steps: [
        { text: 'The top shows the latest dated mileage reading. Press Update mileage to add a new one.', mark: 1, button: 'Update mileage' },
        { text: 'Each card shows next due date, next due mileage, interval and last completed.', mark: 2 },
        { text: 'Press Configure to set the interval, the last maintenance and the warning window.', mark: 3, button: 'Configure' },
        { text: 'Press Schedule to book an appointment date and workshop.', mark: 4, button: 'Schedule' },
        { text: 'Press Complete after the work. Record the date, odometer, outcome and what was done.', mark: 5, button: 'Complete' },
        { text: 'Completed checks are listed under Maintenance history at the bottom.' },
      ],
    },
  ],
  recipes: [
    {
      question: 'Which vehicles have overdue servicing?',
      steps: [
        'Pick Routine servicing in Maintenance item.',
        'Pick Overdue in Due status.',
        'Press Manage on a row to book the work.',
      ],
    },
    {
      question: 'How do I set up a plan that shows a dash?',
      steps: [
        'Press Manage on the vehicle.',
        'On the plan card, press Configure.',
        'Enter the interval in months or km, and the last maintenance date and mileage.',
        'Press Save plan.',
      ],
      tip: 'Leave Next due blank and FleetOps works it out from the last service and the interval.',
    },
    {
      question: 'How do I book a servicing appointment?',
      steps: [
        'Open the vehicle and press Schedule on the plan card.',
        'Pick the appointment date and the workshop.',
        'Press Save appointment.',
      ],
      tip: 'Saving with the date and workshop cleared removes the booking.',
    },
    {
      question: 'How do I record that work was done?',
      steps: [
        'Open the vehicle and press Complete on the right card.',
        'Enter the completion date and the odometer reading.',
        'Pick the outcome and describe the work performed.',
        'Press Record completion.',
      ],
    },
    {
      question: 'How do I fix a stale mileage warning?',
      steps: [
        'Open the vehicle and press Update mileage.',
        'Enter the odometer reading and the date it was seen.',
        'Press Save mileage.',
      ],
    },
  ],
  terms: [
    { term: 'Due soon', meaning: 'Inside the warning window you set, but not yet due.' },
    { term: 'Due', meaning: 'The due date or due mileage is reached today.' },
    { term: 'Overdue', meaning: 'The due date or due mileage has passed.' },
    { term: 'Needs data', meaning: 'FleetOps cannot work out the status. A last date or recent odometer reading is missing.' },
    { term: 'Not set up', meaning: 'No interval has been configured for that item yet.' },
  ],
  watchOut: [
    'A plan is due by date or mileage, whichever comes first.',
    'Plans start unconfigured. Check intervals against GBCR policy before you rely on a status.',
    'Mileage older than 30 days is flagged as stale and can leave a plan on Needs data.',
    'Configure, Schedule and Complete only show for roles that have those permissions.',
  ],
};
