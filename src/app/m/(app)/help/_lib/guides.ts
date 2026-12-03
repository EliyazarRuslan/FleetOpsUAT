/**
 * Words for the CCR guides. Button names are copied from the app's own
 * labels (assignments/detailing/_lib/nextAction.ts, FooterActionButtons,
 * voucher-forms, statusLanguage) — when a label changes there, change it here.
 */

export interface GuideStep {
  title: string;
  /** One or two short sentences. */
  text: string;
  /** The exact button the CCR taps, shown as a chip. */
  tap?: string;
  /** Small print under the step. */
  tip?: string;
}

export interface GuideSection {
  heading: string;
  steps: GuideStep[];
}

export const JOB_GUIDE: GuideSection[] = [
  {
    heading: 'Before you go',
    steps: [
      { title: 'Open your job', text: 'Tap Jobs at the bottom. Your jobs are under “Next up”. Tap the plate number to open the job.' },
      { title: 'Leaving for an Early Job?', text: 'Tap Depart the moment you set off. It opens at the job’s set time.', tap: 'Depart', tip: 'Only on Early Jobs.' },
    ],
  },
  {
    heading: 'At the vehicle',
    steps: [
      {
        title: 'Start the job',
        text: 'Pick the car you are with, then fill in the three checks: Mileage, Fuel level (Battery level for an EV) and a Dashboard photo.',
        tap: 'Start Job',
        tip: 'The odometer and fuel gauge must be readable in the photo.',
      },
      {
        title: 'Check the car’s condition',
        text: 'Walk around the car. Mark any scratch or dent on the drawing, or confirm there is none.',
        tap: 'Mark damage',
        tip: 'Clean car? Tap “No new damage”.',
      },
      {
        title: 'Hand over the replacement (if any)',
        text: 'Read the replacement car’s mileage and fuel, take the dashboard photo, then confirm.',
        tap: 'Confirm handover',
      },
    ],
  },
  {
    heading: 'Voucher & customer',
    steps: [
      {
        title: 'Mark the car, then sign',
        text: 'Tap Open voucher. Mark Customer car · In, and Replacement · Out if you hand one over. The customer signs.',
        tap: 'Open voucher',
        tip: 'Collected stays locked until it is signed. The button tells you what is missing.',
      },
      {
        title: 'Let the customer sign',
        text: 'Type the customer’s full name, let them sign in the box, then confirm.',
        tap: 'Confirm signature',
      },
      {
        title: 'Customer not there?',
        text: 'Tick Customer not present on the signature card. The name fills in with your name. Then you sign.',
        tap: 'Customer not present',
      },
      { title: 'Collect the customer’s car', text: 'Signed? When you drive off with the customer’s car, mark it collected.', tap: 'Collected', tip: 'Rental job? Open rental must be signed before Delivered. Close rental is signed before Collected on the Close Rental visit. On an Open-Close trip, sign both before Delivered.' },
      {
        title: 'Send them their copy',
        text: 'After signing, send the PDF by Email or WhatsApp. If they don’t want it, tap Skip and choose why.',
        tap: 'Email',
      },
    ],
  },
  {
    heading: 'Finish',
    steps: [
      { title: 'Finish your part', text: 'Done at the workshop? Mark your visit as done — the job stays open for the next step.', tap: 'Completed Job' },
      {
        title: 'Return the car',
        text: 'Back with the customer? On the voucher, mark Customer car · Out and Replacement · In, and sign. Then press Return.',
        tap: 'Return',
        tip: 'The replacement can stay with the customer — choose “Replacement stays with customer”. Then it needs no Replacement · In.',
      },
      {
        title: 'Replacement not there?',
        text: 'At the Return check, tap Replacement not available – Back-To-Back job. Pick the customer’s other car, then a reason. Add a remark or photo if you like.',
        tap: 'Replacement not available – Back-To-Back job',
        tip: 'Needs signal. Confirm to hand over the repaired car and collect the other one. The replacement stays with the company until rescheduled. No car in the list? It says “No vehicle available for Back-To-Back”. Use the usual options.',
      },
      {
        title: 'Now check the other car',
        text: 'Open the other car’s job from your jobs. On its voucher, mark Customer car · In and sign.',
        tap: 'Open voucher',
        tip: 'The repaired car’s job can only be submitted once this check is signed.',
      },
      { title: 'Submit the job', text: 'Submit Job checks every voucher stage is signed. Then the job moves to Completed jobs.', tap: 'Submit Job', tip: 'Locked? A voucher stage may be unsigned, or the office still has to flag Ready To Return. Tap Open voucher, or Mark vehicle condition if there is no voucher yet.' },
    ],
  },
];

export const JOB_GUIDE_TIPS: GuideStep[] = [
  { title: 'No signal? Keep going.', text: 'Everything saves on your phone and sends by itself when you are back online. “Saved on this phone” means it is safe.' },
  { title: 'Something stuck?', text: 'Open More → Sync to see what is waiting and tap Retry now.' },
  { title: 'Signed with no signal?', text: 'Your signature saves on this phone and counts. Submit Job then waits on Sync until the signature syncs. If it is set aside, tap Retry now.' },
  { title: 'Same trip jobs pay once.', text: 'When the office links jobs that are one trip, the first visit pays and the others show $0.' },
  { title: 'Job didn’t happen?', text: 'Use Failed Job and give the reason, so the office can re-plan it.' },
];

export type InstallPlatform = 'ios' | 'android';

export const INSTALL_STEPS: Record<InstallPlatform, GuideStep[]> = {
  ios: [
    { title: 'Open FleetOps in Safari', text: 'It must be Safari — other browsers on iPhone can’t add apps with alerts.' },
    { title: 'Tap the Share button', text: 'The square with an arrow pointing up, at the bottom of the screen (top right on iPad).', tap: 'Share' },
    { title: 'Tap “Add to Home Screen”', text: 'Scroll down the list if you don’t see it straight away.', tap: 'Add to Home Screen' },
    { title: 'Tap “Add”', text: 'A gold FleetOps bell icon appears on your Home Screen.', tap: 'Add' },
    { title: 'Open FleetOps from the new icon', text: 'Sign in once. From now on, always open FleetOps from this icon.' },
  ],
  android: [
    { title: 'Open FleetOps in Chrome', text: 'Use the Chrome browser on your phone.' },
    { title: 'Tap the ⋮ menu', text: 'The three dots at the top right of Chrome.', tap: '⋮' },
    { title: 'Tap “Add to Home screen” or “Install app”', text: 'Then tap Install (or Add) to confirm.', tap: 'Install' },
    { title: 'Open FleetOps from the new icon', text: 'A gold FleetOps bell icon appears on your Home screen. Always open FleetOps from it.' },
  ],
};

export const ALERT_STEPS: GuideStep[] = [
  { title: 'Tap the bell', text: 'At the top of the Jobs screen.', tap: '🔔' },
  { title: 'Turn on job alerts', text: 'Your phone asks for permission — tap Allow.', tap: 'Turn on job alerts' },
  { title: 'Watch for the test alert', text: 'A “You’re all set” alert arrives within seconds. From now on, every job assigned to you pings this phone.' },
];
