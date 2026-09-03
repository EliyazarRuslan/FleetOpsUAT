import PageSkeleton, { SkeletonBlock } from '@/components/ui/PageSkeleton';

const PANELS = ['a', 'b', 'c'];

export default function Loading() {
  return (
    <PageSkeleton label="Loading self-collect">
      {PANELS.map((k) => (
        <SkeletonBlock key={k} className="h-32" />
      ))}
    </PageSkeleton>
  );
}
