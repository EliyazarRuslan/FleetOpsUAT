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

// A tinted background: a status token or a Tailwind `-50`/`-100` wash.
const TINT = String.raw`(?<![\w:-])bg-(?:\[var\(--status-[\w-]+\)\]|(?:red|amber|yellow|orange|green|emerald|blue|sky|rose)-(?:50|100))(?![\w-])`;

const PATTERNS: readonly RegExp[] = [
  /\bcc-card(?![\w-])/g,
  /\bcc-panel(?![\w-])/g,
  /\bcrm-card(?![\w-])/g,
  new RegExp(`${ROUNDED}${SAME_STRING}${BORDER}|${BORDER}${SAME_STRING}${ROUNDED}`, 'g'),
  // A borderless rounded tinted box (rounded-full pills and badges are not matched by ROUNDED).
  new RegExp(`${ROUNDED}${SAME_STRING}${TINT}|${TINT}${SAME_STRING}${ROUNDED}`, 'g'),
  // Also variant-prefixed (hover:shadow-md, md:shadow-sm) and opacity forms (shadow-md/20); shadow-none is not a shadow.
  /(?<=["'`\s])(?:[^\s"'`:]+:)*!?shadow-(?:xs|sm|md|lg|xl|2xl|\[var\(--shadow-card\)\])(?:\/\d+)?!?(?=["'`\s])/g,
  // A 1px ring used as a frame; a variant-prefixed ring (focus-visible:ring-1) is a focus ring.
  /(?<![\w:-])ring-1(?![\w-])/g,
];

// Checked only inside string literals: the bare word also reads as prose in JSX text.
const IN_STRING_PATTERNS: readonly RegExp[] = [/(?<=^|\s)shadow(?=\s|$)/g];

// `card` as a class token. Only a literal in a class context counts, so prose ("rate card") never matches.
const CARD_TOKEN = /(?<=^|\s)card(?=\s|$)/g;
const CLASS_CONTEXT = /(?:\bclassName|\bclass)\s*=\s*\{?\s*$|\b(?:cn|clsx|cx|twMerge|cva)\(\s*(?:[^()]*,\s*)?$/;
// A literal alone on its line (an argument of a multi-line cn(...) call or a class array).
const STANDALONE_LITERAL = /^\s*(?:[\w$.]+:\s*)?$/;

// One-line string literals ('…', "…", `…`).
const STRING_LITERAL = /(["'`])((?:(?!\1)[^\\\n]|\\.)*)\1/g;

// Lines that are only a comment: line comments, block-comment openers, JSX comments or JSDoc continuations.
const COMMENT_LINE = /^\s*(?:\/\/|\/\*|\*(?:\s|\/|$)|\{\/\*)/;

// A complete comment at the start of a line: `{/* … */}` or `/* … */`.
const LEADING_COMMENT = /^\s*(?:\{\/\*.*?\*\/\}|\/\*.*?\*\/)/;

function isClassContext(before: string, after: string): boolean {
  if (CLASS_CONTEXT.test(before)) return true;
  // `cond && 'card'` / `cond ? 'card' : ''` inside a className expression on the same line.
  if (/(?:\bclassName|\bclass)\s*=\s*\{[^}]*$/.test(before)) return true;
  return STANDALONE_LITERAL.test(before) && /^\s*[,)]?\s*$/.test(after);
}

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
      if (isClassContext(code.slice(0, lit.index), code.slice((lit.index ?? 0) + lit[0].length))) {
        for (const m of lit[2].matchAll(CARD_TOKEN)) hit.add(m[0]);
      }
    }
    found.push(...hit);
  });
  return found;
}
