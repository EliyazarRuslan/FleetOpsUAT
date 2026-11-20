/**
 * Pre-open QC vocabulary (spec 2026-11-02). Pure: shared by server, web and mobile.
 *
 * The DB CHECK constraints in src/server/preopen/schema.ts are built from these
 * arrays and are frozen when the tables are created. Adding a value later needs a
 * migration that drops and re-adds the constraint — editing an array alone is not
 * enough. Column widths are asserted in types.test.ts.
 */
export const PREOPEN_VOUCHER_TYPE = 'pre-open-check' as const;
export const PREOPEN_BODYWORK_SECTION = 'bodywork';

export const CHECK_STATUSES = ['SUBMITTED', 'IN_PREP', 'READY_FOR_QC', 'QC_PASSED', 'QC_FAILED', 'LAPSED', 'CONSUMED'] as const;
export type CheckStatus = (typeof CHECK_STATUSES)[number];

export const ACTION_SOURCES = ['DERIVED', 'MANUAL', 'QC'] as const;
export type ActionSource = (typeof ACTION_SOURCES)[number];

export const ACTION_CATEGORIES = ['BODYWORK', 'INTERIOR', 'TYRES', 'KIT', 'ELECTRICAL', 'OBSERVATION', 'OTHER'] as const;
export type ActionCategory = (typeof ACTION_CATEGORIES)[number];

export const ACTION_STATUSES = ['OPEN', 'IN_PROGRESS', 'DONE', 'WAIVED'] as const;
export type ActionStatus = (typeof ACTION_STATUSES)[number];

export const CONSUMED_KINDS = ['RENTAL_CHECK_OUT', 'EXCHANGE', 'DELIVERED', 'OVERRIDE'] as const;
export type ConsumedKind = (typeof CONSUMED_KINDS)[number];

export const PREOPEN_EVENT_KINDS = [
  'CREATED', 'ACTION_ADDED', 'ACTION_STATUS', 'ACTION_VERIFIED', 'ACTION_REOPENED', 'STATUS', 'WORKSHOP',
  'VEHICLE_STATUS', 'QC_PASS', 'QC_FAIL', 'WARN', 'OVERRIDE', 'CONSUMED', 'CONSUME_FAILED', 'LAPSED',
  // Owner decision Q4: an older check lapsed because a newer one was created.
  'SUPERSEDED',
  // Warn mode: the vehicle was handed over without a valid sign-off (WARN alone = a job was only booked).
  'WARN_HANDOVER',
] as const;
export type PreopenEventKind = (typeof PREOPEN_EVENT_KINDS)[number];

export const ENFORCEMENT_MODES = ['warn', 'block'] as const;
export type EnforcementMode = (typeof ENFORCEMENT_MODES)[number];

export const PREOPEN_REQUIRED_CODE = 'PREOPEN_REQUIRED';
export const PREOPEN_OVERRIDE_MIN = 10;
export const PREOPEN_OVERRIDE_MAX = 500;
export const LABEL_MAX = 300;
export const NOTE_MAX = 1000;
/** Waive reason (fc_preopen_actions.waive_reason NVARCHAR(500)). */
export const WAIVE_REASON_MIN = 10;
export const WAIVE_REASON_MAX = 500;
/** QC re-open note, stored as the action's assignee_note (NVARCHAR(500)). */
export const ASSIGNEE_NOTE_MAX = 500;
export const FIELD_REF_MAX = 120;
export const LEGAL_TREAD_MM = 1.6; // fixed by law, not a setting
export const DEFAULT_TYRE_MAX_AGE_YEARS = 5;
export const DEFAULT_TREAD_REPLACE_MM = 3.0;
export const PREOPEN_MODULE = 'pre-open';

export const preopenCheckHref = (checkId: string): string => `/pre-open?check=${encodeURIComponent(checkId)}`;
