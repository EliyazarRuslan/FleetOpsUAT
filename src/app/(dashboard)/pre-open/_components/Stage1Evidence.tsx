'use client';

import { useCallback, useMemo } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import EmptyState from '@/components/ui/EmptyState';
import StatusBadge, { type StatusTone } from '@/components/ui/StatusBadge';
import { TD, TH } from '@/components/ui/table';
import { useModulePermissions } from '@/hooks/useModulePermissions';
import { ALL_WHEELS, WHEEL_LABEL, type TyreFlag, type Wheel } from '@/lib/preopen/tyres';
import { cn } from '@/lib/utils';
import { PREOPEN_TEMPLATE } from '@/lib/vehicleVouchers/preopenTemplate';
import CheckDetailBody from '../../vehicle-checks/_components/CheckDetailBody';
import { PhotoGrid } from '../../vehicle-checks/_components/DetailSections';
import type { CheckPhoto } from '../../vehicle-checks/_lib/types';
import type { PreopenCheckDetail } from '../_lib/api';
import PreopenSection from './PreopenSection';

type Stage1Section = PreopenCheckDetail['formSections'][number];
type Stage1Field = Stage1Section['fields'][number];
type PreopenActionRow = PreopenCheckDetail['actions'][number];

interface Answer {
  id: string;
  label: string;
  value: string;
  detail: string | null;
}

const TYRES_SECTION = 'tyres';
const ITEMS_SECTION = 'action-items';
/** Select answers that need no work; anything else on a select is shown. */
const OK_CODES: ReadonlySet<string> = new Set(['OK', 'NO', 'NONE', 'PRESENT']);
const SELECT_KINDS: ReadonlySet<string> = new Set(['select', 'selectDetail']);
/** `<section>.<field>` of every select on the template (text fields such as the plate are not answers). */
const SELECT_FIELDS: ReadonlySet<string> = new Set(
  PREOPEN_TEMPLATE.sections.flatMap((s) => s.fields.filter((f) => SELECT_KINDS.has(f.kind)).map((f) => `${s.key}.${f.key}`)),
);

const FLAG_LABEL: Readonly<Record<TyreFlag, string>> = {
  AGE: 'Over age',
  LEGAL: 'Below legal tread',
  REPLACE_SOON: 'Replace soon',
  SIDEWALL: 'Sidewall damage',
};
const FLAG_TONE: Readonly<Record<TyreFlag, StatusTone>> = { AGE: 'warning', LEGAL: 'danger', REPLACE_SOON: 'warning', SIDEWALL: 'danger' };
const TYRE_REF = /^tyre:(FL|FR|RL|RR|SP):(AGE|LEGAL|REPLACE_SOON|SIDEWALL)$/;
const ITEM_ANGLE = /^ITEM-(\d+)$/;

/** Stable option code → sentence case ("NEEDS_CLEANING" → "Needs cleaning"); "OK" stays. */
function humanize(code: string): string {
  if (code === 'OK') return code;
  const words = code.toLowerCase().replace(/_/g, ' ');
  return words.charAt(0).toUpperCase() + words.slice(1);
}

const isFlagged = (sectionKey: string, f: Stage1Field): boolean =>
  f.value !== null && SELECT_FIELDS.has(`${sectionKey}.${f.key}`) && !OK_CODES.has(f.value.toUpperCase());

/** Pure: the select answers that need work, in template order (tyres have their own table). */
function flaggedAnswers(sections: readonly Stage1Section[]): Answer[] {
  return sections
    .filter((s) => s.key !== TYRES_SECTION && s.key !== ITEMS_SECTION)
    .flatMap((s) => s.fields.filter((f) => isFlagged(s.key, f)).map((f) => ({
      id: `${s.key}.${f.key}`, label: f.label, value: humanize(f.value ?? ''), detail: f.detail,
    })));
}

/** Pure: the free-text extra items the field staff wrote. */
function extraItems(sections: readonly Stage1Section[]): Stage1Field[] {
  return sections.find((s) => s.key === ITEMS_SECTION)?.fields.filter((f) => f.value !== null) ?? [];
}

interface TyreRow {
  wheel: Wheel;
  dot: string | null;
  tread: string | null;
  sidewall: string | null;
  flags: TyreFlag[];
}

/** Pure: one row per wheel from the tyre answers, with the flags derivation raised for it. */
function tyreRows(sections: readonly Stage1Section[], actions: readonly PreopenActionRow[]): TyreRow[] {
  const fields = sections.find((s) => s.key === TYRES_SECTION)?.fields ?? [];
  const value = (key: string) => fields.find((f) => f.key === key)?.value ?? null;
  const flags = actions.flatMap((a) => {
    const m = TYRE_REF.exec(a.fieldRef ?? '');
    return m ? [{ wheel: m[1] as Wheel, flag: m[2] as TyreFlag }] : [];
  });
  return ALL_WHEELS.map((wheel) => ({
    wheel,
    dot: value(`dot${wheel}`),
    tread: value(`tread${wheel}`),
    sidewall: value(`sidewall${wheel}`),
    flags: flags.filter((f) => f.wheel === wheel).map((f) => f.flag),
  }));
}

function itemCaption(p: CheckPhoto): string {
  const m = ITEM_ANGLE.exec(p.angle ?? '');
  return m ? `Extra item ${m[1]}` : 'Extra item';
}

const NO_NUMBERS: ReadonlyMap<string, number> = new Map();

function AnswersSection({ view }: { view: PreopenCheckDetail }) {
  const answers = useMemo(() => flaggedAnswers(view.formSections), [view.formSections]);
  const items = useMemo(() => extraItems(view.formSections), [view.formSections]);
  const count = answers.length + items.length;
  return (
    <PreopenSection title="Stage 1 answers" aside={<span className="text-xs tabular-nums text-neutral-500">{count} to look at</span>}>
      {count === 0 && <EmptyState compact bare tone="success" title="Everything was OK on the phone" />}
      {answers.length > 0 && (
        <dl className="flex flex-col divide-y divide-[var(--color-warm-border)]">
          {answers.map((a) => (
            <div key={a.id} className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 py-2 first:pt-0 last:pb-0">
              <dt className="text-sm text-ink">{a.label}</dt>
              <dd className="flex flex-wrap items-baseline gap-2 text-sm text-neutral-600">
                <StatusBadge tone="warning" size="sm">{a.value}</StatusBadge>
                {a.detail && <span>· {a.detail}</span>}
              </dd>
            </div>
          ))}
        </dl>
      )}
      {items.length > 0 && (
        <div className="flex flex-col gap-1">
          <h4 className="label-th">Extra items</h4>
          <ul className="flex flex-col gap-1 text-sm">
            {items.map((f) => (
              <li key={f.key} className="flex flex-col">
                <span className="text-xs text-neutral-500">{f.label}</span>
                <span className="whitespace-pre-line text-ink">{f.value}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </PreopenSection>
  );
}

function TyreTable({ view }: { view: PreopenCheckDetail }) {
  const rows = useMemo(() => tyreRows(view.formSections, view.actions), [view.formSections, view.actions]);
  return (
    <PreopenSection title="Tyres">
      {/* Phones: the five columns run wider than the card. The table keeps its
          width and scrolls (focusable, so the arrow keys pan it too); the fade
          and the hint say so instead of slicing a column silently. */}
      <div className="relative">
        <div role="region" aria-label="Tyres table" tabIndex={0} className="overflow-x-auto rounded-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus">
          <TyreRows rows={rows} />
        </div>
        <div data-testid="tyres-fade" aria-hidden="true" className="pointer-events-none absolute inset-y-0 right-0 w-6 bg-linear-to-l from-surface-raised to-transparent sm:hidden" />
      </div>
      <p className="text-xs text-neutral-500 sm:hidden">Scroll sideways for every column →</p>
    </PreopenSection>
  );
}

function TyreRows({ rows }: { rows: readonly TyreRow[] }) {
  return (
    <table className="w-full min-w-[22rem] text-sm">
      <thead className="bg-[var(--color-muted-bg)]">
        <tr>{['Wheel', 'DOT', 'Tread', 'Sidewall', 'Flags'].map((c) => <th key={c} scope="col" className={TH}>{c}</th>)}</tr>
      </thead>
      <tbody>
        {rows.map((r) => (
          <tr key={r.wheel} className="border-t border-[var(--color-warm-border)]">
            <td className={cn(TD, 'whitespace-nowrap font-medium text-ink')}>{WHEEL_LABEL[r.wheel]}</td>
            <td className={cn(TD, 'tabular-nums')}>{r.dot ?? '—'}</td>
            <td className={cn(TD, 'whitespace-nowrap tabular-nums')}>{r.tread ? `${r.tread} mm` : '—'}</td>
            <td className={TD}>
              {r.sidewall && r.sidewall.toUpperCase() !== 'OK'
                ? <StatusBadge tone="danger" size="sm">{humanize(r.sidewall.toUpperCase())}</StatusBadge>
                : r.sidewall ?? '—'}
            </td>
            <td className={TD}>
              {r.flags.length === 0 ? '—' : (
                <span className="flex flex-wrap gap-1">
                  {r.flags.map((f) => <StatusBadge key={f} tone={FLAG_TONE[f]} size="sm">{FLAG_LABEL[f]}</StatusBadge>)}
                </span>
              )}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/** The bodywork check from the pre-open detail (never /api/vehicle-checks), without the item photos. */
function BodyworkEvidence({ view, onOpenCheck }: { view: PreopenCheckDetail; onOpenCheck: (id: string) => void }) {
  const detail = useMemo(() => {
    if (!view.stage1) return null;
    const itemIds = new Set(view.itemPhotos.map((p) => p.id));
    return { ...view.stage1, photos: view.stage1.photos.filter((p) => !itemIds.has(p.id)) };
  }, [view.stage1, view.itemPhotos]);
  if (!detail) {
    return (
      <PreopenSection title="Bodywork">
        <EmptyState compact bare title="No condition was captured on this check" />
      </PreopenSection>
    );
  }
  return (
    <div className="[&>div]:p-0">
      <CheckDetailBody detail={detail} onOpenCheck={onOpenCheck} />
    </div>
  );
}

/**
 * Left column of the drawer: what the field staff filed on the phone. Read-only
 * by design (E4) — Stage 1 is edited only on the phone, so nothing here edits.
 */
export default function Stage1Evidence({ view }: { view: PreopenCheckDetail }) {
  // react-doctor-disable-next-line react-doctor/react-compiler-destructure-method -- router.push needs `this` bound
  const router = useRouter();
  const checks = useModulePermissions('vehicle-checks');
  const canOpen = checks.loaded && checks.canView;
  const openCheck = useCallback((id: string) => {
    if (canOpen) router.push(`/vehicle-checks?id=${encodeURIComponent(id)}`);
  }, [canOpen, router]);

  return (
    <div className="flex flex-col gap-4">
      {canOpen && view.conditionId && (
        <Link
          href={`/vehicle-checks?id=${encodeURIComponent(view.conditionId)}`}
          className="interactive self-end rounded-sm text-sm font-medium text-[var(--color-primary-accessible)] hover:underline"
        >
          Open in Vehicle Checks
        </Link>
      )}
      <AnswersSection view={view} />
      <TyreTable view={view} />
      <BodyworkEvidence view={view} onOpenCheck={openCheck} />
      <PreopenSection title="Action-item photos" aside={<span className="text-xs tabular-nums text-neutral-500">{view.itemPhotos.length}</span>}>
        <PhotoGrid photos={view.itemPhotos} numbers={NO_NUMBERS} captionOf={itemCaption} />
      </PreopenSection>
    </div>
  );
}
