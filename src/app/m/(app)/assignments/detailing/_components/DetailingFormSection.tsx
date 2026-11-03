import type { ReactNode } from 'react';
import FormSection from '@/components/mobile/kit/FormSection';
import { SECTION_TITLE, sectionDomId, type DetailingSectionId, type SectionView } from '../_lib/sectionStatus';

/** Rendered alone (no state from the page, e.g. in a unit test) a section is simply open. */
const STANDALONE: SectionView = { status: 'optional', summary: null, defaultOpen: true };

/** A detailing / Recovery Form section — the kit FormSection with this form's ids and titles. */
export default function DetailingFormSection({
  id,
  view,
  peek,
  children,
}: {
  id: DetailingSectionId;
  view?: SectionView;
  /** Shown under the closed header (e.g. the customer's call button). */
  peek?: ReactNode;
  children: ReactNode;
}) {
  const v = view ?? STANDALONE;
  return (
    <FormSection
      id={sectionDomId(id)}
      title={SECTION_TITLE[id]}
      status={v.status}
      summary={v.summary}
      statusText={v.statusText}
      defaultOpen={v.defaultOpen}
      peek={peek}
    >
      {children}
    </FormSection>
  );
}
