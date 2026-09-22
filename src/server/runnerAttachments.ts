import sharp from 'sharp';
import { SignJWT, jwtVerify } from 'jose';
import { z } from 'zod';
import { getWebJwtSecret } from '@/lib/jwt-secrets';
import { PHOTO_KINDS, type PhotoKind } from '@/lib/photoStore';

const referenceSchema = z.object({
  jobId: z.string(), token: z.string(),
  kind: z.enum(PHOTO_KINDS as [PhotoKind, ...PhotoKind[]]),
  storageType: z.enum(['LOCAL', 'ONEDRIVE']),
  storagePath: z.string().min(1),
  mimeType: z.literal('image/jpeg'), sizeBytes: z.number().int().positive(),
});
type Attachment = z.infer<typeof referenceSchema>;

/** Decode and re-encode: MIME labels and file signatures alone are not validation. */
export async function sanitizeRunnerImage(bytes: Buffer): Promise<Buffer> {
  return sharp(bytes, { limitInputPixels: 40_000_000, failOn: 'warning' })
    .rotate().jpeg({ quality: 90 }).toBuffer();
}

export async function signRunnerAttachment(attachment: Attachment): Promise<string> {
  return new SignJWT(attachment).setProtectedHeader({ alg: 'HS256' })
    .setAudience('runner-attachment').setIssuedAt().setExpirationTime('30d').sign(getWebJwtSecret());
}

export async function verifyRunnerAttachment(ref: string, jobId: string, token: string): Promise<Attachment> {
  const { payload } = await jwtVerify(ref, getWebJwtSecret(), {
    algorithms: ['HS256'], audience: 'runner-attachment',
  });
  const attachment = referenceSchema.parse(payload);
  if (attachment.jobId !== jobId || attachment.token !== token) throw new Error('Attachment belongs to another runner job');
  return attachment;
}
