import { TH } from '@/components/ui/table';
import { cn } from '@/lib/utils';

// Below xl (1024px viewport) the code stacks under the customer name so the
// table fits its card; it gets its own column from xl.
export const CODE_COL = 'hidden xl:table-cell';

const COLUMNS = [
  { label: 'Customer', className: 'w-[13rem] xl:w-[15rem]' },
  { label: 'Reg no', className: 'min-w-[8rem]' },
  { label: 'Code', className: CODE_COL },
  { label: 'Agreements', className: 'text-right' },
  { label: 'Salesperson', className: '' },
  { label: 'Contract end', className: '' },
] as const;

/** Column header shared by the live directory table and its loading skeleton. */
export default function CustomersTableHead() {
  return (
    <thead>
      <tr>
        {COLUMNS.map((col) => (
          <th key={col.label} scope="col" className={cn(TH, col.className)}>
            {col.label}
          </th>
        ))}
      </tr>
    </thead>
  );
}
