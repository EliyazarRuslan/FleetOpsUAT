import { Skeleton } from '@/components/ui/Skeleton';
import { TD } from '@/components/ui/table';
import CustomersTableHead, { CODE_COL } from './CustomersTableHead';

/**
 * Table-shaped skeleton for the customers directory.
 * Wrapped with `aria-hidden`/`role="presentation"` on every fake row/cell so
 * assistive tech does not announce "row 1 of 8, column 1, blank" while data
 * is still in flight.
 */
export default function CustomersSkeleton() {
  return (
    <output className="block" aria-busy="true" aria-label="Loading customers">
      {/* Mobile cards */}
      <div className="md:hidden divide-y divide-neutral-100" aria-hidden role="presentation">
        {Array.from({ length: 6 }).map((_, i) => (
          <div key={i} className="px-4 py-3 space-y-2">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0 flex-1 space-y-1.5">
                <Skeleton className="h-4 w-40 rounded" />
                <Skeleton className="h-3 w-24 rounded" />
              </div>
              <Skeleton className="h-5 w-8 rounded-md" />
            </div>
            <Skeleton className="h-3 w-32 rounded" />
          </div>
        ))}
      </div>
      {/* Desktop table */}
      <div className="crm-list-table hidden md:block">
        <table className="w-full text-sm" aria-hidden role="presentation">
          <CustomersTableHead />
          <tbody className="divide-y divide-neutral-100">
            {Array.from({ length: 8 }).map((_, i) => (
              <tr key={i}>
                <td className={TD}><Skeleton className="h-4 w-44 rounded" /></td>
                <td className={TD}><Skeleton className="h-4 w-24 rounded" /></td>
                <td className={`${TD} ${CODE_COL}`}><Skeleton className="h-4 w-16 rounded" /></td>
                <td className={TD}><Skeleton className="ml-auto h-4 w-6 rounded" /></td>
                <td className={TD}><Skeleton className="h-4 w-24 rounded" /></td>
                <td className={TD}><Skeleton className="h-4 w-20 rounded" /></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </output>
  );
}
