/**
 * Finds "box" styling in a TSX source string: card shells, bordered rounded
 * containers, card shadows and ring frames. Used to keep flat pages free of
 * boxes.
 *
 * Exemptions (`flat-allow:`):
 * - a `flat-allow:` comment on the same line skips that line;
 * - a `flat-allow:` comment on the line directly above skips ONLY that one
 *   next line — the line after it is checked again. Put the comment right
 *   above the className line of a legitimate control (input, button, pill,
 *   popover/dialog shell, draggable tile).
 * Comment-only lines are never checked.
 */

// A radius class (any size, or an arbitrary value) — not rounded-full (pills, avatars) or one-corner radii.
const ROUNDED = String.raw`(?<![\w-])rounded(?:-(?:xs|sm|md|lg|xl|2xl|3xl|\[[^\]"'\x60\s]+\]))?(?![\w-])`;
// A border class (frame or side); `--color-warm-border` inside a value, border-none and border-0 are not.
const BORDER = String.raw`(?<![\w-])border(?!\w|-(?:none|0)(?![\w-]))`;
// No quote between the two: both sit in the same class string.
const SAME_STRING = String.raw`[^"'\x60\n]*?`;

const PATTERNS: readonly RegExp[] = [
  /(?<=["'`\s])card(?=["'`\s])/g,
  /\bcc-card(?![\w-])/g,
  /\bcc-panel(?![\w-])/g,
  /\bcrm-card(?![\w-])/g,
  new RegExp(`${ROUNDED}${SAME_STRING}${BORDER}|${BORDER}${SAME_STRING}${ROUNDED}`, 'g'),
  /(?<=["'`\s])shadow-(?:xs|sm|md|lg|xl|2xl|\[var\(--shadow-card\)\])(?=["'`\s])/g,
  // A 1px ring used as a frame; a variant-prefixed ring (focus-visible:ring-1) is a focus ring.
  /(?<![\w:-])ring-1(?![\w-])/g,
];

// Checked only inside string literals: the bare word also reads as prose in JSX text.
const IN_STRING_PATTERNS: readonly RegExp[] = [/(?<=^|\s)shadow(?=\s|$)/g];

// One-line string literals ('…', "…", `…`).
const STRING_LITERAL = /(["'`])((?:(?!\1)[^\\\n]|\\.)*)\1/g;

// Lines that are only a comment: line comments, block-comment openers, JSX comments or JSDoc continuations.
const COMMENT_LINE = /^\s*(?:\/\/|\/\*|\*(?:\s|\/|$)|\{\/\*)/;

// A complete comment at the start of a line: `{/* … */}` or `/* … */`.
const LEADING_COMMENT = /^\s*(?:\{\/\*.*?\*\/\}|\/\*.*?\*\/)/;

export function findBoxClasses(source: string): string[] {
  const lines = source.split('\n');
  const found: string[] = [];
  lines.forEach((line, i) => {
    if (line.includes('flat-allow:') || (i > 0 && lines[i - 1].includes('flat-allow:'))) return;
    // Drop a comment that opens the line (`{/* note */} <div …>`) but keep the code after it.
    const code = line.replace(LEADING_COMMENT, '');
    if (COMMENT_LINE.test(code) || code.trim() === '') return;
    const hit = new Set<string>();
    for (const re of PATTERNS) {
      for (const m of code.matchAll(re)) hit.add(m[0]);
    }
    for (const lit of code.matchAll(STRING_LITERAL)) {
      for (const re of IN_STRING_PATTERNS) {
        for (const m of lit[2].matchAll(re)) hit.add(m[0]);
      }
    }
    found.push(...hit);
  });
  return found;
}
