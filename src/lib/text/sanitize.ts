// Shared text sanitising for user-supplied strings.

/**
 * C0 / DEL / C1 control characters become spaces. With keepNewlines, "\n" is
 * preserved (multi-line fields such as remarks); every other control is still stripped.
 */
export function stripControlChars(s: string, opts: { keepNewlines?: boolean } = {}): string {
  const re = opts.keepNewlines ? /[\u0000-\u0009\u000B-\u001F\u007F-\u009F]/g : /[\u0000-\u001F\u007F-\u009F]/g;
  return s.replace(re, ' ');
}
