'use client';

import type { CSSProperties } from 'react';
import { useCspStyle } from '@/components/security/CspStyleProvider';
import type { THEME_PREVIEWS } from '@/lib/theme/previews.generated';
import type { ThemeId } from '@/lib/theme/recipes';
import type { ResolvedMode } from '@/lib/theme/theme';

type ThemePreview = (typeof THEME_PREVIEWS)[ThemeId][ResolvedMode];

export function MiniPage({ preview }: { preview: ThemePreview }) {
  const colors = useCspStyle({
    '--tp-chrome': preview.chrome,
    '--tp-page': preview.page,
    '--tp-surface': preview.surface,
    '--tp-accent': preview.accent,
    '--tp-line': preview.line,
    '--tp-radius': preview.radius + 'px',
  } as CSSProperties);

  return (
    <span aria-hidden="true" className={`tp-mini ${colors}`}>
      <span className="tp-card">
        <span className="tp-bar" />
        <span className="tp-line" />
        <span className="tp-line" />
      </span>
    </span>
  );
}
