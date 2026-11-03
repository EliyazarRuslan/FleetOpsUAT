// Read a request body without trusting Content-Length: bytes are counted as
// they stream in and the read is aborted as soon as the cap is passed, so a
// client that declares a small length but sends more can never make the
// server buffer an unbounded body.

/** The body bytes, or null when the stream passed `maxBytes` (the stream is cancelled). */
export async function readBodyCapped(
  body: ReadableStream<Uint8Array> | null,
  maxBytes: number,
): Promise<Uint8Array<ArrayBuffer> | null> {
  if (!body) return new Uint8Array(0);
  const reader = body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    // Sequential by nature: a stream yields one chunk at a time.
    // react-doctor-disable-next-line react-doctor/async-await-in-loop -- streaming read, one chunk at a time
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel().catch(() => {});
      return null;
    }
    chunks.push(value);
  }
  const out = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return out;
}
