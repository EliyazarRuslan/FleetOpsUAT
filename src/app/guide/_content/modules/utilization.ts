import type { GuideModule } from '../types';

export const utilization: GuideModule = {
  slug: 'utilization',
  href: '/utilization',
  title: 'Vehicle Utilization',
  group: 'fleet',
  purpose: 'Shows how much of the fleet is out earning, combining MX hire records with FleetOps replacement covers.',
  whoUsesIt: 'Managers and finance.',
  tour: [
    {
      heading: 'Read the headline numbers',
      shot: {
        id: 'utilization-overview',
        kind: 'desktop',
        alt: 'The Vehicle Utilization page with five headline figures, a conflicts banner and a stacked chart of subgroups.',
        caption: 'Five figures tell the story. The chart splits it by subgroup.',
        marks: [
          { n: 1, label: 'Product tabs' },
          { n: 2, label: 'Refresh' },
          { n: 3, label: 'MX hired out' },
          { n: 4, label: 'FleetOps adjustment' },
          { n: 5, label: 'Combined utilization' },
          { n: 6, label: 'Committed' },
          { n: 7, label: 'Conflicts banner' },
        ],
      },
      steps: [
        { text: 'Eligible fleet is every vehicle MX counts, apart from those in PDI, sold or decommissioned.' },
        { text: 'MX hired out counts vehicles on an active rental agreement in MX.', mark: 3 },
        { text: 'FleetOps adjustment adds vehicles MX shows as idle that FleetOps has out as a replacement or short-term rental.', mark: 4 },
        { text: 'Combined utilization is vehicles out by either measure, divided by the eligible fleet. Each vehicle counts once.', mark: 5 },
        { text: 'Committed counts reserved vehicles. They are held for a booking, not out, so they never count in the percentage.', mark: 6 },
        { text: 'Product tabs filter the figures by product.', mark: 1 },
        { text: 'Refresh reloads the figures. The line beside it says how fresh they are.', mark: 2, button: 'Refresh' },
      ],
    },
    {
      heading: 'Compare subgroups and trends',
      shot: {
        id: 'utilization-breakdown',
        kind: 'desktop',
        alt: 'A table of utilization by subgroup with MX and combined percentages, above a trend line.',
        caption: 'Utilization by subgroup, and how it moves over time.',
        marks: [
          { n: 1, label: 'Subgroup table' },
          { n: 2, label: 'Combined %' },
          { n: 3, label: 'FleetOps vehicles out' },
          { n: 4, label: 'Trend chart' },
        ],
      },
      steps: [
        { text: 'Each row is a subgroup. Fleet is its size. MX hired is how many MX shows out.', mark: 1 },
        { text: 'FO out is the FleetOps uplift: replacement and short-term vehicles added to MX.', mark: 3 },
        { text: 'MX % is MX alone. Combined % includes FleetOps. The gap between them is the uplift.', mark: 2 },
        { text: 'Committed is shown in its own column and is left out of both percentages.' },
        { text: 'The trend plots MX only against combined once a day, from a snapshot at 23:50.', mark: 4 },
        { text: 'A day with no snapshot is a gap in the line, not a drop to zero.', mark: 4 },
      ],
    },
    {
      heading: 'See exactly which vehicles make up the uplift',
      shot: {
        id: 'utilization-adjustments',
        kind: 'desktop',
        alt: 'A searchable list of FleetOps adjustment vehicles with category and the vehicle each one covers, above a list of reserved vehicles.',
        caption: 'The uplift, plate by plate.',
        marks: [
          { n: 1, label: 'Adjustments heading' },
          { n: 2, label: 'Search' },
          { n: 3, label: 'Category' },
          { n: 4, label: 'Covering' },
          { n: 5, label: 'Reserved vehicles' },
        ],
      },
      steps: [
        { text: 'FleetOps adjustments lists each vehicle behind the uplift, with the count in the heading.', mark: 1 },
        { text: 'Search by plate, subgroup or the vehicle it covers.', mark: 2 },
        { text: 'Category says Replacement or Short term.', mark: 3 },
        { text: 'Covering names the customer vehicle a replacement stands in for.', mark: 4 },
        { text: 'Reserved vehicles shows cars held for a booking. They are not out yet.', mark: 5 },
        { text: 'Click a column heading to sort the list.' },
      ],
    },
  ],
  recipes: [
    {
      question: 'What is our utilization today?',
      steps: [
        'Open Vehicle Utilization.',
        'Read Combined utilization. It includes FleetOps replacements and short-term rentals.',
        'Read MX hired out beside it to see the figure without FleetOps.',
      ],
    },
    {
      question: 'Which subgroup is lagging?',
      steps: [
        'Scroll to Utilization by subgroup.',
        'Compare the Combined % column.',
        'Use the product tabs to look at one product only.',
      ],
    },
    {
      question: 'Why does the combined figure beat the MX figure?',
      steps: [
        'Read FleetOps adjustment. It is the number of extra vehicles FleetOps has out.',
        'Scroll to FleetOps adjustments to see each plate and what it covers.',
      ],
      tip: 'MX shows a replacement car as idle. FleetOps knows it is out with a customer.',
    },
    {
      question: 'Two systems disagree about a vehicle. What do I do?',
      steps: [
        'Open the conflicts banner and press Show conflicts.',
        'Compare MX status with FleetOps status for each plate.',
        'Ask the team that owns the record to correct it.',
      ],
      tip: 'A conflict is still counted once, so the percentage is not inflated.',
    },
    {
      question: 'Is this view live?',
      steps: [
        'Read the line beside Refresh. It says Live from MX mirror or Nightly mirror, with a time.',
        'Press Refresh to reload.',
      ],
      tip: 'On the nightly mirror a Degraded source banner appears and the product filter is off.',
    },
  ],
  terms: [
    { term: 'MX hired', meaning: 'Vehicles on an active rental agreement in MX.' },
    { term: 'FO out', meaning: 'FleetOps vehicles out as a replacement or short-term rental that MX does not show as hired.' },
    { term: 'Utilized', meaning: 'Hired in MX, or out as a FleetOps replacement or short-term rental. Counted once.' },
    { term: 'Committed', meaning: 'Reserved for a replacement or short-term booking. Held, not out, and not in the percentage.' },
    { term: 'Subgroup', meaning: 'A slice of the fleet, such as a vehicle class. Each has its own rates.' },
    { term: 'Conflict', meaning: 'MX shows a vehicle hired while FleetOps shows it out as well.' },
  ],
  watchOut: [
    'Committed vehicles are never in the utilization percentage, even though they are held.',
    'A red banner can list FleetOps replacement plates that are not in the MX eligible fleet. They are left out of every count, so fix the plate or the MX record.',
    'The 30 and 90 day trend buttons appear only once there is more than 30 days of history.',
    'On the nightly mirror, subgroups fall back to vehicle type and the trend does not record that day.',
  ],
};
