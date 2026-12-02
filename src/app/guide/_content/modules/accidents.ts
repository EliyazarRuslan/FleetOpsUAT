import type { GuideModule } from '../types';

export const accidents: GuideModule = {
  slug: 'accidents',
  href: '/accidents',
  title: 'Accident',
  group: 'today',
  purpose: 'Follows every accident case from the first report through repair, billing and closing the case.',
  whoUsesIt: 'CCEs, the rental desk, customer service and managers.',
  tour: [
    {
      heading: 'Work the backlog',
      shot: {
        id: 'accidents-backlog',
        kind: 'desktop',
        alt: 'The Accident page on the Backlog tab, with six summary cards, filters and cases grouped into Active, In workshop and Arrange at next servicing.',
        caption: 'Cases are grouped by where they are in the process.',
        marks: [
          { n: 1, label: 'Log accident' },
          { n: 2, label: 'Overdue card' },
          { n: 3, label: 'Backlog and Repair done tabs' },
          { n: 4, label: 'Search box' },
          { n: 5, label: 'CCE filter' },
          { n: 6, label: 'Repair status' },
        ],
      },
      steps: [
        { text: 'The cards on top count cases. Press one to filter the list. Press again to clear. Total cases clears everything.', mark: 2 },
        { text: 'Overdue means the estimated ready date has passed and the repair is not done.', mark: 2 },
        { text: 'Backlog is live work. Repair done holds cases that have moved on to claims and closing.', mark: 3 },
        { text: 'Search by plate, MX number, customer, workshop or invoice. The menus filter by group, CCE and claim type.', mark: 4 },
        { text: 'Pick one CCE to see only their cases.', mark: 5 },
        { text: 'Each group has its own band with a count. Click the band to fold it away.' },
        { text: 'Change Repair status in the row. Edits save by themselves after a moment.', mark: 6 },
        { text: 'Had a new accident? Press + Log accident and fill in the case.', mark: 1, button: '+ Log accident' },
      ],
    },
    {
      heading: 'Open a case and move it on',
      shot: {
        id: 'accidents-case',
        kind: 'desktop',
        alt: 'An accident case open in a side panel with days in workshop, case details, workshop and repair dates, and a Mark repair done button.',
        caption: 'The panel holds every field and the next step.',
        marks: [
          { n: 1, label: 'Next step button' },
          { n: 2, label: 'Progress and case details' },
        ],
      },
      steps: [
        { text: 'Click a plate. The case opens on the right with its group, claim type and CCE up top.' },
        { text: 'Progress shows days in workshop. Case, Workshop and repair and Billing and follow-up hold the rest.', mark: 2 },
        { text: 'Press Edit on a section to change its fields. Save or Cancel when you are done.', button: 'Edit' },
        { text: 'The main button depends on the stage. In the backlog it is Mark repair done.', mark: 1, button: 'Mark repair done' },
        { text: 'Later stages offer Mark billed → repair done, Close MX and Reopen case in the same place.', mark: 1 },
      ],
    },
  ],
  recipes: [
    {
      question: 'How do I log an accident?',
      steps: [
        'Press + Log accident.',
        'Fill in the vehicle plate and claim type. Add the accident date and a description.',
        'Save. The case starts in the backlog.',
      ],
    },
    {
      question: 'How do I mark a repair as done?',
      steps: [
        'Click the plate to open the case.',
        'Press Mark repair done.',
        'The case moves out of the backlog.',
      ],
      tip: 'You can also set Repair status to Repair done in the row.',
    },
    {
      question: 'How do I see only my cases?',
      steps: [
        'Open the CCE menu above the list.',
        'Pick your name.',
        'Press Clear filters to see everything again.',
      ],
    },
    {
      question: 'How do I bring a closed case back?',
      steps: [
        'Open the Repair done tab and click the plate.',
        'Press Reopen case.',
      ],
    },
  ],
  terms: [
    { term: 'Backlog', meaning: 'Live cases being arranged, repaired or billed.' },
    { term: 'Repair done', meaning: 'Repaired cases moving through claims and closing.' },
    { term: 'Own damage', meaning: 'A claim on our own insurance for damage to our car.' },
    { term: 'Third party', meaning: 'A claim involving another driver or their insurer.' },
    { term: 'Days in WS', meaning: 'Days the vehicle has been in the workshop.' },
    { term: 'MX', meaning: 'The maintenance system where the accident case is also kept and later closed.' },
  ],
  watchOut: [
    'Mark billed, Close MX and Reopen each need their own permission. A greyed button means your role cannot do it.',
    'Reopen case sends a closed case back to the backlog.',
    'Check the plate before you save a new accident. A wrong plate sends the case to the wrong vehicle.',
  ],
};
