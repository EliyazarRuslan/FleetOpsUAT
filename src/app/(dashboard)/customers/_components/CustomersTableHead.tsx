const COLUMNS = ['Customer Name', 'Reg No', 'Code', 'Agreements', 'Salesperson', 'Contract End'] as const;

/** Column header shared by the live directory table and its loading skeleton. */
export default function CustomersTableHead() {
  return (
    <thead>
      <tr>
        {COLUMNS.map((label) => (
          <th key={label} className="px-4 py-3 text-left label-th">
            {label}
          </th>
        ))}
      </tr>
    </thead>
  );
}
