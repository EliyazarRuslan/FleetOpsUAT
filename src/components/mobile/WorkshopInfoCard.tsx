import SummaryCard, { type SummaryFact } from '@/components/mobile/kit/SummaryCard';
import { WORKSHOP_INFO_FIELDS, telHref, type WorkshopInfo } from '@/lib/mobile/workshopInfo';

interface WorkshopInfoCardProps {
  /** The plate's workshop information; null/undefined when there is none to show. */
  info: WorkshopInfo | null | undefined;
  /** The typed plate was found (live or in the offline fleet cache). */
  plateFound: boolean;
  online: boolean;
}

function factsFor(info: WorkshopInfo): SummaryFact[] {
  return WORKSHOP_INFO_FIELDS.map(({ key, label }) => {
    const value = info[key];
    const href = key === 'towPhone' ? telHref(value) : null;
    return {
      label,
      value: href ? (
        <a href={href} className="interactive font-semibold text-[var(--color-primary-accessible)] underline">
          {value}
        </a>
      ) : (
        value
      ),
    };
  });
}

/**
 * Read-only Workshop information for the typed plate — what the SRT reads
 * before deciding where the vehicle goes (the Jotform "Workshop Information"
 * block). Fills nothing; Tow Phone is tap-to-call. Offline the fleet cache has
 * no workshop data, so a found plate gets a one-line note instead.
 */
export default function WorkshopInfoCard({ info, plateFound, online }: WorkshopInfoCardProps) {
  if (info) return <SummaryCard title="Workshop information" facts={factsFor(info)} />;
  if (plateFound && !online) {
    return (
      <p className="m-0 text-mobile-support text-neutral-500">
        Workshop information shows once you are back online.
      </p>
    );
  }
  return null;
}
