'use client';

import { useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { GROUP_LABELS, GROUP_ORDER } from '@/components/layout/nav-config';
import { BASICS_PAGE, GLOSSARY_PAGE, PHONE_PAGE, WELCOME_PAGE, type GuidePage } from '../_content/pages';
import { useGuideAccess } from './useGuideAccess';

interface Entry {
  path: string;
  title: string;
}

function Section({ label, entries, pathname, onPick }: { label?: string; entries: Entry[]; pathname: string; onPick: () => void }) {
  if (entries.length === 0) return null;
  return (
    <section className="ug-toc-section">
      {label && <h2 className="ug-eyebrow">{label}</h2>}
      <ul className="ug-toc-list">
        {entries.map((e) => (
          <li key={e.path}>
            <Link
              href={e.path}
              className="ug-toc-link"
              aria-current={pathname === e.path ? 'page' : undefined}
              onClick={onPick}
            >
              {e.title}
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}

const asEntry = (p: GuidePage): Entry => ({ path: p.path, title: p.title });

export default function GuideContents() {
  const { modules } = useGuideAccess();
  const pathname = usePathname() ?? '';
  const [open, setOpen] = useState(false);
  const close = () => setOpen(false);

  return (
    <div className="ug-contents" data-open={open ? 'true' : 'false'}>
      <button
        type="button"
        className="ug-contents-toggle"
        aria-expanded={open}
        aria-controls="ug-toc"
        onClick={() => setOpen((v) => !v)}
      >
        <span>Contents</span>
        <svg className="ug-icon ug-chevron" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
          <path d="m5 8 5 5 5-5" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </button>
      <nav id="ug-toc" aria-label="Guide contents" className="ug-toc">
        <Section entries={[asEntry(WELCOME_PAGE), asEntry(BASICS_PAGE)]} pathname={pathname} onPick={close} />
        {GROUP_ORDER.map((group) => (
          <Section
            key={group}
            label={GROUP_LABELS[group]}
            entries={modules.filter((m) => m.group === group).map((m) => ({ path: `/guide/${m.slug}`, title: m.title }))}
            pathname={pathname}
            onPick={close}
          />
        ))}
        <Section label="More" entries={[asEntry(PHONE_PAGE), asEntry(GLOSSARY_PAGE)]} pathname={pathname} onPick={close} />
      </nav>
    </div>
  );
}
