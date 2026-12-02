import type { GuideModule } from '../types';

export const replacements: GuideModule = {
  slug: 'replacements',
  href: '/replacements',
  title: 'Replacements',
  group: 'fleet',
  purpose: 'Tracks the cars we lend out as replacements and every register of cars that are free, held or on rental.',
  whoUsesIt: 'The rental desk, customer service and managers.',
  tour: [
    {
      heading: 'Read the replacement pool',
      shot: {
        id: 'replacements-pool',
        kind: 'desktop',
        alt: 'The Replacements page on the Replacement pool tab, with status cards, filters and vehicles grouped by category.',
        caption: 'Replacement pool: the cars we can lend, grouped by category.',
        marks: [
          { n: 1, label: 'Tabs' },
          { n: 2, label: 'Search across every tab' },
          { n: 3, label: 'Status card that filters' },
          { n: 4, label: 'Ready to return filter' },
          { n: 5, label: 'Add a pool vehicle' },
          { n: 6, label: 'Table or Board view' },
          { n: 7, label: 'Plate opens the vehicle' },
        ],
      },
      steps: [
        { text: 'The Replacement pool tab lists the cars we keep to lend. The other tabs are registers for cars in other states.', mark: 1 },
        { text: 'Each card counts vehicles by status. Press one, such as Replacement out, to filter the list.', mark: 3, button: 'Replacement out' },
        { text: 'Click a plate to open the car. Rows sit in bands, and Replacement for names the vehicle it covers. Days out turns red after 30 days.', mark: 7 },
        { text: 'Press Ready to return to see cars with a ready-to-return date, including future dates.', mark: 4, button: 'Ready to return' },
        { text: 'The search box looks in every tab at once. Type a plate, model or customer.', mark: 2 },
        { text: 'Switch between Table and Board to read the same cars as lanes by status.', mark: 6, button: 'Board' },
        { text: 'Add a car to the pool.', mark: 5, button: '+ New vehicle' },
      ],
    },
    {
      heading: 'Swap, move or flag a vehicle',
      shot: {
        id: 'replacements-detail',
        kind: 'desktop',
        alt: 'A replacement pool vehicle open in a side panel, with Standby, Move to and Swap replacement controls.',
        caption: 'The vehicle panel holds the details and the actions.',
        marks: [
          { n: 1, label: 'Swap replacement' },
          { n: 2, label: 'Move to another tab' },
          { n: 3, label: 'Add to the Standby list' },
          { n: 4, label: 'Replacement history chip' },
        ],
      },
      steps: [
        { text: 'Click a plate. The panel shows remarks, dates, mileage, customer and the replacement details.' },
        { text: 'A chip such as 2nd replacement means the customer’s own car has had more than one cover.', mark: 4 },
        { text: 'Swap replacement picks a different car to cover the same customer vehicle. The old cover is released.', mark: 1, button: 'Swap replacement' },
        { text: 'Move to… sends the car to another tab. You confirm first, and it leaves this tab.', mark: 2, button: 'Move to…' },
        { text: 'Standby… adds the car to the Standby list under a category. The car stays where it is.', mark: 3, button: 'Standby…' },
        { text: 'Edit boxes such as Remarks or Date out. Press Save in the bar that appears.', button: 'Save' },
      ],
    },
    {
      heading: 'Find a car in any register',
      shot: {
        id: 'replacements-available',
        kind: 'desktop',
        alt: 'The Available / ST / TD / Workshop tab with a plate typed in the search box and a Found in strip showing three tabs.',
        caption: 'Typing a plate shows every tab that holds it.',
        marks: [
          { n: 1, label: 'Register tabs' },
          { n: 2, label: 'Search box' },
          { n: 3, label: 'Found in chip' },
          { n: 4, label: 'Status filter' },
          { n: 5, label: 'Category filter' },
          { n: 6, label: 'Add a vehicle' },
        ],
      },
      steps: [
        { text: 'Close rental, Available / ST / TD / Workshop, LOUST and Long term are separate registers.', mark: 1 },
        { text: 'Type a plate. The open tab filters to match.', mark: 2 },
        { text: 'Found in lists every tab that holds a matching plate. Press a chip to jump there.', mark: 3 },
        { text: 'The status menu narrows a register to one status, such as Workshop.', mark: 4 },
        { text: 'The category menu narrows it to one band. Clear filters resets both.', mark: 5 },
        { text: '+ New vehicle adds a car to the register you are on.', mark: 6, button: '+ New vehicle' },
        { text: 'The Standby tab is a shared list. Clear list empties it, and cars stay in their own tabs.' },
      ],
    },
  ],
  recipes: [
    {
      question: 'Where is this car right now?',
      steps: [
        'Type at least two characters of the plate in the search box.',
        'Read the Found in strip. It names each tab holding the car and its status.',
        'Press a chip to open that tab.',
      ],
    },
    {
      question: 'How do I swap a replacement?',
      steps: [
        'Open the cover car in the Replacement pool.',
        'Press Swap replacement.',
        'Pick the new cover for the customer’s vehicle.',
        'Choose where the old car goes. The default is Workshop.',
        'The old cover is released automatically.',
      ],
      tip: 'Swap replacement is greyed out unless your role may assign replacements.',
    },
    {
      question: 'A replacement has come back. How do I release it?',
      steps: [
        'Open the cover car and find Currently covering.',
        'Choose where the car goes when it is free: Available, Workshop or Pending QC.',
        'Press Release next to the customer vehicle.',
      ],
      tip: 'A car covering several customer vehicles is only freed when the last one is released.',
    },
    {
      question: 'How do I move a car to another register?',
      steps: [
        'Open the car and use Move to….',
        'Pick the destination, for example Close rental or Long term.',
        'Press Move vehicle to confirm.',
      ],
      tip: 'A car that is covering a customer vehicle cannot move. Release it first.',
    },
    {
      question: 'How do I build today’s standby list?',
      steps: [
        'On any pool or register row, open Standby… and pick a category.',
        'Open the Standby tab to see the list in category bands.',
        'Press Clear list when you want to start fresh.',
      ],
    },
    {
      question: 'Which cars are due back soon?',
      steps: [
        'Open the Replacement pool tab.',
        'Press Ready to return.',
        'Read the Ready to return column. Future dates are included.',
      ],
      tip: 'This is a list of recorded dates. It is not an overdue list.',
    },
  ],
  terms: [
    { term: 'Replacement for', meaning: 'The customer vehicle that a pool car is covering.' },
    { term: 'Cover', meaning: 'A pool car lent to a customer while their own vehicle is off the road.' },
    { term: 'Days out', meaning: 'How many days a car has been out, counted from its Date out.' },
    { term: 'Reserved for replacement', meaning: 'Held in advance for a replacement booking. It is not out yet.' },
    { term: 'Pending QC', meaning: 'Waiting for a quality check before it can go out again.' },
    { term: 'Standby', meaning: 'A shared shortlist of cars kept ready. Cars stay in their own tab.' },
  ],
  watchOut: [
    'Move to… takes the car out of the tab you are on. Check the destination before you confirm.',
    'If a banner says Assigning replacement for a plate, tick a vehicle row to assign it, or press Cancel.',
    'While you are assigning a replacement, the page switches to Table view.',
    'Reordering or collapsing category bands only changes your own view.',
  ],
};
