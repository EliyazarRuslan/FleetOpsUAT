import EmptyState from '@/components/ui/EmptyState';

/** The no-data placeholder every chart shows, sized to the chart it replaces. */
export default function ChartEmpty({ height, className }: { height?: number; className?: string }) {
  return (
    <div className={`flex items-center justify-center ${className ?? ''}`} style={height ? { height } : undefined}>
      <EmptyState compact bare title="No data" />
    </div>
  );
}
