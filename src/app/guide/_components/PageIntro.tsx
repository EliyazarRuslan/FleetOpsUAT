import type { ReactNode } from 'react';

/** Editorial page opener: gold kicker, Fraunces title, lead line. */
export function PageIntro({ kicker, title, lead, children }: { kicker: string; title: string; lead: string; children?: ReactNode }) {
  return (
    <header className="ug-intro">
      <p className="ug-kicker">{kicker}</p>
      <h1 className="ug-intro-title ug-display">{title}</h1>
      <p className="ug-lead">{lead}</p>
      {children}
    </header>
  );
}
