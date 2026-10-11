import { REGISTER_SECTIONS, type AccidentRegister, type AccidentTabKey } from '@/lib/accidentCases';

/**
 * Display labels for the Accident page. The section keys in
 * `@/lib/accidentCases` are literal DB values shared with other modules, and
 * their labels are Title Case; the page shows them in sentence case. The page
 * title is already "Accident", so tabs drop the word.
 */

export const TAB_LABEL: Record<AccidentTabKey, string> = {
  backlog: 'Backlog',
  'repair-done': 'Repair done',
};

const SECTION_LABEL: Record<string, string> = {
  'Active Backlog': 'Active',
  'In Workshop': 'In workshop',
  'AETOS (PENDING FOR ARRANGEMENT)': 'AETOS — pending arrangement',
  'CERTIS (PENDING FOR ARRANGEMENT)': 'CERTIS — pending arrangement',
  'PENDING FOR ARRANGEMENT (DURING NEXT SERVICING APPOINTMENT)4771': 'Arrange at next servicing',
  'REPAIR DONE PENDING FOR BILLING': 'Repair done — pending billing',
  '- TO CHECK / BILL UPON CLOSE RENTAL -': 'Check / bill on close rental',
  'Repudiate Case TO CHECK / BILL UPON CLOSE RENTAL -': 'Repudiated — bill on close rental',
  'Repair Completed': 'Repair completed',
  'WindScreen Claim': 'Windscreen claim',
  'Claiming TP': 'Claiming TP',
  'Case done and To Close MX': 'Done — to close MX',
  'Case done and MX Closed': 'Done — MX closed',
};

/** Sentence-case label for a raw `section` value; unknown values show as stored. */
export function sectionLabel(key: string): string {
  return SECTION_LABEL[key] ?? key;
}

/** `{label, value}` options for a register's section selects. */
export function sectionOptions(register: AccidentRegister): { label: string; value: string }[] {
  return REGISTER_SECTIONS[register].map((s) => ({ label: sectionLabel(s.key), value: s.key }));
}
