import type { GuideModule } from '../types';

export const settings: GuideModule = {
  slug: 'settings',
  href: '/settings',
  title: 'Settings',
  group: 'admin',
  purpose: 'Manage who can sign in, what each role can do, and the lists FleetOps runs on.',
  whoUsesIt: 'System admins only.',
  tour: [
    {
      heading: 'Add and manage users',
      shot: {
        id: 'settings-users',
        kind: 'desktop',
        alt: 'Settings page on the Users section with a list of team members, roles and status',
        caption: 'Settings: sections on the left, the Users list on the right.',
        marks: [
          { n: 1, label: 'Add User button' },
          { n: 2, label: 'Search users' },
          { n: 3, label: 'Roles column' },
          { n: 4, label: 'Three-dot menu' },
          { n: 6, label: 'Edit button' },
          { n: 5, label: 'Find a setting box' },
        ],
      },
      steps: [
        { text: 'Sections are grouped on the left: People & Access, Operations and System.' },
        { text: 'Cannot spot a section? Type a word in the search box.', mark: 5, button: 'Find a setting…' },
        { text: 'In Users, press Add User to create a login.', mark: 1, button: '+ Add User' },
        { text: 'Search the list by name, email or role.', mark: 2 },
        { text: 'Click a person\'s roles to change them.', mark: 3 },
        { text: 'Press Edit for the full form.', mark: 6, button: 'Edit' },
        { text: 'Use the three-dot menu for Reset password, or to deactivate someone.', mark: 4, button: 'Reset password' },
      ],
    },
    {
      heading: 'Set what each role can do',
      shot: {
        id: 'settings-access-control',
        kind: 'desktop',
        alt: 'Settings Access Control section with a role list and a Command Center module expanded',
        caption: 'Access Control: pick a role, then switch modules, fields and buttons on or off.',
        marks: [
          { n: 1, label: 'Role list' },
          { n: 2, label: 'Search modules' },
          { n: 3, label: 'Copy from role' },
          { n: 4, label: 'Policy mode badge' },
          { n: 5, label: 'Visible toggle' },
        ],
      },
      steps: [
        { text: 'Pick a role on the left. You edit one role at a time.', mark: 1 },
        { text: 'Each module card has a Visible switch. Off hides the module for that role.', mark: 5, button: 'Visible' },
        { text: 'Create lets the role add new records. Open the card to grant fields and buttons.' },
        { text: 'Search to find a module, field or action fast.', mark: 2 },
        { text: 'The badge says whether these permissions are enforced.', mark: 4 },
        { text: 'Starting a new role? Copy everything from a similar one.', mark: 3, button: 'Copy from role…' },
        { text: 'Press Save changes. Nothing applies until you do.', button: 'Save changes' },
      ],
    },
  ],
  recipes: [
    {
      question: 'How do I add a new user?',
      steps: ['Open Settings, then Users.', 'Press + Add User.', 'Fill First name, Email, a Password of 8 or more characters, and at least one Role.', 'Press Create user.'],
    },
    {
      question: 'How do I reset someone\'s password?',
      steps: ['Find them in Users.', 'Open the three-dot menu and choose Reset password.', 'Type the new password twice.', 'Tick Require change on next web login if they should pick their own.', 'Share the password with them securely.'],
    },
    {
      question: 'How do I stop someone signing in?',
      steps: ['Open the three-dot menu on their row.', 'Choose Deactivate user and confirm.', 'Use Reactivate user to bring them back.'],
      tip: 'You cannot deactivate your own account.',
    },
    {
      question: 'How do I let a role see another module?',
      steps: ['Open Access Control and pick the role.', 'Turn Visible on for the module.', 'Open the card to grant the fields and buttons it needs.', 'Press Save changes.'],
    },
    {
      question: 'How do I create a custom role?',
      steps: ['Open Access Control.', 'Press Create Role under the role list and name it.', 'Use Copy from role… to start from a similar role.', 'Adjust and press Save changes.'],
    },
  ],
  terms: [
    { term: 'Role', meaning: 'A set of permissions given to a person, such as CCE or Finance.' },
    { term: 'System Admin', meaning: 'The role that bypasses every permission check.' },
    { term: 'Visible', meaning: 'Whether a role can open a module at all.' },
    { term: 'Deny-by-default', meaning: 'If nothing grants it, the role cannot do it.' },
    { term: 'Staged changes', meaning: 'Edits held on the page until you press Save changes.' },
    { term: 'Service account', meaning: 'A system or test login, marked with a badge in the Users list.' },
  ],
  watchOut: [
    'Only system admins can open Settings.',
    'Access Control changes apply only after Save changes. Leaving the section asks if you want to discard them.',
    'Field edits are always off until you grant them, even for a role that can see the module.',
    'Hiding a role only removes it from lists. The people who hold it keep their access.',
  ],
};
