import { plainText } from '@/lib/plainText';
import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { getMobileUserFromRequest } from '@/lib/mobile-auth';
import { getPool, getReadPool, sql } from '@/lib/db';
import { autoTagAfterSave } from '@/server/claims/earlyJobTagging';
import { flattenChecklistPhotoUrls } from '@/lib/detailingChecklist';
import { appendVisitPhotos, mergeChecklistPhotos, mergeDetailingJobPhotoUrls } from '@/server/detailingPhotos';
import { recordGeocodedPing } from '@/server/geocode';
import { getDetailingLock } from '@/server/mobile/completionLock';
import { callerMayStartRecoveryJob } from '@/server/recoveries/recoveryStartGate';
import { recoveryMileageError, writeRecoveryMileage } from '@/server/recoveries/recoveryMileage';
import { MILEAGE_MAX } from '@/lib/mileage';

/**
 * POST /api/mobile/assignments/[id]/save
 *
 * Mid-job save from the mobile-web detailing form. Some jobs can't be
 * completed the same day — CCR/SRT save the ENTIRE form state without
 * submitting the full detailing report:
 *
 *   1. Fields the Command Center planner shows are synced onto their
 *      fc_detailing_jobs columns so CCE sees them immediately.
 *   2. The complete form state is stored as JSON in mobile_draft so the
 *      mobile form restores exactly when the job is reopened (covers fields
 *      with no job column — claims, allowance, reference, OBU, fuel type).
 *   3. Photos (already uploaded via /api/mobile/photos) are merged into
 *      photo_urls.
 *
 * Auth: mobile bearer JWT.
 */

const optStr = (max: number) => z.string().max(max).optional();

const uploadPath = z
  .string()
  .max(500)
  .regex(/^\/(api\/)?uploads\//, 'Photo URL must be an /uploads/ path');

const saveSchema = z.object({
  remarks: z.string().max(1000).optional().default(''),
  actionTaken: optStr(2000),

  // Planner-visible fields → synced to fc_detailing_jobs columns.
  purposeOfDetail: optStr(255), // CSV of job types → job_type
  detailNo: optStr(100),
  vehicleNumber: optStr(50),
  vehicleModel: optStr(100),
  addressOfDetail: plainText(500).optional(),
  jobPic: plainText(100).optional(),
  replacementVehicle: optStr(50),
  replacementVehicleModel: optStr(100),
  startTime: optStr(20),
  timeSlot: optStr(20),
  company: optStr(255),

  // Recovery lane only — the SRT keys the odometer into the Vehicle section
  // (no Start-sheet reading on that lane). Ignored on every other lane.
  currentMileage: z.number().int().min(1).max(MILEAGE_MAX).optional(),

  // Full form snapshot for exact mobile restore (validated as a flat record
  // of primitives; size-capped below).
  draft: z.record(z.string(), z.union([z.string(), z.boolean(), z.number(), z.array(z.string())])).optional(),

  // Photos already uploaded via /api/mobile/photos — merged (append + dedupe)
  // into fc_detailing_jobs.photo_urls. Restricted to app-relative upload
  // paths: these render as <a href>/<img src> in the CCE dashboard, so
  // arbitrary URLs (javascript:, external hosts) would be stored XSS.
  photoUrls: z
    .array(z.string().max(500).regex(/^\/(api\/)?uploads\//, 'Photo URL must be an /uploads/ path'))
    .max(20)
    .optional(),

  // Vehicle Checklist condition shots, categorized Front/Back/OBU. Same
  // /uploads/ path restriction (stored-XSS guard); URLs also land in
  // photo_urls via the merge below.
  checklistPhotos: z
    .object({
      front: z.array(uploadPath).max(10).optional(),
      back: z.array(uploadPath).max(10).optional(),
      obu: z.array(uploadPath).max(10).optional(),
      replacement: z.array(uploadPath).max(10).optional(),
    })
    .optional(),
});

// Schema key → fc_detailing_jobs column for the synced planner fields.
const COLUMN_MAP: Record<string, { col: string; max: number; nullable?: boolean }> = {
  remarks: { col: 'remarks', max: 1000 },
  actionTaken: { col: 'action_taken', max: 2000, nullable: true },
  purposeOfDetail: { col: 'job_type', max: 255 },
  detailNo: { col: 'detail_id', max: 100 },
  vehicleNumber: { col: 'vehicle_number', max: 50 },
  vehicleModel: { col: 'vehicle_model', max: 100 },
  addressOfDetail: { col: 'address', max: 500 },
  jobPic: { col: 'job_pic', max: 100 },
  replacementVehicle: { col: 'replacement_vehicle', max: 50 },
  replacementVehicleModel: { col: 'replacement_vehicle_model', max: 100 },
  startTime: { col: 'job_time', max: 20 },
  timeSlot: { col: 'time_slot', max: 20 },
  company: { col: 'company', max: 255 },
};

const MAX_DRAFT_JSON = 20_000;

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
): Promise<NextResponse> {
  try {
    const mobileUser = await getMobileUserFromRequest(request);
    if (!mobileUser) {
      return NextResponse.json(
        { success: false, error: 'Unauthorized' },
        { status: 401 },
      );
    }

    const { id } = await params;
    const body = await request.json().catch(() => null);
    const parsed = saveSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { success: false, error: parsed.error.issues[0].message },
        { status: 400 },
      );
    }

    // The job (or this CCR's part of it) may have completed since the form was
    // opened — an offline save queued mid-job can land long after. Reject with
    // 409, which the offline replayer treats as "the server is done with this"
    // and drops rather than retrying forever.
    const lock = await getDetailingLock(id, mobileUser);
    if (lock === 'NOT_FOUND') {
      return NextResponse.json(
        { success: false, error: 'Job not found' },
        { status: 404 },
      );
    }
    if (lock.locked) {
      return NextResponse.json(
        { success: false, error: lock.reason, code: 'JOB_COMPLETED' },
        { status: 409 },
      );
    }

    // Same recovery-lane gate as start/check-in — offline Save must not let a
    // non-assigned SRT write the Recovery Form the Start route would 403.
    const readPool = await getReadPool();
    const startGate = await callerMayStartRecoveryJob(readPool, id, {
      id: mobileUser.id,
      email: mobileUser.email,
      fullName: mobileUser.fullName,
    });
    if (startGate.isRecoveryLane && !startGate.allowed) {
      return NextResponse.json(
        {
          success: false,
          error: 'Only the assigned SRT can save this job — open it to view, or wait for No. 1 to assign you',
        },
        { status: 403 },
      );
    }

    const recoveryKm = startGate.isRecoveryLane ? parsed.data.currentMileage : undefined;
    if (recoveryKm != null) {
      const kmError = await recoveryMileageError(readPool, id, recoveryKm);
      if (kmError) {
        return NextResponse.json(
          // Reading + floor echoed so a queued (offline) replay can tell the CCR both.
          { success: false, error: kmError.error, code: 'MILEAGE_BELOW_SERVICE', floorKm: kmError.floorKm, currentMileage: recoveryKm },
          { status: 400 },
        );
      }
    }

    const draftJson = parsed.data.draft ? JSON.stringify(parsed.data.draft) : null;
    if (draftJson && draftJson.length > MAX_DRAFT_JSON) {
      return NextResponse.json(
        { success: false, error: 'Draft too large' },
        { status: 400 },
      );
    }

    const pool = await getPool();
    const req = pool.request().input('id', sql.NVarChar(100), id);

    const sets: string[] = ['updated_at = GETDATE()'];
    for (const [key, { col, max, nullable }] of Object.entries(COLUMN_MAP)) {
      const value = (parsed.data as Record<string, unknown>)[key];
      if (typeof value === 'string') {
        req.input(key, sql.NVarChar(max), nullable && value.trim() === '' ? null : value);
        sets.push(`${col} = @${key}`);
      }
    }
    if (draftJson !== null) {
      req.input('mobile_draft', sql.NVarChar(sql.MAX), draftJson);
      sets.push('mobile_draft = @mobile_draft');
    }

    const result = await req.query(`
      UPDATE fc_detailing_jobs
      SET ${sets.join(', ')}
      WHERE id = @id
    `);

    if (result.rowsAffected[0] === 0) {
      return NextResponse.json(
        { success: false, error: 'Job not found' },
        { status: 404 },
      );
    }

    if (recoveryKm != null) {
      await writeRecoveryMileage(pool, id, recoveryKm, mobileUser.fullName || mobileUser.email);
    }

    // Job Time / slot can move a job in or out of Early Job range - same
    // auto-tag rules as the planner (a no-op once a visit has started).
    if (typeof parsed.data.startTime === 'string' || typeof parsed.data.timeSlot === 'string') {
      await autoTagAfterSave(id, { userId: null, email: mobileUser.email, name: mobileUser.fullName });
    }

    // Auto-geocode the keyed-in detail address into fc_location_pings (fire-and-forget).
    if (parsed.data.addressOfDetail) void recordGeocodedPing({ text: parsed.data.addressOfDetail, vehicle: parsed.data.vehicleNumber ?? null, jobId: id }).catch(() => {});

    if (parsed.data.photoUrls && parsed.data.photoUrls.length > 0) {
      await mergeDetailingJobPhotoUrls(id, parsed.data.photoUrls);
      // Also attribute the photos to the caller's current workshop visit so
      // later visits (-02, -03 …) can see them grouped per visit.
      await appendVisitPhotos(id, mobileUser, parsed.data.photoUrls);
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

    return NextResponse.json({ success: true });
  } catch (error) {
    console.error('[mobile save] failed:', error);
    return NextResponse.json(
      { success: false, error: 'Failed to save' },
      { status: 500 },
    );
  }
}
