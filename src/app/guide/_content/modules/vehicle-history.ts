import type { GuideModule } from '../types';

export const vehicleHistory: GuideModule = {
  slug: 'vehicle-history',
  href: '/vehicle-history',
  title: 'Vehicle History',
  group: 'fleet',
  purpose: 'Type one plate and see everything that ever happened to that vehicle, newest first.',
  whoUsesIt: 'CCEs, customer service, the rental desk, traffic and recovery.',
  tour: [
    {
      heading: 'Look up a plate',
      shot: {
        id: 'vehicle-history-timeline',
        kind: 'desktop',
        alt: 'Vehicle History showing a searched plate, its identity card, activity type chips with counts and a range selector.',
        caption: 'Search a plate, then filter its history by type and date.',
        marks: [
          { n: 1, label: 'Plate search' },
          { n: 2, label: 'Vehicle identity' },
          { n: 3, label: 'Activity type chips' },
          { n: 4, label: 'Date range' },
        ],
      },
      steps: [
        { text: 'Type at least two characters of a plate. Pick the match from the list, or press Enter.', mark: 1 },
        { text: 'The card shows the plate, model, customer, CCE and current status.', mark: 2 },
        { text: 'Each chip counts one kind of activity, such as Jobs, Breakdowns or Vehicle checks.', mark: 3 },
        { text: 'Press a chip to show only that kind. Press All activity to see everything again.', mark: 3, button: 'All activity' },
        { text: 'More filters reveals the kinds that have nothing recorded.', mark: 3, button: 'More filters' },
        { text: 'Range limits the dates. Use 1 month, 3 months, 1 year, All or Custom.', mark: 4 },
      ],
    },
    {
      heading: 'Read the timeline',
      shot: {
        id: 'vehicle-history-event',
        kind: 'desktop',
        alt: 'The activity timeline with one event expanded to show the fields that were changed.',
        caption: 'Open an event to see exactly what changed.',
        marks: [
          { n: 1, label: 'Export' },
          { n: 2, label: 'Show details' },
          { n: 3, label: 'Changes list' },
          { n: 4, label: 'Open source' },
        ],
      },
      steps: [
        { text: 'Events are grouped by month, newest first. The coloured dot shows the kind.' },
        { text: 'Press Show details on an event to see more.', mark: 2, button: 'Show details' },
        { text: 'For an edit, Changes shows each field with the old value crossed out and the new one beside it.', mark: 3 },
        { text: 'Press Open source to jump to the job, check or record behind the event.', mark: 4, button: 'Open source' },
        { text: 'Press Older at the bottom to load earlier events.', button: 'Older' },
        { text: 'Press Export to download the timeline as an Excel file.', mark: 1, button: 'Export' },
      ],
    },
  ],
  recipes: [
    {
      question: 'What happened to this car last month?',
      steps: [
        'Search the plate.',
        'Press 1 month under Range.',
        'Read the timeline from the top.',
      ],
    },
    {
      question: 'Did this car have a breakdown or an accident before?',
      steps: [
        'Search the plate.',
        'Press the Breakdowns or Accidents chip.',
        'Press Show details on an event for the full picture.',
      ],
    },
    {
      question: 'Who changed the servicing figure, and when?',
      steps: [
        'Search the plate and press the Edits chip.',
        'Open the event and read Changes.',
        'The event line shows who made the change and when.',
      ],
    },
    {
      question: 'How do I send a colleague the same lookup?',
      steps: [
        'Search the plate.',
        'Copy the page address from your browser.',
        'Paste it into your message. It opens the same vehicle.',
      ],
    },
    {
      question: 'How do I get the history into Excel?',
      steps: [
        'Search the plate and set the chips and range you want.',
        'Press Export.',
        'The file holds the events you can see.',
      ],
      tip: 'Export needs the export permission, and only works once every source has loaded.',
    },
  ],
  terms: [
    { term: 'Event', meaning: 'One thing that happened to the vehicle, such as a job, a rental or an edit.' },
    { term: 'Activity type', meaning: 'The kind of event: jobs, breakdowns, workshop, accidents, rentals and more.' },
    { term: 'Vehicle checks', meaning: 'Check-outs and check-ins captured on a voucher, with damage and readings.' },
    { term: 'Edits', meaning: 'Changes to the vehicle’s record, shown with the old and new values.' },
    { term: 'Open source', meaning: 'A link from an event to the page where it was recorded.' },
  ],
  watchOut: [
    'An unknown plate shows Nothing on record. Check the spelling before you assume it has no history.',
    'If a source fails, a banner says the history is incomplete and counts may be too low. Press Retry sources.',
    'Recent searches are remembered in your browser only.',
    'With no plate selected, the page shows recent vehicle movements. Click one to open that vehicle.',
  ],
};
