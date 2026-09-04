import PageSkeleton, { SkeletonBlock } from '@/components/ui/PageSkeleton';

export default function Loading() {
  return (
    <PageSkeleton label="Loading breakdown roster">
      <SkeletonBlock className="h-10 w-72" />
      <SkeletonBlock className="h-9 w-full sm:w-96" />
      <SkeletonBlock className="h-16" />
      <SkeletonBlock className="h-[520px]" />
    </PageSkeleton>
  );
}
