'use client';

import { GUIDE_MODULES } from '../_content/registry';
import { PagerLink } from './PagerLink';
import { useGuideAccess } from './useGuideAccess';

/** Amber note when the module is not in the reader's sidebar; the page still opens. */
export function ModuleAccessNote({ href }: { href: string }) {
  const { visibleHrefs } = useGuideAccess();
  if (visibleHrefs.has(href)) return null;
  return (
    <p className="ug-callout ug-callout-warn" role="note">
      <svg className="ug-callout-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
        <path d="M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM12 8v5M12 16h.01" strokeLinecap="round" />
      </svg>
      <span>Not in your menu — ask your admin if you need it.</span>
    </p>
  );
}

/** Previous / next module in the reader's own list (all modules if this one is hidden from them). */
export function ModulePager({ slug }: { slug: string }) {
  const { modules } = useGuideAccess();
  const list = modules.some((m) => m.slug === slug) ? modules : GUIDE_MODULES;
  const i = list.findIndex((m) => m.slug === slug);
  const prev = i > 0 ? list[i - 1] : undefined;
  const next = i >= 0 && i < list.length - 1 ? list[i + 1] : undefined;
  if (!prev && !next) return null;
  return (
    <nav className="ug-pager" aria-label="More modules">
      {prev ? <PagerLink href={`/guide/${prev.slug}`} title={prev.title} dir="prev" /> : <span />}
      {next ? <PagerLink href={`/guide/${next.slug}`} title={next.title} dir="next" /> : <span />}
    </nav>
  );
}
