'use client';

import { useState, type ReactNode } from 'react';
import { useSelectedLayoutSegment } from 'next/navigation';

/** The root layout sees the matched route group, including for nested pages. */
export default function DashboardThemeBoot({ children }: { children: ReactNode }) {
  const segment = useSelectedLayoutSegment();
  // Only the initial document needs a parser-blocking script. On soft navigation
  // useCachedTheme handles the change without React inserting a new script.
  const [initialSegment] = useState(segment);
  return initialSegment === '(dashboard)' ? children : null;
}
