'use client';

import { useEffect, useState, type RefObject } from 'react';

export interface PopoverPosition {
  left: number;
  top: number;
  width: number;
}

/**
 * Where a floating suggestions table sits: as wide as the panel (`sectionRef`),
 * just under the input `inputId`, kept inside the viewport. Follows resizes and
 * scrolls while `inputId` is set.
 */
export function useAnchoredPopover(sectionRef: RefObject<HTMLElement | null>, inputId: string | null): PopoverPosition | null {
  const [position, setPosition] = useState<PopoverPosition | null>(null);

  useEffect(() => {
    if (!inputId) return;
    const anchorId = inputId;

    function updatePosition() {
      const section = sectionRef.current;
      const input = document.getElementById(anchorId);
      if (!section || !input) return;
      const sectionRect = section.getBoundingClientRect();
      const inputRect = input.getBoundingClientRect();
      const width = Math.min(sectionRect.width || 724, window.innerWidth - 16);
      setPosition({
        left: Math.max(8, Math.min(sectionRect.left, window.innerWidth - width - 8)),
        top: inputRect.bottom + 4,
        width,
      });
    }

    updatePosition();
    window.addEventListener('resize', updatePosition);
    window.addEventListener('scroll', updatePosition, true);
    return () => {
      window.removeEventListener('resize', updatePosition);
      window.removeEventListener('scroll', updatePosition, true);
    };
  }, [sectionRef, inputId]);

  return position;
}
