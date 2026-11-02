'use client';

import { useSyncExternalStore, type ComponentPropsWithRef } from 'react';
// react-doctor-disable-next-line react-doctor/prefer-dynamic-import -- thin CSP wrapper rendered only inside chart components that already import recharts statically; deferring this one import would not split recharts out of any bundle
import { ResponsiveContainer } from 'recharts';
import { Csp } from '@/components/security/Csp';

const subscribe = () => () => {};
const getClientSnapshot = () => true;
const getServerSnapshot = () => false;

/** Reserve chart space during SSR without Recharts' literal style attributes. */
export default function CspResponsiveContainer(props: ComponentPropsWithRef<typeof ResponsiveContainer>) {
  const mounted = useSyncExternalStore(subscribe, getClientSnapshot, getServerSnapshot);

  if (mounted) return <ResponsiveContainer {...props} />;

  const { id, className, style, width = '100%', height = '100%', minWidth = 0, minHeight, maxHeight, aspect } = props;
  const aspectHeight = aspect && aspect > 0 && typeof width === 'number' ? width / aspect : undefined;

  return (
    <Csp.div
      id={id == null ? undefined : String(id)}
      className={['recharts-responsive-container', className].filter(Boolean).join(' ')}
      style={{
        ...style,
        width,
        height: aspectHeight == null ? height : Math.min(aspectHeight, maxHeight ?? Infinity),
        minWidth,
        minHeight,
        maxHeight,
      }}
    />
  );
}
