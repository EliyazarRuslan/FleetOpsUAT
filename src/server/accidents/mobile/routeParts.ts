// Request parsing shared by the mobile accident routes: multipart uploads,
// client ids, the CCR's stamp label, and pinning the statement's plate to its
// case (the form's vehicle number is never the client's to change).
import { NextResponse } from 'next/server';
import type { MobileUser } from '@prisma/client';
import { z } from 'zod';
import { inspectorLabel } from '@/app/api/mobile/photos/conditionUpload';
import type { SasDraft } from '@/lib/accidents/sasForm';
import { parseFormGps, type StampGps } from '@/server/vehicleCondition/stamp';
import type { Actor } from '../txn';
import { fail } from './http';

export const clientIdSchema = z.uuid();

export const actorOf = (user: MobileUser): Actor => ({ mobileUserId: user.id });

export const witnessName = (user: MobileUser): string => (user.fullName || user.email).trim().slice(0, 200);

export const stampLabel = (user: MobileUser): string => inspectorLabel(user.fullName, user.role);

const field = (form: FormData, name: string): string | undefined => {
  const v = form.get(name);
  return typeof v === 'string' && v.trim() ? v.trim() : undefined;
};

export interface UploadForm {
  bytes: Buffer;
  mime: string;
  fileName: string;
  fields: (name: string) => string | undefined;
  gps: StampGps | null;
}

/** The multipart body's `file` part and fields, or a 400 response. */
export async function readUploadForm(request: Request): Promise<UploadForm | NextResponse> {
  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return fail(400, 'Expected multipart/form-data');
  }
  const entry = form.get('file');
  if (!entry || typeof entry === 'string') return fail(400, 'Missing file');
  const file = entry as File;
  return {
    bytes: Buffer.from(await file.arrayBuffer()),
    mime: (file.type || 'application/octet-stream').toLowerCase(),
    fileName: (file.name || 'file').replace(/[^\w.-]+/g, '_').slice(0, 120),
    fields: (name) => field(form, name),
    gps: parseFormGps(form.get('lat'), form.get('lng'), form.get('accuracyM')),
  };
}

/** The case's plate wins over whatever the client sent in the accident section. */
export function pinPlate<F extends SasDraft | undefined>(form: F, vehicleNo: string | null): F {
  if (!form?.accident || !vehicleNo) return form;
  return { ...form, accident: { ...form.accident, vehicleNo } };
}

export const fileResponse = (bytes: Buffer, contentType: string, fileName: string) =>
  new NextResponse(new Uint8Array(bytes), {
    headers: {
      'Content-Type': contentType,
      'Content-Disposition': `inline; filename="${fileName.replace(/[^\w.-]+/g, '_')}"`,
      'Cache-Control': 'private, no-store',
      'X-Content-Type-Options': 'nosniff',
    },
  });
