import Link from 'next/link';
import { GROUP_LABELS, NAV_ITEMS } from '@/components/layout/nav-config';
import type { GuideModule } from '../_content/types';

/** The module's sidebar icon, drawn from the same path the app's menu uses. */
export function NavIcon({ href, className }: { href: string; className?: string }) {
  const d = NAV_ITEMS.find((i) => i.href === href)?.icon;
  if (!d) return null;
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={d} />
    </svg>
  );
}

/** A module in the "Your first day" grid. `featured` is the first, larger card. */
export function ModuleCard({ module, featured = false }: { module: GuideModule; featured?: boolean }) {
  return (
    <Link href={`/guide/${module.slug}`} className="ug-card" data-featured={featured ? 'true' : 'false'}>
      <span className="ug-card-top">
        <span className="ug-card-icon"><NavIcon href={module.href} /></span>
        <span className="ug-card-group">{featured ? 'Start here' : GROUP_LABELS[module.group]}</span>
      </span>
      <span className="ug-card-title ug-display">{module.title}</span>
      {module.purpose ? <span className="ug-card-purpose">{module.purpose}</span> : null}
      {featured ? <NavIcon href={module.href} className="ug-card-mark" /> : null}
      <span className="ug-card-cta">
        Read the guide
        <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
          <path d="M4 10h11m-4-4 4 4-4 4" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </span>
    </Link>
  );
}
