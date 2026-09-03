import PageSkeleton, { SkeletonBlock } from '@/components/ui/PageSkeleton';

const STAT_CARDS = ['a', 'b', 'c', 'd'];

export default function Loading() {
  return (
    <PageSkeleton label="Loading customer charges">
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4" aria-hidden>
        {STAT_CARDS.map((k) => (
          <SkeletonBlock key={k} className="h-24" />
        ))}
      </div>
      <SkeletonBlock className="h-72" />
    </PageSkeleton>
  );
}
