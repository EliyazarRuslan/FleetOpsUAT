import EmptyState from '@/components/ui/EmptyState';

export function QueueRecoveryNotice({ count }: { count: number }) {
  if (count === 0) return null;
  return (
    <div className="card mx-4 mt-3 p-3 text-sm" role="status">
      <p className="font-semibold text-[var(--color-warning)]">Older unsent work needs recovery</p>
      <p className="mt-1">
        This phone has {count} saved item{count === 1 ? '' : 's'} from an earlier app version whose owner cannot be verified.
        Contact the office with this phone for recovery. Keep the app and browser storage intact;
        this work is preserved and will not be sent under your account.
      </p>
    </div>
  );
}

export function SyncedEmptyState({ legacyCount }: { legacyCount: number }) {
  return (
    <EmptyState
      tone="success"
      title={legacyCount > 0 ? 'No queued work for your account' : 'Your work is synced'}
      description={legacyCount > 0 ? 'Older saved items still need office recovery.' : 'Nothing is waiting for your account.'}
    />
  );
}
