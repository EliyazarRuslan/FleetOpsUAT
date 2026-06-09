/**
 * Client-side image downsampling for mobile photo capture.
 * Mirrors the runner PhotoUploader: max edge 1600px, JPEG quality 0.8.
 * HEIC/HEIF are not reliably drawable in <canvas>, so they pass through raw.
 */

const MAX_EDGE_DEFAULT = 1600;
const QUALITY_DEFAULT = 0.8;

export async function downsampleImage(
  file: File,
  maxEdge: number = MAX_EDGE_DEFAULT,
  quality: number = QUALITY_DEFAULT,
): Promise<Blob> {
  if (!file.type.startsWith('image/') || file.type === 'image/heic' || file.type === 'image/heif') {
    return file;
  }
  try {
    const bitmap = await createImageBitmap(file);
    const scale = Math.min(1, maxEdge / Math.max(bitmap.width, bitmap.height));
    const w = Math.round(bitmap.width * scale);
    const h = Math.round(bitmap.height * scale);
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx) return file;
    ctx.drawImage(bitmap, 0, 0, w, h);
    return await new Promise<Blob>((res, rej) =>
      canvas.toBlob(
        (b) => (b ? res(b) : rej(new Error('canvas.toBlob failed'))),
        'image/jpeg',
        quality,
      ),
    );
  } catch {
    return file;
  }
}
