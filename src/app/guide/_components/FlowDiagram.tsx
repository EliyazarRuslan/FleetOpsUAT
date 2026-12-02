import Link from 'next/link';
import { NAV_ITEMS } from '@/components/layout/nav-config';
import { PHONE_PAGE } from '../_content/pages';

interface FlowLink {
  href: string;
  label: string;
}

interface FlowNode {
  title: string;
  text: string;
  icon: string;
  links: FlowLink[];
}

const navLabel = (href: string, fallback: string) => NAV_ITEMS.find((i) => i.href === href)?.label ?? fallback;
const moduleLink = (href: string, fallback: string): FlowLink => ({ href: `/guide${href}`, label: navLabel(href, fallback) });

// Hand-drawn 24×24 strokes, matching the sidebar icon weight.
const ICONS = {
  call: 'M5 4h3.2l1.6 4-2.1 1.3a11 11 0 0 0 5 5l1.3-2.1 4 1.6V17a2 2 0 0 1-2 2A15 15 0 0 1 3 6a2 2 0 0 1 2-2z',
  recovery: 'M3 16V8h9v8M12 11h4l3 3v2h-7M6.5 18.5a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3zM16.5 18.5a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3z',
  workshop: 'M14.7 6.3a4 4 0 0 0-5.4 5.1L4 16.7 7.3 20l5.3-5.3a4 4 0 0 0 5.1-5.4l-2.4 2.4-2.6-.6-.6-2.6z',
  detailing: 'M4 5h16v14H4zM4 9h16M9 9v10M12 12.5h5M12 15.5h3',
  voucher: 'M7 3h10v18l-2-1.5L13 21l-2-1.5L9 21l-2-1.5zM10 8h4M10 11h4M9.5 15.5c1-1.2 1.8-1.2 2.5 0s1.5 1.2 2.5 0',
  claims: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM14.5 9.2c-.5-.8-1.4-1.2-2.5-1.2-1.4 0-2.5.8-2.5 1.9 0 2.6 5 1.3 5 4 0 1.1-1.1 1.9-2.5 1.9-1.1 0-2-.4-2.5-1.2M12 6.5V8m0 8v1.5',
} as const;

const FLOW: FlowNode[] = [
  { title: 'Call', text: 'A customer calls about a breakdown or accident.', icon: ICONS.call, links: [moduleLink('/recoveries', 'Recovery & Breakdown')] },
  { title: 'Recovery', text: 'An SRT goes out and brings the vehicle in.', icon: ICONS.recovery, links: [moduleLink('/recoveries', 'Recovery & Breakdown')] },
  { title: 'Workshop', text: 'The workshop repairs or services the vehicle.', icon: ICONS.workshop, links: [moduleLink('/workshop', 'Workshop')] },
  { title: 'Detailing', text: 'The CCE plans each visit on the board.', icon: ICONS.detailing, links: [moduleLink('/command-center', 'Command Center')] },
  { title: 'Voucher', text: 'The CCR signs the hand-over on the phone.', icon: ICONS.voucher, links: [{ href: PHONE_PAGE.path, label: PHONE_PAGE.title }] },
  {
    title: 'Claims',
    text: 'Claims are approved and incentives are paid.',
    icon: ICONS.claims,
    links: [moduleLink('/my-approvals', 'My Approvals'), moduleLink('/incentives', 'Incentives')],
  },
];

function Node({ node, index }: { node: FlowNode; index: number }) {
  const [primary, ...rest] = node.links;
  return (
    <li className="ug-flow-node">
      <span className="ug-flow-dot" aria-hidden="true">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
          <path d={node.icon} />
        </svg>
      </span>
      <span className="ug-flow-copy">
        <span className="ug-flow-num" aria-hidden="true">{String(index + 1).padStart(2, '0')}</span>
        <span className="ug-flow-title ug-display">{node.title}</span>
        <span className="ug-flow-text">{node.text}</span>
        <span className="ug-flow-links">
          <Link href={primary.href} className="ug-flow-link ug-flow-primary">
            {primary.label}
          </Link>
          {rest.map((l) => (
            <Link key={l.href} href={l.href} className="ug-flow-link">
              {l.label}
            </Link>
          ))}
        </span>
      </span>
    </li>
  );
}

/** Call → Recovery → Workshop → Detailing → Voucher → Claims, each step linked to the guide page that owns it. */
export function FlowDiagram() {
  return (
    <section className="ug-flow-wrap" aria-labelledby="ug-flow-h">
      <p className="ug-kicker">The big picture</p>
      <h2 id="ug-flow-h" className="ug-h2 ug-display">How a job flows</h2>
      <p className="ug-section-lead">Every job moves through these six stops. Pick one to read its guide.</p>
      <ol className="ug-flow">
        {FLOW.map((node, i) => (
          <Node key={node.title} node={node} index={i} />
        ))}
      </ol>
    </section>
  );
}
