import type { GuideModule } from '../types';

export const BREAKDOWN_ROSTER: GuideModule = {
  slug: 'breakdown-roster',
  href: '/breakdown-roster',
  title: 'Breakdown Roster',
  group: 'team',
  purpose: 'Plans who is on breakdown duty each day, sets the duty allowance rates and works out the monthly payout.',
  whoUsesIt: 'Managers, CCEs and customer service who plan the SRT duty rota. The recovery team can view it.',
  tour: [
    {
      heading: 'The roster',
      shot: {
        id: 'breakdown-roster-grid',
        kind: 'desktop',
        alt: 'The Roster tab showing one row per date with Main, Standby 2 and Standby 3 for December.',
        caption: 'Duty weeks run Wednesday to Tuesday. Today has a gold bar on its left.',
        marks: [
          { n: 1, label: 'Rates tab' },
          { n: 2, label: 'Month picker' },
          { n: 3, label: 'Generate month' },
          { n: 4, label: 'Edit roster' },
          { n: 5, label: 'Today' },
          { n: 6, label: 'Standby 2 column' },
        ],
      },
      steps: [
        { text: 'Use the tabs to move between Roster, Rates and Payout.', mark: 1 },
        { text: 'Pick the month with the arrows or the month box.', mark: 2 },
        { text: 'Each row is a date. Main, Standby 2 and Standby 3 show who is on duty.', mark: 6 },
        { text: 'Weekends are tinted. Public holidays carry a PH badge.' },
        { text: 'Fill the whole month from a rotation.', mark: 3, button: 'Generate month' },
        { text: 'Change individual days by hand, then save.', mark: 4, button: 'Edit roster' },
        { text: 'The row with the gold bar is today.', mark: 5 },
      ],
    },
    {
      heading: 'Rates',
      shot: {
        id: 'breakdown-roster-rates',
        kind: 'desktop',
        alt: 'The Rates tab with one card per slot listing amounts by day type and effective dates.',
        caption: 'Amounts shown are examples. Your rate card has the real figures.',
        marks: [
          { n: 1, label: 'Main rates' },
          { n: 2, label: 'Day type column' },
          { n: 3, label: 'Per-person rate' },
          { n: 4, label: 'Edit rates' },
        ],
      },
      steps: [
        { text: 'There is one card for each slot: Main, Standby 2 and Standby 3.', mark: 1 },
        { text: 'Each rate is per duty day and depends on the day type: Mon–Fri, Sat, or Sun / PH.', mark: 2 },
        { text: 'The rate in force is the one whose dates cover that day.' },
        { text: 'A rate with a name overrides the general rate for that person only.', mark: 3 },
        { text: 'Change the rate card, then save it.', mark: 4, button: 'Edit rates' },
      ],
    },
    {
      heading: 'Payout',
      shot: {
        id: 'breakdown-roster-payout',
        kind: 'desktop',
        alt: 'The Payout tab with one row per SRT showing days and amounts by slot, adjustments and total.',
        caption: 'The current month is marked Projected until it ends.',
        marks: [
          { n: 1, label: 'Month picker' },
          { n: 2, label: '+ Adjustment' },
          { n: 3, label: 'Total column' },
          { n: 4, label: 'Adjustments list' },
          { n: 5, label: 'Export' },
        ],
      },
      steps: [
        { text: 'Pick the month you want to pay.', mark: 1 },
        { text: 'Each person has days and an amount for every slot and day type.' },
        { text: 'Total is the duty amount plus any adjustments.', mark: 3 },
        { text: 'Add a one-off correction with a reason.', mark: 2, button: '+ Adjustment' },
        { text: 'Adjustments for the month are listed here. Use the cross to delete one.', mark: 4 },
        { text: 'Download the payout workbook.', mark: 5, button: 'Export' },
      ],
    },
  ],
  recipes: [
    {
      question: 'How do I set up next month’s roster?',
      steps: [
        'Go to the Roster tab and pick next month.',
        'Click Copy rotation from previous month to continue last month’s order.',
        'Or click Generate month, pick the Wednesday and who holds each slot, then confirm.',
        'Check the grid, then use Edit roster for any swaps.',
      ],
      tip: 'Leave Overwrite existing edits off to keep hand-made entries and fill only empty dates.',
    },
    {
      question: 'How do I swap two people on one day?',
      steps: [
        'Click Edit roster.',
        'Change the person in the Main, Standby 2 or Standby 3 box for that date.',
        'Add a note in Remarks if you like.',
        'Click Save changes.',
      ],
    },
    {
      question: 'How do I correct someone’s payout?',
      steps: [
        'Open the Payout tab and pick the month.',
        'Click + Adjustment.',
        'Pick the person, enter the amount in SGD and write the reason.',
        'Click Add adjustment. Use a minus sign for a deduction.',
      ],
    },
    {
      question: 'How do I change a duty rate from a certain date?',
      steps: [
        'Open the Rates tab and click Edit rates.',
        'Add the new rate with its effective date.',
        'Click Save rate card.',
      ],
    },
  ],
  terms: [
    { term: 'Main', meaning: 'The No. 1 SRT on duty that day.' },
    { term: 'Standby 2 / Standby 3', meaning: 'The back-up SRTs, in order. Standby 3 is off on Saturday and Sunday.' },
    { term: 'Duty week', meaning: 'Wednesday to Tuesday. The rotation moves on each Wednesday.' },
    { term: 'Day type', meaning: 'Mon–Fri, Sat, or Sun / PH. Each pays a different rate.' },
    { term: 'Projected', meaning: 'Includes days not yet worked. The figure is final once the month ends.' },
    { term: 'Adjustment', meaning: 'A one-off plus or minus amount added to a person’s payout, with a reason.' },
  ],
  watchOut: [
    'One person can hold only one slot a day. Save changes stays off until you fix a double booking.',
    'Dates with no roster row are not paid. The Payout tab warns you; fill them on the Roster tab.',
    'Switching tab or month with unsaved edits asks you to confirm first.',
    'You only see the buttons your role allows. Without edit rights the grid is marked View only.',
  ],
};
