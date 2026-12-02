import Link from 'next/link';

/** Previous / next link at the foot of a guide page. */
export function PagerLink({ href, title, dir }: { href: string; title: string; dir: 'prev' | 'next' }) {
  return (
    <Link href={href} className="ug-pager-link" data-dir={dir} rel={dir}>
      <span className="ug-pager-dir">{dir === 'prev' ? '← Previous' : 'Next →'}</span>
      <span className="ug-pager-title ug-display">{title}</span>
    </Link>
  );
}
