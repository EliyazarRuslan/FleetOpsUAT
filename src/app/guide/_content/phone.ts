import type { GuideRecipe, GuideTourSection } from './types';

/** Built-in guides inside the phone app (src/app/m/(app)/help). Linked, not copied. */
export const PHONE_HELP_LINKS = [
  { href: '/m/help', label: 'Help & guides', note: 'All the CCR guides in one place.' },
  { href: '/m/help/job', label: 'Working a job', note: 'Step by step, from Start to Submit Job.' },
  { href: '/m/help/install', label: 'Install and job alerts', note: 'Add FleetOps to your Home Screen and turn on alerts.' },
] as const;

export const PHONE_TOUR: GuideTourSection[] = [
  {
    heading: 'Find your job',
    shot: {
      id: 'phone-jobs',
      kind: 'phone',
      alt: 'FleetOps phone app Jobs screen with a started visit at the top and other jobs below',
      caption: 'The Jobs screen: the visit you started comes first.',
      marks: [
        { n: 1, label: 'Notifications bell' },
        { n: 2, label: 'Refresh' },
        { n: 3, label: 'Continue your visit heading' },
        { n: 4, label: 'Continue visit button' },
        { n: 5, label: 'Other jobs list' },
      ],
    },
    steps: [
      { text: 'Open Jobs at the bottom. Your jobs for today are listed here. Tap a plate number to open its job.' },
      { text: 'A visit you already started sits at the top.', mark: 3, button: 'Continue your visit' },
      { text: 'Tap Continue visit to pick up where you stopped.', mark: 4, button: 'Continue visit' },
      { text: 'No visit started? The earliest job shows as Next up. Other jobs follow.', mark: 5 },
      { text: 'Pull fresh jobs with the refresh button.', mark: 2 },
      { text: 'The bell shows new alerts. Tap it any time.', mark: 1 },
    ],
  },
  {
    heading: 'Work the job',
    shot: {
      id: 'phone-job',
      kind: 'phone',
      alt: 'FleetOps phone app detailing job with progress steps and the Collected button at the bottom',
      caption: 'A job: the big button at the bottom is always your next step.',
      marks: [
        { n: 1, label: 'Job details' },
        { n: 2, label: 'Visit progress' },
        { n: 3, label: 'Next step button' },
        { n: 4, label: 'Save button' },
        { n: 5, label: 'Completed Job button' },
      ],
    },
    steps: [
      { text: 'Tap Job details for the job numbers.', mark: 1, button: 'Job details' },
      { text: 'The bar shows where you are: Start, Collect, Mark visit done.', mark: 2 },
      { text: 'Tap the gold button for your next step. Here it is Collected. It unlocks once the voucher is signed.', mark: 3, button: 'Collected' },
      { text: 'Not finished? Save keeps what you typed.', mark: 4, button: 'Save' },
      { text: 'Done with your part? Mark your visit as done.', mark: 5, button: 'Completed Job' },
    ],
  },
  {
    heading: 'Get the signature',
    shot: {
      id: 'phone-voucher',
      kind: 'phone',
      alt: 'FleetOps phone app voucher with the customer name typed and a signature drawn',
      caption: 'The voucher: type the name, sign in the box, confirm.',
      marks: [
        { n: 1, label: 'Name in full' },
        { n: 2, label: 'Signature pad' },
        { n: 3, label: 'Confirm signature' },
        { n: 4, label: 'Preview PDF' },
      ],
    },
    steps: [
      { text: 'From the job, tap Open voucher. Mark the car (and the replacement) first: Customer car · In at collection, Customer car · Out at return.' },
      { text: 'Type the customer\'s full name.', mark: 1, button: 'Name in full' },
      { text: 'Hand over the phone. The customer signs in the box. Undo or Clear to retry.', mark: 2 },
      { text: 'Want to see the paper first? Tap Preview PDF.', mark: 4, button: 'Preview PDF' },
      { text: 'Tap Confirm signature. The signature is final.', mark: 3, button: 'Confirm signature' },
      { text: 'Customer not there? Tick Customer not present, then sign yourself.' },
      { text: 'Now press Collected or Return. A locked button says what is missing, with an Open voucher link.' },
      { text: 'Then send the customer their copy by Email or WhatsApp.' },
    ],
  },
  {
    heading: 'Turn on job alerts',
    shot: {
      id: 'phone-bell',
      kind: 'phone',
      alt: 'FleetOps phone app notifications sheet with the Turn on job alerts button and recent alerts',
      caption: 'The bell sheet: one switch, then your latest alerts.',
      marks: [
        { n: 1, label: 'Job alerts switch' },
        { n: 2, label: 'Latest alerts' },
        { n: 3, label: 'Help & guides link' },
      ],
    },
    steps: [
      { text: 'Tap the bell at the top of the Jobs screen.' },
      { text: 'Tap Turn on job alerts and allow notifications when the phone asks.', mark: 1, button: 'Turn on job alerts' },
      { text: 'A test alert arrives within seconds. From then on, new jobs ping this phone.' },
      { text: 'Tap an alert to open its job. Mark all read clears the dots.', mark: 2, button: 'Mark all read' },
      { text: 'On an iPhone, add FleetOps to your Home Screen first. The guide shows how.', mark: 3, button: 'Help & guides' },
    ],
  },
];

export const PHONE_RECIPES: GuideRecipe[] = [
  {
    question: 'How do I put FleetOps on my phone?',
    steps: ['Open the install guide from Help & guides.', 'Follow the iPhone or Android steps.', 'Always open FleetOps from the new icon.'],
    tip: 'iPhone alerts only work from the Home Screen icon.',
  },
  {
    question: 'How do I get job alerts?',
    steps: ['Tap the bell on the Jobs screen.', 'Tap Turn on job alerts.', 'Allow notifications when asked.'],
    tip: 'If you tapped Don\'t allow before, change it in your phone\'s settings, then tap the bell again.',
  },
  {
    question: 'How do I get the customer to sign?',
    steps: ['Open the job and tap Open voucher.', 'Mark the car and fill in the checks.', 'Type the customer\'s name and let them sign.', 'Tap Confirm signature.', 'Now press Collected or Return.'],
    tip: 'Customer not there? Tick Customer not present, then sign yourself.',
  },
  {
    question: 'Replacement not there?',
    steps: [
      'At the Return check, tap Replacement not available – Back-To-Back job.',
      'Pick the customer\'s other car and a reason, then confirm.',
      'Open the other car\'s job. Mark Customer car · In on its voucher and sign.',
      'Now submit the repaired car\'s job.',
    ],
    tip: 'Needs signal. No car in the list? Use the usual options instead.',
  },
  {
    question: 'What if I have no signal?',
    steps: ['Keep working. Everything saves on your phone.', 'It sends by itself when you are back online.', 'Open More, then Sync, to see what is waiting.'],
    tip: '"Saved on this phone" means it is safe.',
  },
  {
    question: 'Where are my finished jobs?',
    steps: ['Tap More at the bottom right.', 'Choose Completed jobs.'],
  },
];
