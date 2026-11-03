import Button from '@/components/ui/Button';
import type { RecoveryDetail } from './types';

interface RecoveryLifecycleProps {
  detail: RecoveryDetail;
  accepting: boolean;
  updating: boolean;
  onAccept: () => void;
  onStatus: (s: 'ONSITE' | 'RECOVERED') => void;
}

function Panel({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section aria-label={title} className="card flex flex-col gap-3 p-4">
      <h2 className="m-0 text-mobile-body font-semibold text-charcoal">{title}</h2>
      {children}
    </section>
  );
}

/** Your recovery: the next field step (same actions and endpoints as before). */
function MyNextStep({ current, updating, onStatus }: { current: string; updating: boolean; onStatus: RecoveryLifecycleProps['onStatus'] }) {
  if (current === 'RECOVERED') {
    return (
      <p className="rounded-lg bg-emerald-50 px-3 py-2 text-mobile-support text-emerald-800">
        Recovered — incentive claimed automatically. File the Recoveries Form below to add
        details, photos and claims.
      </p>
    );
  }
  if (current === 'ONSITE') {
    return (
      <Button variant="primary" size="lg" className="w-full" onClick={() => onStatus('RECOVERED')} disabled={updating}>
        {updating ? 'Saving…' : 'Vehicle Recovered'}
      </Button>
    );
  }
  return (
    <>
      <p className="text-mobile-support text-neutral-600">
        Mark On Site when you reach the vehicle. Recovered also claims your incentive.
      </p>
      <div className="flex gap-2">
        <Button variant="command" size="lg" className="flex-1" onClick={() => onStatus('ONSITE')} disabled={updating}>
          I&apos;m On Site
        </Button>
        <Button variant="primary" size="lg" className="flex-1" onClick={() => onStatus('RECOVERED')} disabled={updating}>
          Recovered
        </Button>
      </div>
    </>
  );
}

/**
 * Pool ownership + the caller's next field action, under the header:
 *   unclaimed → Accept (first accept wins)
 *   mine      → On Site / Recovered; RECOVERED auto-claims the SRT incentive
 *   taken     → who holds it, and that progress is theirs to update
 */
export default function RecoveryLifecycle({ detail, accepting, updating, onAccept, onStatus }: RecoveryLifecycleProps) {
  if (detail.status?.toUpperCase() === 'RESOLVED') return null;

  if (!detail.assigneeName) {
    return (
      <Panel title="Open pool — unclaimed">
        <p className="text-mobile-support text-neutral-700">
          First to accept takes the job. Accepting puts it in your Jobs queue.
        </p>
        <Button variant="primary" size="lg" className="w-full font-bold" onClick={onAccept} disabled={accepting}>
          {accepting ? 'Accepting…' : 'Accept This Job'}
        </Button>
      </Panel>
    );
  }

  if (!detail.mine) {
    return (
      <Panel title={`Taken by ${detail.assigneeName}`}>
        <p className="text-mobile-support text-neutral-600">
          On Site and Recovered are updated by {detail.assigneeName}. You can still use the actions below.
        </p>
      </Panel>
    );
  }

  return (
    <Panel title="Your recovery — next step">
      <MyNextStep current={(detail.recoveryStatus ?? 'DISPATCHED').toUpperCase()} updating={updating} onStatus={onStatus} />
    </Panel>
  );
}
