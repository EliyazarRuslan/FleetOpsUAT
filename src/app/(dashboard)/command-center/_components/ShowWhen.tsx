import type { ReactNode } from 'react';

/** Renders its children only when `when` holds — keeps the page's KPI and
 *  Needs-you section gating out of its own control flow. */
export default function ShowWhen({ when, children }: { when: boolean; children: ReactNode }) {
  return when ? <>{children}</> : null;
}
