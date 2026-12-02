'use client';

import GuideContents from './GuideContents';
import GuideHeader from './GuideHeader';

export default function GuideShell({ children }: { children: React.ReactNode }) {
  return (
    <div className="ug-shell">
      <a href="#ug-main" className="ug-skip">Skip to content</a>
      <GuideHeader />
      <div className="ug-body">
        <aside className="ug-aside">
          <GuideContents />
        </aside>
        <main id="ug-main" className="ug-main">{children}</main>
      </div>
    </div>
  );
}
