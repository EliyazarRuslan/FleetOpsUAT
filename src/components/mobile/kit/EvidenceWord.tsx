import { cn } from '@/lib/utils';
import { SEMANTIC_TONE_CLASSES } from '@/components/ui/statusTones';
import type { StatusTone, StatusWord } from '@/lib/mobile/statusLanguage';

/** One glyph per tone so state never rests on colour alone. */
const TONE_PATH: Record<StatusTone, string> = {
  success: 'M4.5 12.75l6 6 9-13.5', // check — received
  info: 'M12 19.5v-15m0 0l-6 6m6-6l6 6', // arrow up — uploading
  warning: 'M8.25 1.5h7.5a1.5 1.5 0 011.5 1.5v18a1.5 1.5 0 01-1.5 1.5h-7.5a1.5 1.5 0 01-1.5-1.5V3a1.5 1.5 0 011.5-1.5zM12 18.75h.008', // phone — on this phone
  danger: 'M12 9v3.75m0 3.75h.008M21.75 12a9.75 9.75 0 11-19.5 0 9.75 9.75 0 0119.5 0z', // alert — needs retry / missing
  neutral: 'M12 21a9 9 0 100-18 9 9 0 000 18z', // empty circle — not taken
};

interface EvidenceWordProps {
  word: StatusWord;
  /** Optional count shown before the label, e.g. "3". */
  count?: number;
  className?: string;
}

/**
 * An evidence / capture status word as an icon + text pill. The icon and
 * label both carry the meaning; the one-sentence detail is for screen readers.
 */
export default function EvidenceWord({ word, count, className }: EvidenceWordProps) {
  return (
    <span
      className={cn(
        'inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full px-2 py-0.5 text-mobile-label font-semibold',
        SEMANTIC_TONE_CLASSES[word.tone],
        className,
      )}
    >
      <svg className="size-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} aria-hidden>
        <path strokeLinecap="round" strokeLinejoin="round" d={TONE_PATH[word.tone]} />
      </svg>
      {count != null && <span className="tabular-nums">{count}</span>}
      {word.label}
      <span className="sr-only">. {word.detail}</span>
    </span>
  );
}
