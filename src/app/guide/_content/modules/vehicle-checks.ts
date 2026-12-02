import type { GuideModule } from '../types';

export const vehicleChecks: GuideModule = {
  slug: 'vehicle-checks',
  href: '/vehicle-checks',
  title: 'Vehicle Checks',
  group: 'fleet',
  purpose: 'Search the condition checks crews capture on vouchers: damage marks, readings and the signed record.',
  whoUsesIt: 'CCEs, customer service, the rental desk, traffic and recovery.',
  tour: [
    {
      heading: 'Find a check',
      shot: {
        id: 'vehicle-checks-list',
        kind: 'desktop',
        alt: 'The Vehicle Checks list with search filters and a table of check-outs, check-ins and checklists.',
        caption: 'Every check, newest first.',
        marks: [
          { n: 1, label: 'Plate search' },
          { n: 2, label: 'Check type chips' },
          { n: 3, label: 'New damage only' },
          { n: 4, label: 'Search button' },
          { n: 5, label: 'Damage summary' },
          { n: 6, label: 'Customer copy' },
        ],
      },
      steps: [
        { text: 'Type a plate or an agreement number. Add From and To dates if you need them.', mark: 1 },
        { text: 'Press Search, or press Enter.', mark: 4, button: 'Search' },
        { text: 'Pick Check-out, Check-in or Checklist to see one type. All shows every type.', mark: 2 },
        { text: 'Switch on New damage only to hide checks with nothing new marked.', mark: 3 },
        { text: 'The Damage column counts new marks, major first, and the marks that were already there.', mark: 5 },
        { text: 'Fuel · km compares a check-in with its check-out. Customer copy says Emailed or Not sent.', mark: 6 },
        { text: 'Press Clear filters to start again. Click any row to open the check.', button: 'Clear filters' },
      ],
    },
    {
      heading: 'Read one check',
      shot: {
        id: 'vehicle-checks-detail',
        kind: 'desktop',
        alt: 'A check open in a side panel showing a van diagram with numbered damage pins and a table of marks.',
        caption: 'The panel shows the drawing, the marks and the readings.',
        marks: [
          { n: 1, label: 'Locked, voucher and GPS' },
          { n: 2, label: 'Diagram views' },
          { n: 3, label: 'Marks table' },
          { n: 4, label: 'Readings' },
        ],
      },
      steps: [
        { text: 'The top shows the check type, plate, inspector and agreement. Locked means the record is final.', mark: 1 },
        { text: 'The voucher badge shows its number and whether it is signed. GPS opens the spot on a map.', mark: 1 },
        { text: 'Pick Top, Front, Rear, Left, Right or Interior to see the damage on that side.', mark: 2 },
        { text: 'The table lists each numbered pin: where, damage type, severity and status.', mark: 3 },
        { text: 'Status says New, Pre-existing or Resolved. New damage is what the crew found this time.', mark: 3 },
        { text: 'Readings compare odometer and fuel against the check-out. View baseline opens that earlier check.', mark: 4 },
        { text: 'Further down, Photos, signatures and the PDF are listed. Open PDF shows the signed voucher.', button: 'Open PDF' },
      ],
    },
  ],
  recipes: [
    {
      question: 'Did this car come back with new damage?',
      steps: [
        'Search the plate.',
        'Press Check-in.',
        'Look at the Damage column, or switch on New damage only.',
        'Click the row to see each new mark.',
      ],
    },
    {
      question: 'How do I compare a check-in with the check-out?',
      steps: [
        'Open the check-in.',
        'Read Readings: odometer, energy and the change.',
        'Press View baseline to open the check-out.',
      ],
    },
    {
      question: 'Was the customer sent a copy?',
      steps: [
        'Find the check.',
        'Read the Customer copy column: Emailed or Not sent.',
        'Open the check and look at Voucher to see who it went to.',
      ],
    },
    {
      question: 'How do I find every check for one rental?',
      steps: [
        'Type the agreement number in Agreement no.',
        'Press Search.',
        'You see the check-out and the check-in for that agreement.',
      ],
    },
    {
      question: 'How do I open a check from a vehicle’s history?',
      steps: [
        'Open Vehicle History and find the event under Vehicle checks.',
        'Press Open source.',
        'The check opens in this page’s side panel.',
      ],
    },
  ],
  terms: [
    { term: 'Check-out', meaning: 'The condition check when a vehicle leaves us.' },
    { term: 'Check-in', meaning: 'The condition check when a vehicle comes back.' },
    { term: 'Checklist', meaning: 'A condition check on a voucher that is neither a check-out nor a check-in.' },
    { term: 'Pre-existing', meaning: 'Damage that was already on the car before this check.' },
    { term: 'Locked', meaning: 'The check is final and can no longer be changed.' },
    { term: 'Device time', meaning: 'The time on the crew’s phone when the check was captured.' },
  ],
  watchOut: [
    'This page is for reading. You cannot edit a check here.',
    'The Captured column uses the phone’s clock. Photos show the time FleetOps received them.',
    'Checks appear once a crew captures the vehicle’s condition on a voucher.',
    'GPS can read denied or unavailable. That check has no map link.',
  ],
};
