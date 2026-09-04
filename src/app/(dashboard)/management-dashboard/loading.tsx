import PageSkeleton, { SkeletonBlock } from '@/components/ui/PageSkeleton';

export default function Loading() {
  return (
    <PageSkeleton label="Loading management dashboard">
      <SkeletonBlock className="h-10 w-[26rem]" />
      <SkeletonBlock className="h-14 w-full" />
      <SkeletonBlock className="h-[132px]" />
      <SkeletonBlock className="h-[400px]" />
    </PageSkeleton>
  );
}
