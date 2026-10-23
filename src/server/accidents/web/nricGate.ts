// Clear-NRIC reads for staff (spec 2026-10-23 §3.6): the full-NRIC PDF, its
// email and the NRIC documents (IC / DL, police report, insurance cert, stamp)
// need accidents:reveal-nric and share the reveal route's rate budget. The
// caller then audits with recordNricAccess() before handing out any bytes.
import type { NextResponse } from 'next/server';
import { AuthError } from '@/lib/auth';
import type { AccidentManagementAction } from '@/lib/accidents/permissions';
import { isAccidentFileIn } from '@/lib/accidents/uploads';
import { NRIC_DOCUMENT_KINDS, type AttachmentKind } from '@/lib/accidents/vocabulary';
import { requirePrincipalAction } from '@/server/accessControl';
import { loadUploadBytes } from '@/server/vehicleVoucherForms/uploadBytes';
import type { AuthUser } from '@/types/auth';
import { fileResponse } from '../mobile/routeParts';
import { recordNricAccess } from '../reportLifecycle';
import { fail, legacyRolesFor, staffActor, staffRateLimited } from './http';

/** Same budget as POST …/reveal: 10 clear-NRIC reads per 15 minutes per user. */
export const REVEAL_LIMIT = { max: 10, windowMs: 15 * 60 * 1000 };

/** True when the staff user holds `action` (legacy fallback = the seed grants). */
export async function staffMay(user: AuthUser, action: AccidentManagementAction): Promise<boolean> {
  try {
    await requirePrincipalAction(user, 'accidents', action, { legacyRoles: legacyRolesFor(action) });
    return true;
  } catch (error) {
    if (error instanceof AuthError) return false;
    throw error;
  }
}

/** 403 without accidents:reveal-nric, 429 over the reveal budget, else null (go ahead, then audit). */
export async function nricGate(user: AuthUser): Promise<NextResponse | null> {
  if (!(await staffMay(user, 'reveal-nric'))) {
    return fail(403, 'Only staff who may reveal NRICs can open this', { code: 'NRIC_DENIED' });
  }
  return staffRateLimited('reveal', user.userId, REVEAL_LIMIT);
}

interface StaffFile {
  kind: AttachmentKind;
  url: string | null;
  contentType: string | null;
  fileName: string | null;
}

/**
 * Serve one case / statement file to staff. The url must sit in `scope` (the
 * statement's or the case's folder). NRIC documents go through nricGate and
 * an NRIC_REVEAL (`FILE:<kind>`) event before the bytes leave; damage photos
 * and other files need module view only.
 */
export async function serveStaffFile(user: AuthUser, caseId: string, file: StaffFile, scope: string): Promise<NextResponse> {
  if (!isAccidentFileIn(file.url, scope)) return fail(404, 'File not found');
  const sensitive = NRIC_DOCUMENT_KINDS.has(file.kind);
  if (sensitive) {
    const denied = await nricGate(user);
    if (denied) return denied;
  }
  const bytes = await loadUploadBytes(file.url);
  if (!bytes) return fail(404, 'File not found on this server');
  if (sensitive) await recordNricAccess(caseId, `FILE:${file.kind}`, file.fileName ?? 'Document opened', staffActor(user));
  return fileResponse(bytes, file.contentType ?? 'application/octet-stream', file.fileName ?? 'file');
}
