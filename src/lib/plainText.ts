import { z } from 'zod';

/** These operational fields accept text, never HTML. Keep values unencoded in
 * JSON/storage and rely on contextual escaping at render/export time. Encoding
 * on storage would double-encode React text and would not secure every sink.
 */
export function plainText(maxLength: number) {
  return z.string().max(maxLength).refine((value) => !/[<>]/u.test(value), {
    message: 'HTML markup is not allowed in this field',
  });
}

const jobTextFields = z.object({
  address: plainText(500).nullable().optional(),
  jobPic: plainText(255).nullable().optional(),
});

export function jobTextError(fields: Record<string, unknown>): string | null {
  const result = jobTextFields.safeParse(fields);
  return result.success ? null : `${result.error.issues[0].path.join('.')}: ${result.error.issues[0].message}`;
}
