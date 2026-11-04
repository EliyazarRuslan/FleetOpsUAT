// Inputs of the pre-open prep action service (spec 2026-11-02 §5–§6, plan
// Task 3.4). Client-safe, so the drawer validates with the same rules. The row
// version is the check's (the drawer's single concurrency token).
import { z } from 'zod';
import { ROW_VERSION } from '@/lib/damageBilling/assessmentSchemas';
import type { PreopenAction } from './permissions';
import {
  ACTION_CATEGORIES, ACTION_STATUSES, ASSIGNEE_NOTE_MAX, LABEL_MAX, NOTE_MAX, WAIVE_REASON_MAX, WAIVE_REASON_MIN,
} from './types';

/** Owner decision Q5: the doer of an action may not verify it (server 409 SELF_VERIFY; the UI disables Verify). */
export const SELF_VERIFY_MESSAGE = 'Another QC Lead must verify an action you completed';

export const preopenRowVersionSchema = z.string().regex(ROW_VERSION, 'Reload the pre-open check and try again');

export const addActionSchema = z.strictObject({
  rowVersion: preopenRowVersionSchema,
  category: z.enum(ACTION_CATEGORIES),
  label: z.string().trim().min(1, 'Describe the action').max(LABEL_MAX, `At most ${LABEL_MAX} characters`),
});
export type AddActionInput = z.infer<typeof addActionSchema>;

/** `note` is the done note for DONE and the reason for WAIVED; ignored otherwise. */
export const moveActionSchema = z.strictObject({
  rowVersion: preopenRowVersionSchema,
  to: z.enum(ACTION_STATUSES),
  note: z.string().trim().max(NOTE_MAX, `At most ${NOTE_MAX} characters`).optional(),
}).superRefine((v, ctx) => {
  const note = v.note ?? '';
  if (v.to === 'DONE' && note.length === 0) {
    ctx.addIssue({ code: 'custom', path: ['note'], message: 'Say what was done' });
  }
  if (v.to === 'WAIVED' && (note.length < WAIVE_REASON_MIN || note.length > WAIVE_REASON_MAX)) {
    ctx.addIssue({
      code: 'custom', path: ['note'], message: `Give a reason (${WAIVE_REASON_MIN}–${WAIVE_REASON_MAX} characters)`,
    });
  }
});
export type MoveActionInput = z.infer<typeof moveActionSchema>;

export const verifyActionSchema = z.strictObject({ rowVersion: preopenRowVersionSchema });
export type VerifyActionInput = z.infer<typeof verifyActionSchema>;

/** QC re-open: the note goes back to the doer as the action's assignee note. */
export const reopenActionSchema = z.strictObject({
  rowVersion: preopenRowVersionSchema,
  note: z.string().trim().min(1, 'Say what needs redoing').max(ASSIGNEE_NOTE_MAX, `At most ${ASSIGNEE_NOTE_MAX} characters`),
});
export type ReopenActionInput = z.infer<typeof reopenActionSchema>;

// ---------------------------------------------------------------- PATCH /api/pre-open/[id]/actions/[actionId]

/** One action op per PATCH (plan Task 3.5). `note`: done note, waive reason or QC re-open note. */
export const ACTION_OPS = ['start', 'done', 'reopen-own', 'waive', 'verify', 'qc-reopen'] as const;
export type ActionOp = (typeof ACTION_OPS)[number];

/** The catalog action each op needs (the UI's canDo uses the same map). */
export const ACTION_OP_PERMISSION: Readonly<Record<ActionOp, PreopenAction>> = {
  start: 'preopen:manage-actions',
  done: 'preopen:manage-actions',
  'reopen-own': 'preopen:manage-actions',
  waive: 'preopen:waive-action',
  verify: 'preopen:qc-sign',
  'qc-reopen': 'preopen:qc-sign',
};

const opNote = (min: number, max: number, empty: string) =>
  z.string().trim().min(min, empty).max(max, `At most ${max} characters`);

export const actionPatchSchema = z.discriminatedUnion('op', [
  z.strictObject({ op: z.literal('start'), rowVersion: preopenRowVersionSchema }),
  z.strictObject({ op: z.literal('done'), rowVersion: preopenRowVersionSchema, note: opNote(1, NOTE_MAX, 'Say what was done') }),
  z.strictObject({ op: z.literal('reopen-own'), rowVersion: preopenRowVersionSchema }),
  z.strictObject({
    op: z.literal('waive'),
    rowVersion: preopenRowVersionSchema,
    note: opNote(WAIVE_REASON_MIN, WAIVE_REASON_MAX, `Give a reason (${WAIVE_REASON_MIN}–${WAIVE_REASON_MAX} characters)`),
  }),
  z.strictObject({ op: z.literal('verify'), rowVersion: preopenRowVersionSchema }),
  z.strictObject({
    op: z.literal('qc-reopen'), rowVersion: preopenRowVersionSchema, note: opNote(1, ASSIGNEE_NOTE_MAX, 'Say what needs redoing'),
  }),
]);
export type ActionPatchInput = z.infer<typeof actionPatchSchema>;

// ---------------------------------------------------------------- POST /api/pre-open/[id]/workshop

export const WORKSHOP_SEND_MAX_ACTIONS = 20;
export const WORKSHOP_NAME_MAX = 255;

/**
 * Send 1–20 prep actions to a workshop job (plan Task 3.6). `linkJobId`: the
 * vehicle's active job id offered by a WORKSHOP_ACTIVE answer — linking only
 * stamps the actions, it never creates a job (and releases no vendor).
 */
export const workshopSendSchema = z.strictObject({
  rowVersion: preopenRowVersionSchema,
  actionIds: z.array(z.uuid('Pick the actions again'))
    .min(1, 'Pick at least one action')
    .max(WORKSHOP_SEND_MAX_ACTIONS, `At most ${WORKSHOP_SEND_MAX_ACTIONS} actions at a time`)
    .refine((ids) => new Set(ids.map((i) => i.toLowerCase())).size === ids.length, 'An action is picked twice'),
  workshopName: z.string().trim().min(1, 'Name the workshop').max(WORKSHOP_NAME_MAX, 'Workshop name too long'),
  vendorId: z.string().trim().min(1).max(100).optional(),
  linkJobId: z.string().trim().min(1).max(100).regex(/^[A-Za-z0-9_-]+$/, 'Not a workshop job id').optional(),
});
export type WorkshopSendInput = z.infer<typeof workshopSendSchema>;

// ---------------------------------------------------------------- POST /api/pre-open/[id]/qc

/** QC fail: the note says why (10–1000); 1–20 QC actions go back to prep. */
export const QC_FAIL_NOTE_MIN = 10;
export const QC_FAIL_MAX_ACTIONS = 20;

const qcFailActionSchema = z.strictObject({
  category: z.enum(ACTION_CATEGORIES),
  label: z.string().trim().min(1, 'Describe the action').max(LABEL_MAX, `At most ${LABEL_MAX} characters`),
});

export const qcPassSchema = z.strictObject({ outcome: z.literal('PASS'), rowVersion: preopenRowVersionSchema });
export type QcPassInput = z.infer<typeof qcPassSchema>;

export const qcFailSchema = z.strictObject({
  outcome: z.literal('FAIL'),
  rowVersion: preopenRowVersionSchema,
  note: z.string().trim()
    .min(QC_FAIL_NOTE_MIN, `Say why it failed (${QC_FAIL_NOTE_MIN}–${NOTE_MAX} characters)`)
    .max(NOTE_MAX, `At most ${NOTE_MAX} characters`),
  actions: z.array(qcFailActionSchema)
    .min(1, 'Add at least one action for prep')
    .max(QC_FAIL_MAX_ACTIONS, `At most ${QC_FAIL_MAX_ACTIONS} actions`),
});
export type QcFailInput = z.infer<typeof qcFailSchema>;

/** QC sign-off (typed signature: the signer is the caller) or fail (plan Task 3.11). */
export const qcOutcomeSchema = z.discriminatedUnion('outcome', [qcPassSchema, qcFailSchema]);
export type QcOutcomeInput = z.infer<typeof qcOutcomeSchema>;
