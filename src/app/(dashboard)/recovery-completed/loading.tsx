import PageSkeleton, { SkeletonBlock } from '@/components/ui/PageSkeleton';

const PANELS = ['a', 'b', 'c', 'd'];

export default function Loading() {
  return (
    <PageSkeleton label="Loading recovery completed">
      {PANELS.map((k) => (
        <SkeletonBlock key={k} className="h-32" />
      ))}
    </PageSkeleton>
  );
}
