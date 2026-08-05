interface StatTileProps {
  label: string;
  value: number | string;
}

/**
 * Summary tile for the mobile list screens — label above value, on the `.card`
 * surface. One recipe so a row of tiles reads the same on every screen.
 */
export default function StatTile({ label, value }: StatTileProps) {
  return (
    <div className="card flex flex-col gap-0.5 px-4 py-3">
      <span className="crm-caption">{label}</span>
      <span className="text-2xl font-bold tabular-nums text-[var(--color-charcoal)]">{value}</span>
    </div>
  );
}
