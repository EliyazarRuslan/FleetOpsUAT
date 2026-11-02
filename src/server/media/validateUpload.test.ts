import { expect, it } from 'vitest';
import sharp from 'sharp';
import { InvalidMediaError, validateMobileUpload } from './validateUpload';

it.each(['jpeg', 'png', 'webp'] as const)('decodes a real %s, strips appended markup, and preserves its format', async (format) => {
  const image = await sharp({ create: { width: 2, height: 2, channels: 3, background: 'white' } }).toFormat(format).toBuffer();
  const validated = await validateMobileUpload(Buffer.concat([image, Buffer.from('<script>alert(1)</script>')]), `image/${format}`);
  expect(validated.mime).toBe(`image/${format}`);
  expect(validated.extension).toBe(format === 'jpeg' ? 'jpg' : format);
  expect(validated.buffer.includes(Buffer.from('<script>'))).toBe(false);
  expect((await sharp(validated.buffer).metadata()).format).toBe(format);
});

it('rejects a real image whose declared type does not match', async () => {
  const png = await sharp({ create: { width: 1, height: 1, channels: 3, background: 'white' } }).png().toBuffer();
  await expect(validateMobileUpload(png, 'image/jpeg')).rejects.toBeInstanceOf(InvalidMediaError);
});

it.each(['video/mp4', 'video/quicktime', 'video/webm', 'image/heic', 'image/webp'])('rejects markup disguised as %s', async (mime) => {
  await expect(validateMobileUpload(Buffer.from('<svg onload="alert(1)"/>'), mime)).rejects.toBeInstanceOf(InvalidMediaError);
});
