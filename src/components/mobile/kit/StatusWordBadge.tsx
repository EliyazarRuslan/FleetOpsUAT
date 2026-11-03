import StatusBadge from '@/components/ui/StatusBadge';
import type { StatusWord } from '@/lib/mobile/statusLanguage';

interface StatusWordBadgeProps {
  word: StatusWord;
  className?: string;
}

/**
 * A `statusLanguage` word rendered as the shared StatusBadge. The tone is
 * never the only signal: the label is always text, and the one-sentence
 * detail is available to screen readers.
 */
export default function StatusWordBadge({ word, className }: StatusWordBadgeProps) {
  return (
    <StatusBadge tone={word.tone} size="sm" className={className}>
      {word.label}
      <span className="sr-only">. {word.detail}</span>
    </StatusBadge>
  );
}
