import type { GuideTourSection } from '../_content/types';
import { tourIds } from '../_lib/anchors';
import { TourSection } from './TourSection';

interface Props {
  tours: readonly GuideTourSection[];
  /** Module href for the desktop frame's address bar. */
  href?: string;
  /** Page prefix for every id, when several guides share one page (print). */
  idPrefix?: string;
  headingLevel?: 2 | 3;
  /** Print loads every shot eagerly; pages load only the first. */
  eagerAll?: boolean;
}

/** Tour sections in order, with "Tour n of m" eyebrows and collision-safe anchors. */
export function TourList({ tours, href, idPrefix = '', headingLevel = 2, eagerAll = false }: Props) {
  const ids = tourIds(tours, idPrefix);
  return (
    <>
      {tours.map((t, i) => (
        <TourSection
          key={ids[i]}
          id={ids[i]}
          section={t}
          href={href}
          eager={eagerAll || i === 0}
          eyebrow={tours.length > 1 ? `Tour ${i + 1} of ${tours.length}` : 'Tour'}
          headingLevel={headingLevel}
          idPrefix={idPrefix}
        />
      ))}
    </>
  );
}
