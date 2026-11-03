/**
 * Accident module domain constants — shared by /api/accidents and the UI.
 *
 * Backed by the EXISTING fc_accident_cases table (also used by the Fleet
 * Accidents tab, the Workshop board and the Repair Completed module). The
 * legacy `section` column is the single source of grouping truth; this
 * module splits the sections into two registers (sub-modules):
 *
 *   BACKLOG      — live cases being arranged / repaired / billed
 *   REPAIR_DONE  — completed cases moving through claims + MX closure
 *
 * Lifecycle automation (PATCH `action`, or editing the repair-status
 * remark directly):
 *   Repair Done      → section 'Repair Completed' (enters the Repair Done
 *                      tab — same section the Workshop board sets on
 *                      completion)
 *   Mark Billed      → stamps billed_at ('REPAIR DONE PENDING FOR BILLING'
 *                      cases also move to 'Repair Completed')
 *   Close MX         → section 'Case done and MX Closed'
 *   Reopen           → section 'Active Backlog'
 *
 * Section keys are the literal DB values — some are legacy-ugly (including
 * the '...4771' typo) but they are shared with the Fleet Accidents tab and
 * the workshop sync, so they must not be renamed here.
 */

export type AccidentRegister = 'BACKLOG' | 'REPAIR_DONE';

export const REGISTER_TABS = [
  { key: 'backlog', db: 'BACKLOG', label: 'Accident Backlog' },
  { key: 'repair-done', db: 'REPAIR_DONE', label: 'Accident Repair Done' },
] as const;

export type AccidentTabKey = (typeof REGISTER_TABS)[number]['key'];

export function isAccidentTabKey(value: string): value is AccidentTabKey {
  return REGISTER_TABS.some((t) => t.key === value);
}

export interface SectionMeta {
  /** Literal fc_accident_cases.section value. */
  key: string;
  label: string;
  tone: 'success' | 'warning' | 'danger' | 'info' | 'neutral';
}

/** Ordered section bands per register — order = display order on the page. */
export const REGISTER_SECTIONS: Record<AccidentRegister, SectionMeta[]> = {
  BACKLOG: [
    { key: 'Active Backlog', label: 'Active Backlog', tone: 'info' },
    { key: 'In Workshop', label: 'In Workshop', tone: 'info' },
    { key: 'AETOS (PENDING FOR ARRANGEMENT)', label: 'AETOS — Pending Arrangement', tone: 'warning' },
    { key: 'CERTIS (PENDING FOR ARRANGEMENT)', label: 'CERTIS — Pending Arrangement', tone: 'warning' },
    {
      key: 'PENDING FOR ARRANGEMENT (DURING NEXT SERVICING APPOINTMENT)4771',
      label: 'Arrange at Next Servicing',
      tone: 'neutral',
    },
    { key: 'REPAIR DONE PENDING FOR BILLING', label: 'Repair Done — Pending Billing', tone: 'success' },
    { key: '- TO CHECK / BILL UPON CLOSE RENTAL -', label: 'Check / Bill on Close Rental', tone: 'warning' },
    {
      key: 'Repudiate Case TO CHECK / BILL UPON CLOSE RENTAL -',
      label: 'Repudiated — Bill on Close Rental',
      tone: 'danger',
    },
  ],
  REPAIR_DONE: [
    { key: 'Repair Completed', label: 'Repair Completed', tone: 'success' },
    { key: 'WindScreen Claim', label: 'Windscreen Claim', tone: 'info' },
    { key: 'Claiming TP', label: 'Claiming TP', tone: 'warning' },
    { key: 'Case done and To Close MX', label: 'Done — To Close MX', tone: 'info' },
    { key: 'Case done and MX Closed', label: 'Done — MX Closed', tone: 'neutral' },
  ],
};

export function sectionMeta(register: AccidentRegister, key: string): SectionMeta | null {
  return REGISTER_SECTIONS[register].find((s) => s.key === key) ?? null;
}

export function isValidSection(register: AccidentRegister, key: string): boolean {
  return REGISTER_SECTIONS[register].some((s) => s.key === key);
}

/** Which register a raw section value belongs to (unknown → BACKLOG). */
export function registerOfSection(section: string | null | undefined): AccidentRegister {
  if (section && REGISTER_SECTIONS.REPAIR_DONE.some((s) => s.key === section)) return 'REPAIR_DONE';
  return 'BACKLOG';
}

/** Claim types observed in the workbook (free text kept, these get badges). */
export const CLAIM_TYPES = [
  { value: 'OD', label: 'OD — Own Damage' },
  { value: 'TP', label: 'TP — Third Party' },
  { value: 'R', label: 'R — Repair' },
  { value: 'RO', label: 'RO — Repair Only' },
  { value: 'MS', label: 'MS — Mutual Settlement' },
  { value: 'WS', label: 'WS — Windscreen' },
  { value: 'NR', label: 'NR — Non Reporting' },
  { value: 'NC', label: 'NC — No Claim' },
] as const;

/** Spelled-out claim type names (sentence case) — what the UI shows instead of the code. */
const CLAIM_TYPE_NAMES: Record<string, string> = {
  OD: 'Own damage',
  TP: 'Third party',
  R: 'Repair',
  RO: 'Repair only',
  MS: 'Mutual settlement',
  WS: 'Windscreen',
  NR: 'Non reporting',
  NC: 'No claim',
};

/** "OD" → "Own damage"; unknown free text shows as stored; blank → ''. */
export function claimTypeLabel(claim: string | null | undefined): string {
  const text = (claim ?? '').trim();
  return CLAIM_TYPE_NAMES[text.toUpperCase()] ?? text;
}

/** Select options: the code is stored, the name is shown. */
export const CLAIM_TYPE_OPTIONS: { value: string; label: string }[] = CLAIM_TYPES.map((c) => ({
  value: c.value,
  label: claimTypeLabel(c.value),
}));

export function claimTypeTone(claim: string | null | undefined): SectionMeta['tone'] {
  const t = (claim ?? '').trim().toUpperCase();
  if (t.startsWith('TP')) return 'danger';
  if (t.startsWith('OD')) return 'warning';
  if (t.startsWith('MS')) return 'info';
  if (t.startsWith('R')) return 'success';
  return 'neutral';
}

/** Repair-status remark values — the Remarks column doubles as the repair status. */
export const REPAIR_STATUS_OPTIONS = ['Repair not done', 'Repair done'] as const;

export function isRepairDoneRemark(value: string | null | undefined): boolean {
  return (value ?? '').trim().toLowerCase() === 'repair done';
}

export function isRepairNotDoneRemark(value: string | null | undefined): boolean {
  return (value ?? '').trim().toLowerCase() === 'repair not done';
}

/** Lifecycle actions — validated server-side against the current state. */
export const ACCIDENT_ACTIONS = ['REPAIR_DONE', 'MARK_BILLED', 'CLOSE_MX', 'REOPEN'] as const;
export type AccidentAction = (typeof ACCIDENT_ACTIONS)[number];

export interface ActionResult {
  section: string;
  stamp: 'repair_done_at' | 'billed_at' | 'mx_closed_at' | null;
  /** Value written to the remarks column so the register reads like the sheet. */
  remarks?: string;
}

/**
 * State machine for the four lifecycle actions. Returns the target state or
 * an error string when the action is not allowed from the current state.
 */
export function applyAccidentAction(action: AccidentAction, currentSection: string): ActionResult | string {
  const register = registerOfSection(currentSection);
  switch (action) {
    case 'REPAIR_DONE':
      if (register !== 'BACKLOG') return 'Case is already in Repair Done';
      return { section: 'Repair Completed', stamp: 'repair_done_at', remarks: 'Repair done' };
    case 'MARK_BILLED':
      if (currentSection === 'REPAIR DONE PENDING FOR BILLING') {
        return { section: 'Repair Completed', stamp: 'billed_at' };
      }
      if (register === 'REPAIR_DONE') {
        return { section: currentSection, stamp: 'billed_at' };
      }
      return 'Mark the repair done first — only completed repairs can be billed';
    case 'CLOSE_MX':
      if (register !== 'REPAIR_DONE') return 'Only Repair Done cases can close MX';
      if (currentSection === 'Case done and MX Closed') return 'MX is already closed';
      return { section: 'Case done and MX Closed', stamp: 'mx_closed_at' };
    case 'REOPEN':
      return { section: 'Active Backlog', stamp: null, remarks: 'Repair not done' };
  }
}

/**
 * Lifecycle action → access-catalog action key on the `accidents` module.
 * Shared by the drawer buttons (client hint) and the PATCH routes (the
 * actual enforcement) so both always agree.
 */
export const ACCIDENT_ACTION_PERMISSION: Record<AccidentAction, string> = {
  REPAIR_DONE: 'mark-repair-done',
  MARK_BILLED: 'mark-billed',
  CLOSE_MX: 'close-mx',
  REOPEN: 'reopen',
};

const MX_CLOSED = 'Case done and MX Closed';

/**
 * Editing the repair-status remark IS a lifecycle trigger: "Repair done" on
 * a Backlog case completes it and "Repair not done" on a Repair Done case
 * reopens it. Anything else is a plain text edit (null).
 */
export function remarkImpliedAction(remarks: string | null | undefined, currentSection: string): AccidentAction | null {
  const register = registerOfSection(currentSection);
  if (isRepairDoneRemark(remarks) && register === 'BACKLOG') return 'REPAIR_DONE';
  if (isRepairNotDoneRemark(remarks) && register === 'REPAIR_DONE') return 'REOPEN';
  return null;
}

/**
 * Lifecycle actions a raw section write amounts to — a group move must not
 * be a back door around the lifecycle permissions.
 */
export function sectionMoveActions(currentSection: string | null, targetSection: string): AccidentAction[] {
  const from = currentSection ?? 'Active Backlog';
  if (from === targetSection) return [];
  const fromRegister = registerOfSection(from);
  const toRegister = registerOfSection(targetSection);
  if (fromRegister === 'BACKLOG') {
    if (toRegister === 'BACKLOG') return [];
    return targetSection === MX_CLOSED ? ['REPAIR_DONE', 'CLOSE_MX'] : ['REPAIR_DONE'];
  }
  if (toRegister === 'BACKLOG' || from === MX_CLOSED) return ['REOPEN'];
  return targetSection === MX_CLOSED ? ['CLOSE_MX'] : [];
}
