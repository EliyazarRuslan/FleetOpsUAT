'use client';

import { useEffect, useMemo, useReducer, useState, type ReactNode } from 'react';
import EvidenceWord from '@/components/mobile/kit/EvidenceWord';
import { useCapturePosition } from '@/lib/mobile/currentPosition';
import { WORK_STATUS, type StatusWord } from '@/lib/mobile/statusLanguage';
import { compareConditions } from '@/lib/vehicleCondition/compare';
import { walkaroundOffered } from '@/lib/damageBilling/walkaround';
import { walkaroundSetOnLegInBrowserBundle } from '@/lib/preopen/walkaroundFlag';
import type { ConditionRole, DiagramType, SectionConditionSpec } from '@/lib/vehicleCondition/types';
import ConditionMarksEditor, { useConditionEditor } from './ConditionMarksEditor';
import ReadingsCard from './ReadingsCard';
import { baselineSide, buildPayload, type ApiBaseline, type ApiMark, type StartState } from './conditionApi';
import { useCarriedMarks } from './useCarriedMarks';
import { clearConditionGate, gateKey, registerBeforeSign, setConditionGate, SignBlockedError } from './conditionGate';
import { computeGate, gpsPayload, walkaroundGateOf } from './gateModel';
import type { Readings } from './readingsModel';
import { saveReadingsConfirm } from './readingsConfirm';
import { useConditionAutosave, type AutosaveStatus } from './useConditionAutosave';
import { useWalkaroundPhotos, type QueuedWalkaroundShot, type ServerWalkaroundPhoto } from './useWalkaroundPhotos';
import WalkaroundCard from './WalkaroundCard';

export interface VehicleConditionCardProps {
  voucherId: string;
  sectionKey: string;
  role: ConditionRole;
  /** The template's walk-around ask for this leg (the pre-open bodywork CHECKLIST); absent = by role. */
  walkaround?: SectionConditionSpec['walkaround'];
  /** The close-rental leg or the pre-open bodywork: the walk-around set must be complete before signing. */
  walkaroundRequired: boolean;
  conditionId: string;
  diagramType: DiagramType;
  vehicleNumber: string | null;
  vehicleModel: string | null;
  baseline: ApiBaseline | null;
  start: StartState;
  /** "Confirm readings" kept on the phone for exactly these readings. */
  startConfirmed?: boolean;
  /** Signed leg or issued voucher — nothing editable, nothing saved. */
  readOnly: boolean;
  /** This section's condition marks from the latest GET (server truth for carried marks). */
  serverMarks?: readonly ApiMark[];
  /** CHECK_IN opened without the GET (offline, nothing cached): the check-out damage is unknown. */
  baselineUnavailable?: boolean;
  /** This section's GET answered: its baseline (even none) is current, so marks carried from another record are dropped. */
  baselineKnown?: boolean;
  /** This section's server photos (the walk-around set is picked out of them). */
  serverPhotos?: readonly ServerWalkaroundPhoto[];
  /** Walk-around shots of this condition still in the phone's queue. */
  queuedWalkaround?: readonly QueuedWalkaroundShot[];
  /** A line under the readings, fed the odometer as currently typed (cust-out: km driven during service). */
  readingsNote?: (odometerKm: number | null) => ReactNode;
  /** A save of this section reached the server (not merely queued) — the page re-reads the voucher's conditions. */
  onServerSaved?: () => void;
}

const SAVE_WORD: Readonly<Record<AutosaveStatus, StatusWord | null>> = {
  idle: null,
  saving: { label: 'Saving', tone: 'info', detail: 'Saving the vehicle condition.' },
  saved: { label: 'Saved', tone: 'success', detail: 'The office has this condition.' },
  queued: WORK_STATUS['saved-on-phone'],
  locked: { label: 'Locked', tone: 'neutral', detail: 'This leg was signed — the condition can no longer change.' },
  error: WORK_STATUS['needs-retry'],
};

const replaceReadings = (_: Readings, next: Readings) => next;
const replaceFlag = (_: boolean, next: boolean) => next;

/**
 * "Vehicle condition" inside a voucher section: readings, then the damage
 * diagram. Autosaves through the offline queue, records GPS when opened and
 * again just before each signature, and tells the page whether the section
 * may be signed.
 */
export default function VehicleConditionCard(props: VehicleConditionCardProps) {
  const { voucherId, sectionKey, role, conditionId, diagramType, baseline, start, readOnly } = props;
  const editor = useConditionEditor({ conditionId, initialMarks: start.marks, initialPhotos: start.photos });
  const [readings, setReadings] = useReducer(replaceReadings, start.readings);
  const [confirmed, setConfirmedFlag] = useReducer(replaceFlag, props.startConfirmed ?? false);
  const setConfirmed = (next: boolean) => {
    setConfirmedFlag(next);
    void saveReadingsConfirm(voucherId, sectionKey, next ? readings : null);
  };
  const [capturedAt] = useState(() => new Date().toISOString());
  const position = useCapturePosition();
  const { capture } = position;

  useEffect(() => {
    if (!readOnly) void capture();
  }, [capture, readOnly]);

  // The walk-around set: with damage billing, required on the close-rental CHECK_IN and
  // optional on other check-ins and check-outs; with pre-open (or damage billing), required
  // on the pre-open bodywork. The pre-open flag alone leaves the rental legs as they were.
  const walkaroundOn = walkaroundSetOnLegInBrowserBundle({ walkaround: props.walkaround }) && walkaroundOffered({ role, walkaround: props.walkaround });
  const walkaround = useWalkaroundPhotos({ conditionId, initial: props.serverPhotos, queued: props.queuedWalkaround });
  const walkaroundGate = walkaroundGateOf(walkaroundOn && props.walkaroundRequired, walkaround);

  const marks = editor.marks.marks;
  const carried = useCarriedMarks({ marks, reconcile: editor.marks.reconcile, serverMarks: props.serverMarks, baseline, baselineKnown: props.baselineKnown });
  const payload = buildPayload({ id: conditionId, readings, marks: carried.outgoing, gps: gpsPayload(position.last), capturedAt });
  // Without the GET, never save over the server's check-in unless the CCR actually added damage.
  const canSave = !readOnly && (!props.baselineUnavailable || marks.some((m) => !m.fromBaseline));
  const autosave = useConditionAutosave({ voucherId, sectionKey, payload, enabled: canSave, onSaved: (condition) => { carried.onSaved(condition); props.onServerSaved?.(); } });
  const compare = useMemo(
    () => (role === 'CHECK_IN' && baseline ? compareConditions({ baseline: baselineSide(baseline), current: { ...readings, marks: [...marks] } }) : null),
    [baseline, marks, readings, role],
  );

  const key = gateKey(voucherId, sectionKey);
  const gate = computeGate({
    readings, confirmed, missingPhotoIds: editor.missingPhotoIds, numbers: editor.marks.numbers, ...walkaroundGate,
  });
  useEffect(() => {
    if (readOnly) clearConditionGate(key);
    else setConditionGate(key, gate);
  }, [gate, key, readOnly]);
  useEffect(() => () => clearConditionGate(key), [key]);

  const { flush } = autosave;
  useEffect(() => {
    if (readOnly) return undefined;
    return registerBeforeSign(key, async () => {
      const pos = await capture();
      const saved = await flush({ ...payload, gps: gpsPayload(pos) });
      if (!saved.ok) throw new SignBlockedError(`Not signed yet — the vehicle condition for this stage could not be saved: ${saved.reason}`);
    });
  }, [capture, flush, key, payload, readOnly]);

  const word = SAVE_WORD[autosave.status];
  return (
    <section id={`condition-${sectionKey}`} aria-labelledby={`condition-${sectionKey}-title`} className="flex scroll-mt-28 flex-col gap-4 border-t border-[var(--color-warm-border)] bg-[var(--color-cream)]/40 px-3 py-4 pl-4 min-[360px]:px-4 min-[360px]:pl-5">
      <header className="flex flex-wrap items-end justify-between gap-2">
        <div className="min-w-0">
          <p className="text-mobile-label font-semibold uppercase tracking-eyebrow text-[var(--color-primary-accessible)]">
            {role === 'CHECK_IN' ? 'Check-in' : role === 'CHECK_OUT' ? 'Check-out' : 'Checklist'}
          </p>
          <h4 id={`condition-${sectionKey}-title`} className="text-mobile-body font-semibold text-charcoal">
            Vehicle condition
            {props.vehicleNumber && (
              <span className="ml-2 rounded-sm bg-charcoal px-1.5 py-0.5 font-mono text-mobile-label tracking-label text-white">{props.vehicleNumber}</span>
            )}
          </h4>
          {props.vehicleModel && <p className="text-mobile-label text-neutral-600">{props.vehicleModel}</p>}
        </div>
        {word && <EvidenceWord word={word} />}
      </header>
      {props.baselineUnavailable && !readOnly && (
        <p role="status" className="rounded-md bg-[var(--status-warning-bg)] px-3 py-2 text-mobile-support text-[var(--status-warning-fg)]">
          Check-out damage couldn’t load on this phone. It shows here once you’re back online — mark only new damage for now.
        </p>
      )}
      <ReadingsCard
        readings={readings}
        source={start.source}
        confirmed={confirmed}
        onChange={setReadings}
        onConfirmedChange={setConfirmed}
        readOnly={readOnly}
        compare={compare}
      />
      {props.readingsNote?.(readings.odometerKm)}
      {walkaroundOn && (
        <WalkaroundCard
          shots={walkaround.shots}
          missing={walkaround.missing}
          required={props.walkaroundRequired}
          readOnly={readOnly}
          onCapture={walkaround.capture}
        />
      )}
      <ConditionMarksEditor diagramType={diagramType} editor={editor} readOnly={readOnly} role={role} carriedRole={baseline?.role} />
    </section>
  );
}
