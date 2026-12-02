'use client';

import Link from 'next/link';
import GuideSearch from './GuideSearch';
import { useGuideAccess } from './useGuideAccess';

function Mark() {
  return (
    <span className="ug-mark" aria-hidden="true">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
        <path d="M5 17V7h10M5 12h7" />
        <circle cx="18" cy="17" r="1.4" fill="currentColor" stroke="none" />
      </svg>
    </span>
  );
}

export default function GuideHeader() {
  const { showAll, setShowAll } = useGuideAccess();
  return (
    <header className="ug-header">
      <div className="ug-header-inner">
        <Link href="/guide" className="ug-brand" aria-label="FleetOps User Guide home">
          <Mark />
          <span className="ug-brand-text">
            <span className="ug-brand-name">FleetOps</span>
            <span className="ug-brand-sub">User Guide</span>
          </span>
        </Link>
        <GuideSearch />
        <div className="ug-header-tools">
          <button
            type="button"
            role="switch"
            aria-checked={showAll}
            className="ug-switch"
            onClick={() => setShowAll(!showAll)}
          >
            <span className="ug-switch-track" aria-hidden="true"><span className="ug-switch-thumb" /></span>
            <span>Show all modules</span>
          </button>
          <Link href="/guide/print" className="ug-header-link">Print</Link>
          <Link href="/" className="ug-header-link ug-header-back">Back to FleetOps</Link>
        </div>
      </div>
    </header>
  );
}
