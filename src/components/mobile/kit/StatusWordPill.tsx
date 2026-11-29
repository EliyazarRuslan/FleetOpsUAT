import type { StatusWord } from '@/lib/mobile/statusLanguage';
import TonePill from './TonePill';

/** A `statusLanguage` word as a phone v2 pill; the one-sentence detail is read to screen readers. */
export default function StatusWordPill({ word, className }: { word: StatusWord; className?: string }) {
  return (
    <TonePill tone={word.tone} className={className}>
      {word.label}
      <span className="sr-only">. {word.detail}</span>
    </TonePill>
  );
}
