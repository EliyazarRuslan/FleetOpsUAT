import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { getMobileUserFromRequest } from '@/lib/mobile-auth';
import { getPool, sql } from '@/lib/db';
import { flattenChecklistPhotoUrls } from '@/lib/detailingChecklist';
import { mergeChecklistPhotos, mergeDetailingJobPhotoUrls } from '@/server/detailingPhotos';
import {
  normalizeWorkshopScopes,
  withPairSeqs,
  type WorkshopScopePair,
} from '@/app/(dashboard)/command-center/_lib/workshopScopes';
import { isOpenCloseRentalScopePair, isOpenRentalScopePair } from '@/lib/openRental';
import { autoClaimScopeVisit, stampMajorJobClaim } from '@/server/detailing/autoClaim';
import { isRecoveryVisitOf } from '@/lib/mobile/actionTakenRule';
import { isRequired } from '@/lib/formRules/catalog';
import { loadEffectiveFormRules } from '@/server/formRules/store';
import { checkSubmitSignatures } from '@/server/jobMarking/signatureCheck';

const bodySchema = z.object({
  // Photos uploaded via /api/mobile/photos for THIS visit — attached to the
  // pair being completed. /uploads/ paths only (stored-XSS guard).
  photoUrls: z
    .array(z.string().max(500).regex(/^\/(api\/)?uploads\//, 'Photo URL must be an /uploads/ path'))
    .max(20)
    .optional(),

  // Vehicle Checklist condition shots, categorized Front/Back/OBU — captured
  // on the visit being completed. Same /uploads/ restriction; URLs also
  // merged into photo_urls below.
  checklistPhotos: z
    .object({
      front: z.array(z.string().max(500).regex(/^\/(api\/)?uploads\//, 'Photo URL must be an /uploads/ path')).max(10).optional(),
      back: z.array(z.string().max(500).regex(/^\/(api\/)?uploads\//, 'Photo URL must be an /uploads/ path')).max(10).optional(),
      obu: z.array(z.string().max(500).regex(/^\/(api\/)?uploads\//, 'Photo URL must be an /uploads/ path')).max(10).optional(),
      replacement: z.array(z.string().max(500).regex(/^\/(api\/)?uploads\//, 'Photo URL must be an /uploads/ path')).max(10).optional(),
    })
    .optional(),

  // Ready-To-Return leg: the CCR brought back only the customer's vehicle —
  // the replacement stays with the customer on THIS visit, so its RETURN
  // dashboard check was not asked. Stamped on the pair; the check is asked
  // again on the visit that brings the replacement back.
  replacementStaysOut: z.boolean().optional(),

  /** What was done on this visit. Required (unless an admin turned the rule
   *  off) before the visit can be marked completed. */
  actionTaken: z.string().max(2000).optional(),

  /** Form's Additional Major Job Claim ("25") — folded into the job statement
   *  when this visit is completed, not only when Submit Job is pressed. */
  majorJobClaim: z.string().max(50).optional(),
  numberOfDetail: z.number().int().min(1).max(99).optional(),
});

/**
 * POST /api/mobile/assignments/[id]/scope-completed
 *
 * The CCR taps "Completed Job" — marks ONLY the workshop pairs assigned to
 * them (`pair.ccr` matches their name) as completed. The job itself stays
 * open (other CCRs may still be working their pairs); whole-job completion
 * remains the separate "Submit Job" flow. On the web planner the completed
 * pair's row highlights light green. Idempotent — re-tapping changes nothing.
 */
export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
): Promise<NextResponse> {
  try {
    const mobileUser = await getMobileUserFromRequest(request);
    if (!mobileUser) {
      return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
    }

    const { id } = await params;

    const body = await request.json().catch(() => ({}));
    const parsed = bodySchema.safeParse(body ?? {});
    if (!parsed.success) {
      return NextResponse.json(
        { success: false, error: parsed.error.issues[0]?.message ?? 'Invalid body' },
        { status: 400 },
      );
    }
    const photoUrls = parsed.data.photoUrls ?? [];
    const replacementStaysOut = parsed.data.replacementStaysOut === true;

    const pool = await getPool();
    const jobResult = await pool
      .request()
      .input('id', sql.NVarChar(100), id)
      .query<{ workshop_scopes: string | null; time_slot: string | null; detail_id: string | null }>(
        `SELECT workshop_scopes, time_slot, detail_id FROM fc_detailing_jobs WHERE id = @id`,
      );

    const job = jobResult.recordset[0];
    if (!job) {
      return NextResponse.json({ success: false, error: 'Job not found' }, { status: 404 });
    }

    const pairs = normalizeWorkshopScopes(job.workshop_scopes);
    // Match on email (stable identity); fall back to name only for legacy pairs
    // that carry no ccrEmail.
    const meName = mobileUser.fullName.trim().toLowerCase();
    const meEmail = mobileUser.email.trim().toLowerCase();
    const isMine = (p: WorkshopScopePair): boolean => {
      const pe = (p.ccrEmail ?? '').trim().toLowerCase();
      if (pe) return meEmail !== '' && pe === meEmail;
      return meName !== '' && (p.ccr ?? '').trim().toLowerCase() === meName;
    };
    // Rental handover legs (Open Rental / Open-Close): Submit Job only after
    // the Delivered press landed — the delivery carries the mandatory photos,
    // so completing without it would skip the evidence trail. The UI disables
    // the button; this is the server-side backstop.
    const currentVisit = pairs.find(
      (p) => isMine(p) && p.completed !== true && p.unsuccessful !== true,
    );
    const rentalVisit = Boolean(
      currentVisit &&
        (isOpenCloseRentalScopePair(currentVisit) || isOpenRentalScopePair(currentVisit)),
    );
    if (currentVisit && rentalVisit && !currentVisit.deliveredAt) {
      return NextResponse.json(
        { success: false, error: 'Mark the vehicle delivered before submitting the job' },
        { status: 400 },
      );
    }

    // Sign gates backstop for the rental leg's "Submit Job": the voucher's
    // rental stage(s) must be signed — Open rental, and Close rental too on an
    // Open-Close trip. Same rules as the report Submit (signGate 'submit'); the
    // phone checks first. A live press (never queued), so it is always checked.
    // Flags off, a completed job, or a read failure → passes.
    if (currentVisit && rentalVisit) {
      const signatures = await checkSubmitSignatures(
        id,
        { email: mobileUser.email, fullName: mobileUser.fullName ?? null },
        null,
        replacementStaysOut,
      );
      if (!signatures.ok) {
        return NextResponse.json(
          { success: false, code: 'SIGNATURES_MISSING', error: signatures.reason, missing: signatures.missing },
          { status: 409 },
        );
      }
    }

    const incomingAction = parsed.data.actionTaken?.trim() ?? '';
    // Each recovery visit files its own Action Taken. A previously stored
    // value does not carry over — an open job starts the field blank on
    // purpose. A re-tap of an already-finished visit has no currentVisit and
    // changes nothing, so it is not blocked. A detailing visit is never asked.
    const recoveryVisit = isRecoveryVisitOf({
      timeSlot: job.time_slot, detailNo: job.detail_id, visitSeq: currentVisit?.seq, visitScope: currentVisit?.scope,
    });
    if (currentVisit && recoveryVisit) {
      const rules = await loadEffectiveFormRules();
      if (isRequired(rules, 'mobile-detailing-job', 'actionTaken', true) && !incomingAction) {
        return NextResponse.json(
          { success: false, error: 'Action Taken is required before completing the job' },
          { status: 400 },
        );
      }
    }

    // Per-visit completion: mark only the CURRENT visit — the first pair of
    // mine still outstanding. Later visits (-02, -03 …) each get their own
    // Start + Completed press. Idempotent when everything is already done.
    let matched = 0;
    let stamped = false;
    let claimVisit = false;
    // Stable visit number of the pair completed here — the same numbering
    // the mobile card's assignedPairSeq / the filed report's visit_seq use.
    let visitSeq: number | null = null;
    const seqs = withPairSeqs(pairs);
    const nowIso = new Date().toISOString();
    const next = pairs.map((p, i) => {
      if (!isMine(p)) return p;
      matched++;
      if (stamped || p.completed === true || p.unsuccessful === true) return p;
      stamped = true;
      visitSeq = seqs[i]?.seq ?? null;
      // Auto-claim the trip incentive for this visit — once per pair, ever
      // (a Return press may have claimed it already on an RTR leg).
      claimVisit = !p.incentiveClaimedAt;
      // Attach this visit's photos to the pair being completed.
      const photos = [...new Set([...(p.photos ?? []), ...photoUrls])].slice(0, 30);
      const photosAt = { ...(p.photosAt ?? {}) };
      for (const u of photoUrls) if (!photosAt[u]) photosAt[u] = nowIso;
      return {
        ...p,
        completed: true,
        completedAt: nowIso,
        incentiveClaimedAt: p.incentiveClaimedAt ?? nowIso,
        ...(replacementStaysOut
          ? { replacementKeptAt: nowIso, replacementKeptBy: mobileUser.fullName || mobileUser.email }
          : {}),
        ...(photos.length ? { photos } : {}),
        ...(Object.keys(photosAt).length ? { photosAt } : {}),
      };
    });

    if (matched === 0) {
      return NextResponse.json(
        { success: false, error: 'No workshop scope is assigned to you on this job' },
        { status: 400 },
      );
    }

    // Pairs JSON, plus this visit's Action Taken when the phone sent one.
    // Legacy mirror columns derive from workshop/scope text, untouched here.
    const actionUpdate = incomingAction
      ? pool
          .request()
          .input('id', sql.NVarChar(100), id)
          .input('ws', sql.NVarChar(sql.MAX), JSON.stringify(next))
          .input('at', sql.NVarChar(2000), incomingAction)
          .query(
            `UPDATE fc_detailing_jobs
             SET workshop_scopes = @ws, action_taken = @at, updated_at = GETDATE()
             WHERE id = @id`,
          )
      : pool
          .request()
          .input('id', sql.NVarChar(100), id)
          .input('ws', sql.NVarChar(sql.MAX), JSON.stringify(next))
          .query(
            `UPDATE fc_detailing_jobs SET workshop_scopes = @ws, updated_at = GETDATE() WHERE id = @id`,
          );
    await actionUpdate;

    // Auto-advance: the CCR finished this visit — the vehicle now sits at the
    // workshop waiting for the CCE to assign the next scope (which flips the
    // job back to IN_PROGRESS). Guarded so a manual/terminal status (e.g.
    // READY_RETURN, COMPLETED, CANCELLED) is never overwritten; idempotent
    // re-taps never reach here (stamped stays false). Rental handover legs
    // skip the flip — the vehicle is with the customer, not at a workshop.
    if (stamped && !rentalVisit) {
      await pool
        .request()
        .input('id', sql.NVarChar(100), id)
        .query(`
          UPDATE fc_detailing_jobs
          SET status = 'WORKSHOP', updated_at = GETDATE()
          WHERE id = @id AND (status IS NULL OR status IN ('PENDING', 'IN_PROGRESS'))
        `);
    }

    // Auto-claim the completed visit's trip incentive so it appears in the
    // Incentives module (timesheet + CCR Claims) without the report form.
    // Best-effort — a claim failure must never fail the completion.
    if (stamped && claimVisit) {
      try {
        await autoClaimScopeVisit({
          jobId: id,
          mobileUserId: mobileUser.id,
          email: mobileUser.email,
          fullName: mobileUser.fullName,
          visitSeq,
        });
      } catch (claimErr) {
        console.error('[mobile scope-completed] auto-claim failed:', claimErr);
      }
    }

    if (parsed.data.majorJobClaim || parsed.data.numberOfDetail) {
      try {
        await stampMajorJobClaim({
          jobId: id,
          mobileUserId: mobileUser.id,
          email: mobileUser.email,
          majorJobClaim: parsed.data.majorJobClaim,
          numberOfDetail: parsed.data.numberOfDetail,
          visitSeq,
        });
      } catch (claimErr) {
        console.error('[mobile scope-completed] major-job claim stamp failed:', claimErr);
      }
    }

    // Mirror the visit photos into job-level photo_urls (planner Attachment grid).
    if (photoUrls.length > 0) {
      await mergeDetailingJobPhotoUrls(id, photoUrls);
    }

    // Vehicle Checklist shots: categorization in checklist_photos, URLs also
    // merged into photo_urls (incl. replacement) so grids/counts stay one
    // source of truth.
    const checklist = parsed.data.checklistPhotos;
    const checklistUrls = flattenChecklistPhotoUrls(checklist);
    if (checklist && checklistUrls.length > 0) {
      await mergeChecklistPhotos(id, checklist);
      await mergeDetailingJobPhotoUrls(id, checklistUrls);
    }

    return NextResponse.json({ success: true, data: { completedPairs: matched } });
  } catch (error) {
    console.error('[mobile scope-completed] failed:', error);
    return NextResponse.json(
      { success: false, error: 'Failed to mark scope completed' },
      { status: 500 },
    );
  }
}
