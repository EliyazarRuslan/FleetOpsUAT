/** Leading run-order header: a muted "#" that explains itself on hover. */
export default function RunOrderTh() {
  return (
    <th className="label-th w-10 py-2 pl-2 pr-0 text-left" title="Run order — the sequence every CCE sees">
      <span aria-hidden="true">#</span>
      <span className="sr-only">Run order</span>
    </th>
  );
}
