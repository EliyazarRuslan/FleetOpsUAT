import type { GuideRecipe, GuideTourSection } from './types';

/** Module the Basics screenshot shows, for the frame's address bar. */
export const BASICS_SHOT_HREF = '/command-center';

export const BASICS: GuideTourSection[] = [
  {
    heading: 'Find your way around',
    shot: {
      id: 'basics-landing',
      kind: 'desktop',
      alt: 'FleetOps on a desktop: the sidebar menu on the left, page search at the top, and the account menu open at the top right.',
      caption: 'Command Center, the first page most office staff see after signing in.',
      marks: [
        { n: 1, label: 'Sidebar menu' },
        { n: 2, label: 'Page search box' },
        { n: 3, label: 'User Guide in the account menu' },
      ],
    },
    steps: [
      { text: 'Use the sidebar menu to move between modules. It only lists the modules your role needs.', mark: 1 },
      { text: 'Click a group name, like Today or Fleet, to fold it away.' },
      { text: 'Search for a page, plate, job or customer in the box at the top.', mark: 2 },
      { text: 'Press Ctrl K, or ⌘ K on a Mac, to jump straight into search.' },
      { text: 'Click your initials at the top right. Pick User Guide to come back here any time.', mark: 3, button: 'User Guide' },
      { text: 'Pick Sign Out when you finish on a shared computer.', button: 'Sign Out' },
    ],
  },
];

export const BASICS_RECIPES: GuideRecipe[] = [
  {
    question: 'How do I sign in?',
    steps: [
      'Open FleetOps in your browser.',
      'Click Sign in with Microsoft and use your Goldbell work account.',
      'No Microsoft account? Type your email and password, then click Sign In.',
    ],
    tip: 'If sign-in says your account is not set up, ask your admin.',
  },
  {
    question: 'Why is a module missing from my menu?',
    steps: [
      'Your menu only lists the modules your role needs.',
      'Ask your admin if your work needs another module.',
    ],
    tip: 'In this guide, turn on Show all modules to read about every module.',
  },
  {
    question: 'How do I find a vehicle, job or customer fast?',
    steps: [
      'Click the search box at the top, or press Ctrl K (⌘ K on a Mac).',
      'Type a plate, job, customer or page name.',
      'Pick a result to jump straight to it.',
    ],
  },
  {
    question: 'Do my table views follow me to another computer?',
    steps: [
      'Yes. Open Views on a table to pick, save or change a view.',
      'Saved views are kept with your login, so they follow you to any computer.',
    ],
    tip: 'Folded menu groups are different: they stay on the computer you folded them on.',
  },
  {
    question: 'How do I sign out?',
    steps: ['Click your initials at the top right.', 'Pick Sign Out.'],
    tip: 'Always sign out on a shared computer.',
  },
  {
    question: 'I work in the field. Where do I start?',
    steps: [
      'CCRs and SRTs use FleetOps on the phone app, not the desktop.',
      'Read the Phone app guide for your daily jobs, photos and signatures.',
    ],
  },
];
