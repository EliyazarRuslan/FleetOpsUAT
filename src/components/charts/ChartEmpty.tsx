import EmptyState from '@/components/ui/EmptyState';
import { CspDiv } from '@/components/security/Csp';

/** The no-data placeholder every chart shows, sized to the chart it replaces. */
export default function ChartEmpty({ height, className, description }: { height?: number; className?: string; description?: string }) {
  return (
    <CspDiv className={`flex items-center justify-center ${className ?? ''}`} style={height ? { height } : undefined}>
      <EmptyState compact bare title="No data" description={description} />
    </CspDiv>
  );
}
