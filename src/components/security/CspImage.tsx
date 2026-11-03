'use client';

import { getImageProps, type ImageProps } from 'next/image';
import { useEffect, useImperativeHandle, useRef, useState, type Ref } from 'react';
import { Csp } from '@/components/security/Csp';

// getImageProps does not remove blur placeholders. Current FleetOps callers use
// the empty placeholder; keep that boundary explicit instead of leaving a blur
// background permanently attached to loaded images.
export type CspImageProps = Omit<ImageProps, 'placeholder' | 'blurDataURL'> & {
  placeholder?: 'empty';
  ref?: Ref<HTMLImageElement>;
};

/** Keep Next image optimization and SSR sizing without an inline style attribute. */
export default function CspImage({ ref, onLoad, onLoadingComplete, onError, ...input }: CspImageProps) {
  const { props: { style, ...attributes } } = getImageProps(input);
  const imageRef = useRef<HTMLImageElement>(null);
  const lastEventSource = useRef<string | undefined>(undefined);
  const [failedSrc, setFailedSrc] = useState<string>();
  const imageStyle = failedSrc === attributes.src ? { ...style, color: input.style?.color } : style;

  useImperativeHandle(ref, () => imageRef.current!, []);
  useEffect(() => {
    const image = imageRef.current;
    // Native load/error events may finish before hydration attaches handlers.
    // Replay that settled result once without making another image request.
    if (image?.complete && lastEventSource.current !== image.src) {
      image.dispatchEvent(new Event(image.naturalWidth > 0 ? 'load' : 'error'));
    }
  }, [attributes.src]);

  return (
    <Csp.img
      {...attributes}
      ref={imageRef}
      style={imageStyle}
      data-nimg={input.fill || input.layout === 'fill' ? 'fill' : '1'}
      onLoad={(event) => {
        lastEventSource.current = event.currentTarget.src;
        onLoad?.(event);
        onLoadingComplete?.(event.currentTarget);
      }}
      onError={(event) => {
        lastEventSource.current = event.currentTarget.src;
        setFailedSrc(attributes.src);
        onError?.(event);
      }}
    />
  );
}
