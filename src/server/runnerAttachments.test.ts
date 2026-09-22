import { beforeEach, expect, it, vi } from 'vitest';
import sharp from 'sharp';
import { sanitizeRunnerImage, signRunnerAttachment, verifyRunnerAttachment } from './runnerAttachments';
beforeEach(() => vi.stubEnv('JWT_SECRET', 's'.repeat(40)));
it('decodes valid images and removes appended non-image data', async () => {
 const png = await sharp({ create: { width: 2, height: 2, channels: 3, background: 'white' } }).png().toBuffer();
 const clean = await sanitizeRunnerImage(Buffer.concat([png, Buffer.from('<script>marker</script>')]));
 expect((await sharp(clean).metadata()).format).toBe('jpeg'); expect(clean.includes(Buffer.from('<script>'))).toBe(false);
});
it('rejects malformed image bytes', async () => { await expect(sanitizeRunnerImage(Buffer.from('<html>bad</html>'))).rejects.toThrow(); });
it('binds stored metadata to both the full token and job', async () => {
 const meta = { jobId: 'job-a', token: 'runner-a', kind: 'EXPENSE_VEH' as const, storageType: 'LOCAL' as const, storagePath: 'runner/photo.jpg', mimeType: 'image/jpeg' as const, sizeBytes: 123 };
 const ref = await signRunnerAttachment(meta);
 await expect(verifyRunnerAttachment(ref, 'job-a', 'runner-a')).resolves.toEqual(meta);
 await expect(verifyRunnerAttachment(ref, 'job-b', 'runner-a')).rejects.toThrow();
 await expect(verifyRunnerAttachment(ref, 'job-a', 'runner-b')).rejects.toThrow();
 await expect(verifyRunnerAttachment(ref.slice(0, -6) + 'forged', 'job-a', 'runner-a')).rejects.toThrow();
});
