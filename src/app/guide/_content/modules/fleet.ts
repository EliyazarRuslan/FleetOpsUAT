import type { GuideModule } from '../types';

export const fleet: GuideModule = {
  slug: 'fleet',
  href: '/fleet',
  title: 'Fleet',
  group: 'fleet',
  purpose: 'The register of every vehicle we manage, with servicing, inspection and compliance dates in one place.',
  whoUsesIt: 'CCEs, the rental desk and managers.',
  tour: [
    {
      heading: 'Find a vehicle and send it on a job',
      shot: {
        id: 'fleet-listing',
        kind: 'desktop',
        alt: 'The Fleet page on the CCE fleet listing tab, showing vehicles with customer, CCE, servicing status and a Dispatch button.',
        caption: 'CCE fleet listing: one row per vehicle.',
        marks: [
          { n: 1, label: 'Register tabs' },
          { n: 2, label: 'Search box' },
          { n: 3, label: 'Servicing filter' },
          { n: 4, label: 'Add a vehicle' },
          { n: 5, label: 'Dispatch menu' },
          { n: 6, label: 'Plate opens the details' },
        ],
      },
      steps: [
        { text: 'Open Fleet and press CCE fleet listing. The tabs along the top are different registers, and this one holds every vehicle.', mark: 1, button: 'CCE fleet listing' },
        { text: 'Type a plate, model, customer or CCE name to find a vehicle fast.', mark: 2 },
        { text: 'Narrow the list with the type, servicing and CCE menus. Tick Assigned only to hide idle cars.', mark: 3 },
        { text: 'The Servicing column reads Overdue, Servicing due, Due soon or OK.', mark: 3 },
        { text: 'Click a plate to open that vehicle in a side panel.', mark: 6 },
        { text: 'Open Dispatch to send the vehicle to a recovery, a non-recovery job or a replacement register.', mark: 5, button: 'Dispatch' },
        { text: 'Add a vehicle that is not in the register yet. Only the plate is required.', mark: 4, button: '+ New vehicle' },
      ],
    },
    {
      heading: 'Open a vehicle and fix its details',
      shot: {
        id: 'fleet-vehicle',
        kind: 'desktop',
        alt: 'The vehicle details panel open over the Fleet list, showing Operations and Servicing sections with a corrected Last SVC.',
        caption: 'The vehicle panel groups the record into sections.',
        marks: [
          { n: 1, label: 'Link to the full history' },
          { n: 2, label: 'Operations section' },
          { n: 3, label: 'Edit Last SVC' },
          { n: 4, label: 'Who corrected it, and why' },
        ],
      },
      steps: [
        { text: 'The panel groups the record: Operations, Servicing, Inspections & Compliance, Registration & Contract, Keys and Remarks.', mark: 2 },
        { text: 'Vehicle history lists everything that ever happened to this plate.', mark: 1, button: 'Vehicle history' },
        { text: 'Change a box such as Workshop. A bar appears saying you have unsaved changes.' },
        { text: 'Press Save to keep your changes, or Discard to throw them away.', button: 'Save' },
        { text: 'Last SVC is read-only. If the figure is wrong, press Edit beside it.', mark: 3, button: 'Edit' },
        { text: 'Enter the right mileage and date. Give a reason of at least 10 characters.' },
        { text: 'Afterwards a line under Last SVC shows who corrected it and why.', mark: 4 },
      ],
    },
    {
      heading: 'Check the fleet at a glance',
      shot: {
        id: 'fleet-dashboard',
        kind: 'desktop',
        alt: 'The Fleet Dashboard tab with fleet health figures, four action-required lists and a CCE workload chart.',
        caption: 'The Dashboard tab turns the register into a to-do list.',
        marks: [
          { n: 1, label: 'Fleet health' },
          { n: 2, label: 'Action required' },
          { n: 3, label: 'Servicing overdue list' },
          { n: 4, label: 'CCE workload' },
        ],
      },
      steps: [
        { text: 'Open the Dashboard tab for a health check of the whole fleet.' },
        { text: 'Fleet health shows total vehicles, utilization and how many items need action.', mark: 1 },
        { text: 'Action required lists the worst cases: servicing, recalls, AVP and LTA.', mark: 2 },
        { text: 'Press View all under a list to open the full register for it.', mark: 3, button: 'View all' },
        { text: 'CCE workload shows how many vehicles each CCE looks after, and how many are overdue.', mark: 4 },
      ],
    },
  ],
  recipes: [
    {
      question: 'How do I list every vehicle with overdue servicing?',
      steps: [
        'Open Fleet and stay on CCE fleet listing.',
        'Open the servicing menu and pick Overdue.',
        'Pick a CCE as well if you only want one person’s vehicles.',
        'Press Export (.xlsx) to download the list.',
      ],
      tip: 'The Dashboard tab shows the same overdue count without any filters.',
    },
    {
      question: 'How do I send a vehicle to a job?',
      steps: [
        'Find the vehicle and press Dispatch.',
        'Pick Recovery for an accident or breakdown, or Non-Recovery for a workshop or detailing visit.',
        'For Non-Recovery, choose Urgent to take the next slot, or Non-urgent to park it on the Wait List.',
        'The job then appears in Command Center.',
      ],
      tip: 'Urgent drops into the Wait List by itself if the current slot is full.',
    },
    {
      question: 'How do I record that a customer returned a vehicle?',
      steps: [
        'Find the vehicle and press Vehicle Return.',
        'Check the return date. It starts as today.',
        'Press Return vehicle.',
        'The customer becomes IDLE and the vehicle moves to the Idle vehicles tab.',
      ],
    },
    {
      question: 'How do I give an idle vehicle to a customer?',
      steps: [
        'Open the Idle vehicles tab and find the vehicle.',
        'Press Open rental.',
        'Search for the customer and press Assign and dispatch.',
        'The vehicle joins the rental backlog in Command Center.',
      ],
    },
    {
      question: 'How do I correct a wrong last servicing figure?',
      steps: [
        'Click the plate, then press Edit beside Last SVC.',
        'Enter the true mileage and date. The date cannot be in the future.',
        'Type why you are correcting it.',
        'Press Save correction. If the mileage is above the latest odometer reading, press Confirm anyway.',
      ],
      tip: 'Only roles with the correct-servicing permission see the Edit link.',
    },
  ],
  terms: [
    { term: 'CCE', meaning: 'The customer care executive who looks after a vehicle and its customer.' },
    { term: 'IDLE', meaning: 'A vehicle with no customer. It sits on the Idle vehicles tab.' },
    { term: 'Servicing due', meaning: 'Servicing is close or past its interval. Overdue is the most urgent level.' },
    { term: 'LTA inspection', meaning: 'A vehicle inspection tracked against its LTA due dates.' },
    { term: 'AVP', meaning: 'A register with each vehicle’s AVP due date and days to due. Overdue ones show on the Dashboard.' },
    { term: 'FMP', meaning: 'The fleet maintenance programme workshop and next servicing date for a vehicle.' },
  ],
  watchOut: [
    'Register tabs such as AVP, Recalls and FMP / servicing disappear while they hold no rows.',
    'Changes you type stay unsaved until you press Save. Switching tab asks before it throws them away.',
    'Workshop is linked to the Workshop page. Typing one opens a job there, and clearing the box cancels that vehicle’s workshop job.',
    'Vehicle Return is greyed out unless your role may use it.',
  ],
};
