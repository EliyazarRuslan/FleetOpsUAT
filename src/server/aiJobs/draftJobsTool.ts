import type Anthropic from '@anthropic-ai/sdk';
import type { AuthUser } from '@/types/auth';
import type { JobDraftResult } from '@/lib/aiJobs/draftRules';
import { draftJobs } from './draftJobs';

/** What a tool call knows about the chat it runs in. */
export interface ChatToolContext {
  user: AuthUser;
  /** Receives every successful draft_jobs result of this turn (the route keeps the last). */
  onDrafts?: (result: JobDraftResult) => void;
}

const text = (description: string) => ({ type: 'string' as const, description });

export const DRAFT_JOBS_TOOL: Anthropic.Tool = {
  name: 'draft_jobs',
  description:
    "Prepare draft Command Center jobs from the user's request for them to review. Does NOT create jobs — the user ticks rows and presses Create on the card shown under your reply. Call once with every job in the request (max 20). Pass only what the user said; leave fields out rather than guess. The result lists each row's status and any missing fields — ask the user for those.",
  input_schema: {
    type: 'object',
    properties: {
      rows: {
        type: 'array',
        maxItems: 20,
        items: {
          type: 'object',
          properties: {
            plate: text('Vehicle plate as the user typed it'),
            date: text('Job date YYYY-MM-DD (resolve "today"/"tomorrow" from the Singapore date)'),
            lane: text('Only if the user named one: morning, afternoon, 09:30, 11:30, 13:30, wait list, safekeeping, test drive, breakdown'),
            time: text('Job time HH:MM 24h if the user gave one, e.g. "9am" → "09:00"'),
            workshop: text('Workshop name only if the user named one'),
            scope: text('Job scope words, e.g. servicing, open rental, close rental, returning of vehicle, bring back to HQ'),
            replacement: { type: 'string', enum: ['yes', 'no'], description: 'Replacement vehicle needed? Only if the user said' },
            replacementModel: text('Replacement vehicle model if given'),
            replacementLocation: text('Replacement vehicle location if given'),
            customerName: text('Customer / driver name if given'),
            userEmail: text('User email if given'),
            remarks: text('Any other instructions'),
          },
          required: ['plate'],
        },
      },
    },
    required: ['rows'],
  },
};

/**
 * What the model reads back: enough to ask for missing fields, nothing else.
 * Free text (remarks, customer, email) and fleet text (company, model, CCE)
 * stay on the card only — smaller result, and no fleet data in the prompt.
 */
function modelView(result: JobDraftResult) {
  return {
    rows: result.rows.map((r) => ({
      key: r.key,
      plate: r.vehicleNumber,
      date: r.date,
      slot: r.timeSlot,
      jobTime: r.jobTime,
      scope: r.scope,
      workshop: r.workshop,
      replacement: r.replacementDecision,
      earlyJob: r.earlyJob,
      status: r.status,
      missing: r.missing,
      notes: r.notes,
    })),
  };
}

/** Runs draft_jobs for the chat's user; the card gets the full rows, the model a slim view. Errors never become drafts. */
export async function runDraftJobsTool(input: Record<string, unknown>, ctx: ChatToolContext | undefined): Promise<unknown> {
  if (!ctx) return { error: 'Job drafting is not available here.' };
  const result = await draftJobs(ctx.user, input);
  if ('error' in result) return result;
  ctx.onDrafts?.(result);
  return modelView(result);
}
