import type { GuideModule } from '../types';

export const commandCenter: GuideModule = {
  slug: 'command-center',
  href: '/command-center',
  title: 'Command Center',
  group: 'today',
  purpose: 'The daily board where every job is booked into a time slot, handed to a CCR and followed until the car is back.',
  whoUsesIt: 'CCEs, Traffic and the rental desk.',
  tour: [
    {
      heading: 'Read the board',
      shot: {
        id: 'command-center-board',
        kind: 'desktop',
        alt: 'The Command Center board for one day, with the date picker, summary tiles, the Early jobs card, the search box and the first time slot.',
        caption: 'One board per day: tiles on top, slots below.',
        marks: [
          { n: 1, label: 'Date picker' },
          { n: 2, label: 'Summary tiles' },
          { n: 3, label: 'Early jobs card' },
          { n: 4, label: 'Search box' },
          { n: 5, label: 'Table, Board and Calendar switch' },
        ],
      },
      steps: [
        { text: 'Pick the day at the top. Use the arrows to step a day, or press Today to come back.', mark: 1, button: 'Today' },
        { text: 'Each slot tile shows booked over capacity, such as 7/9. The line under it says how many slots are free.', mark: 2 },
        { text: 'Click a tile to show only that part of the board. Click it again, or Total jobs, to see everything.', mark: 2 },
        { text: 'Ready to return, Wait list and Open rental are tiles too. Open breakdowns counts cases from all dates.', mark: 2 },
        { text: 'Early jobs lists jobs with a Job Time up to 09:15. It only shows for Traffic, who can Untag or Restore the SGD 25.', mark: 3 },
        { text: 'Type a plate, company or driver in the search box. A strip below lists matches on all days. Click one to jump there.', mark: 4 },
        { text: 'Switch between Table, Board and Calendar. Table is where you do most of the work.', mark: 5, button: 'Table' },
      ],
    },
    {
      heading: 'Open a job and act on it',
      shot: {
        id: 'command-center-job',
        kind: 'desktop',
        alt: 'A job row opened on the Command Center, showing the reschedule controls, the status menu and two workshop rows, one already assigned to a CCR.',
        caption: 'Click a row to open the job underneath it.',
        marks: [
          { n: 1, label: 'Reschedule' },
          { n: 2, label: 'Assign a replacement vehicle' },
          { n: 3, label: 'CCR already assigned' },
          { n: 4, label: 'Assign to CCR' },
          { n: 5, label: 'Ready to return' },
          { n: 6, label: 'Failed tick box' },
          { n: 7, label: 'Job status' },
        ],
      },
      steps: [
        { text: 'Click any row to open the job. Click the row again to close it.' },
        { text: 'To move the job, pick a new date and slot, then press Reschedule. Nothing moves until you press it.', mark: 1, button: 'Reschedule' },
        { text: 'Does the customer need a car? Press Needed in the Repl. vehicle column, or choose Not needed from the menu beside it. Answer this first.' },
        { text: 'If you chose Needed, press Assign. Pick a car from the list. It is reserved for the job.', mark: 2, button: 'Assign' },
        { text: 'Assigning reserves the car for this job. To release it, choose Remove replacement from the ⋮ menu.', mark: 2 },
        { text: 'Each workshop row is one visit. Press Assign to CCR, pick the name and send. The row then shows the CCR in gold.', mark: 4, button: 'Assign to CCR' },
        { text: 'The CCR button stays grey until the replacement question is settled. Hover over it to see why.', mark: 4 },
        { text: 'To change the CCR, click the gold name. The cross left of the name clears it.', mark: 3 },
        { text: 'Press Ready to return when the workshop has finished. A Returning of Vehicle row is added for the collect-back.', mark: 5, button: 'Ready to return' },
        { text: 'Tick Failed if the CCR cannot do the visit. You must give a reason. Only a row with a CCR can fail.', mark: 6, button: 'Failed' },
        { text: 'Use the status menu to set Pending, In progress, Workshop, Completed and more. Cancel job is in the ⋮ menu.', mark: 7 },
      ],
    },
    {
      heading: 'Wait list and Ready to return',
      shot: {
        id: 'command-center-waitlist',
        kind: 'desktop',
        alt: 'The Ready to return vehicles table above the Wait list, which has age filters and a Promote button on every row.',
        caption: 'Further down the page: returns first, then the Wait list.',
        marks: [
          { n: 1, label: 'Reopen' },
          { n: 2, label: 'Days since ready' },
          { n: 3, label: 'Wait list age filters' },
          { n: 4, label: 'Promote' },
        ],
      },
      steps: [
        { text: 'Scroll down, or click the Ready to return tile. This table lists cars waiting to go back to the customer.' },
        { text: 'The Day badge counts days since the car was ready. It turns red from day 4.', mark: 2 },
        { text: 'Assign a CCR on the Returning of Vehicle row to send the car back. Open the row to do it.' },
        { text: 'Press Reopen if the job was marked ready by mistake. It goes back to Pending on its slot.', mark: 1, button: 'Reopen' },
        { text: 'The Wait list holds jobs with no slot yet. Use the age chips to find the ones waiting longest.', mark: 3 },
        { text: 'Press Promote, then pick Today, Tomorrow or another date, and a slot with seats left.', mark: 4, button: 'Promote' },
        { text: 'Cancel and remove, in the ⋮ menu, takes a job off the Wait list. Cancelled jobs can be reopened.', mark: 4 },
      ],
    },
  ],
  recipes: [
    {
      question: 'How do I move a job to another day?',
      steps: [
        'Click the job row to open it.',
        'Pick the new date and the slot in the top right of the job.',
        'Press Reschedule.',
      ],
      tip: 'When a slot is full or past its cut-off, the system moves the job to the Wait list for you. Promote it later.',
    },
    {
      question: 'How do I give a job to a CCR?',
      steps: [
        'Answer the replacement question first: press Needed, or choose Not needed from the menu.',
        'If Needed, press Assign and pick a car.',
        'Open the job and press Assign to CCR on the workshop row.',
        'Pick the CCR name and press Send via WhatsApp.',
      ],
    },
    {
      question: 'How do I put a customer in a replacement car?',
      steps: [
        'In the Repl. vehicle column, press Needed.',
        'Press Assign and choose a source tab, such as Replacement Pool.',
        'Pick a reason, then press Assign beside the car.',
      ],
      tip: 'Assigning reserves the car for this job. Remove replacement releases it.',
    },
    {
      question: 'How do I bring a Wait list job onto the board?',
      steps: [
        'Scroll to the Wait list.',
        'Press Promote on the job.',
        'Choose the date and a slot that still has seats, then press Promote.',
      ],
    },
    {
      question: 'How do I see jobs where the replacement was not there?',
      steps: [
        'Press the Back-To-Back open chip on the board.',
        'The list shows every Back-To-Back that is still open.',
        'Click a row to open the job and its Back-To-Back panel.',
      ],
      tip: 'The chip appears only once the office has switched Back-To-Back on.',
    },
    {
      question: 'How do I close or undo a Back-To-Back?',
      steps: [
        'Open the job and find its Back-To-Back panel.',
        'Replacement collected on its own? Press A collected separately.',
        'Done by mistake? Press Undo.',
      ],
      tip: 'Undo only works before the other car\'s job is worked on. It closes by itself when that car goes back and the replacement is collected.',
    },
    {
      question: 'How do I link jobs that are one trip?',
      steps: [
        'Open the job and find the Same trip card.',
        'Press Link job and type the plate of the other job.',
        'Pick it and confirm. The first visit of the trip pays $2; the others pay $0.',
      ],
      tip: 'Use it for one trip with two jobs, such as Open Rental and Close Rental at the same customer. Unlink on the card undoes it, but claims already set to $0 stay $0.',
    },
    {
      question: 'How do I find a job from last week?',
      steps: [
        'Type the plate in the search box.',
        'Look at the strip headed All days.',
        'Click the row. The board jumps to that day and opens the job.',
      ],
    },
  ],
  terms: [
    { term: 'Slot', meaning: 'A booking window for the day, such as 0930–1000. Each has a limit on jobs.' },
    { term: 'CCE', meaning: 'The office person who plans the job and owns the customer.' },
    { term: 'CCR', meaning: 'A field staff member who goes out on jobs: detailing visits and moving vehicles between the customer and the workshop. Uses the phone app.' },
    { term: 'Job PIC', meaning: 'The person in charge of the job. Filter the board by this name.' },
    { term: 'Ready to return', meaning: 'Repaired and waiting to go back to the customer.' },
    { term: 'Wait list', meaning: 'Jobs with no slot yet. Promote them onto a day and slot.' },
    { term: 'Back-To-Back', meaning: 'The replacement was not there at the Return check, so the CCR collected another car of the same customer instead.' },
    { term: 'Same trip', meaning: 'Jobs that are one physical trip. The CCR is paid once: the first visit pays and counts as a Job, the others pay $0.' },
    { term: 'Carried forward', meaning: 'A job that moved to the next working day because it was not done.' },
  ],
  watchOut: [
    'A CCR cannot be assigned until the replacement question is answered. If you chose Needed, a car must be on the job.',
    'Today, the 0930 slot closes for promoting at 11:00 and the 1130 slot at 14:00. Late promotes need a reason and the right access.',
    'Field edits save by themselves a moment after you type. If a save fails, a message stays at the bottom until it works.',
    'A full slot sends new jobs to the Wait list. So does the 0930 slot after 11:00 today and the 1130 slot after 14:00. The 1330 slot never closes.',
    'A job with a Back-To-Back shows a panel. Replacement A stays with the company until it is rescheduled.',
    'Cancel job and Failed both ask for a reason. The reason stays in the job history.',
  ],
};
