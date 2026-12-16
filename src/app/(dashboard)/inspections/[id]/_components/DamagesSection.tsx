'use client';

import { useState } from 'react';
import StatusBadge, { type SemanticTone } from '@/components/ui/StatusBadge';
import { statusLabel } from '@/lib/status/statusTone';
import Button from '@/components/ui/Button';
import Select from '@/components/ui/Select';
import Textarea from '@/components/ui/textarea';
import Spinner from '@/components/ui/spinner';
import VehicleDiagram from '@/components/inspection/VehicleDiagram';
import ConfirmDialog from '@/components/ui/ConfirmDialog';
import { damageTypeOptions, severityOptions, type InspectionData } from './types';

// --- Section: Damages ---

const SEVERITY_TONE: Record<string, SemanticTone> = {
  minor: 'neutral',
  moderate: 'warning',
  severe: 'danger',
};

// react-doctor-disable-next-line react-doctor/prefer-useReducer -- damages section has independent UI states (active view, form open, save/delete progress); each owns its own update path
export default function DamagesSection({
  data,
  isEditable,
  inspectionId,
  onRefresh,
}: {
  data: InspectionData;
  isEditable: boolean;
  inspectionId: number;
  onRefresh: () => void;
}) {
  // react-doctor-disable-next-line react-doctor/prefer-useReducer -- DamagesSection has independent view/form/save/delete slices; reducer would not improve cohesion
  const [activeView, setActiveView] = useState<'top' | 'front' | 'rear' | 'left' | 'right'>('top');
  const [showForm, setShowForm] = useState(false);
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState<number | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<number | null>(null);
  const [form, setForm] = useState({
    diagram_view: 'top' as string,
    diagram_x: 0.5,
    diagram_y: 0.5,
    damage_type: 'scratch',
    severity: 'minor',
    description: '',
    is_pre_existing: false,
  });

  const handleDiagramTap = (view: string, x: number, y: number) => {
    if (!isEditable) return;
    setForm(prev => ({ ...prev, diagram_view: view, diagram_x: x, diagram_y: y }));
    setShowForm(true);
  };

  const handleSaveDamage = async () => {
    setSaving(true);
    try {
      const res = await fetch(`/api/inspections/${inspectionId}/damages`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(form),
      });
      if (res.ok) {
        setShowForm(false);
        setForm({ diagram_view: activeView, diagram_x: 0.5, diagram_y: 0.5, damage_type: 'scratch', severity: 'minor', description: '', is_pre_existing: false });
        onRefresh();
      }
    } catch {
      // silently fail
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteConfirm = async () => {
    if (confirmDeleteId == null) return;
    const damageId = confirmDeleteId;
    setConfirmDeleteId(null);
    setDeleting(damageId);
    try {
      const res = await fetch(`/api/inspections/${inspectionId}/damages/${damageId}`, { method: 'DELETE' });
      if (res.ok) onRefresh();
    } catch { /* silently fail */ }
    finally { setDeleting(null); }
  };

  // Map damages to VehicleDiagram format
  const diagramDamages = data.damages.map(d => ({
    id: d.id,
    diagram_view: (d.diagram_view || 'top') as 'top' | 'front' | 'rear' | 'left' | 'right',
    diagram_x: d.diagram_x,
    diagram_y: d.diagram_y,
    damage_type: d.damage_type,
    severity: d.severity,
    description: d.description,
    is_pre_existing: !!d.is_pre_existing,
  }));

  return (
    <section className="flat-section">
      <div className="mb-3">
        <h2 className="section-title">Vehicle damage</h2>
        <p className="mt-0.5 text-xs text-neutral-500">
          {data.damages.length} damage{data.damages.length !== 1 ? 's' : ''} recorded
        </p>
      </div>
      <div className="space-y-4">
        {/* Interactive Vehicle Diagram */}
        <VehicleDiagram
          damages={diagramDamages}
          onAddDamage={handleDiagramTap}
          onSelectDamage={(d) => { if (d.id) { /* scroll to damage in list */ } }}
          activeView={activeView}
          onViewChange={setActiveView}
        />

        {/* Damage Form (shown after tapping on diagram) */}
        {showForm && isEditable && (
          <div className="chip-warning border-x-0! border-t-0! space-y-4 p-4 animate-fade-in">
            <p className="text-sm font-semibold text-[var(--status-warning-fg)]">
              Mark damage at position ({form.diagram_x.toFixed(2)}, {form.diagram_y.toFixed(2)}) on {form.diagram_view} view
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <Select
                label="Damage Type"
                value={form.damage_type}
                onChange={(e) => setForm(prev => ({ ...prev, damage_type: e.target.value }))}
                options={damageTypeOptions}
              />
              <Select
                label="Severity"
                value={form.severity}
                onChange={(e) => setForm(prev => ({ ...prev, severity: e.target.value }))}
                options={severityOptions}
              />
            </div>
            <Textarea
              label="Description"
              value={form.description}
              onChange={(e) => setForm(prev => ({ ...prev, description: e.target.value }))}
              placeholder="Describe the damage..."
              rows={2}
            />
            <label className="flex items-center gap-2 cursor-pointer touch-manipulation">
              <input
                type="checkbox"
                checked={form.is_pre_existing}
                onChange={(e) => setForm(prev => ({ ...prev, is_pre_existing: e.target.checked }))}
                // flat-allow: checkbox control
                className="size-5 rounded border-neutral-300 text-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
              />
              <span className="text-sm font-medium text-neutral-700">Pre-existing damage</span>
            </label>
            <div className="flex gap-2 justify-end">
              <Button size="sm" variant="ghost" onClick={() => setShowForm(false)}>Cancel</Button>
              <Button onClick={handleSaveDamage} loading={saving} size="sm">Save damage</Button>
            </div>
          </div>
        )}

        {/* Damage List */}
        {data.damages.length > 0 && (
          <div>
            <h4 className="section-title mb-1">Recorded damages</h4>
            <div className="divide-y divide-[var(--color-warm-border)]">
            {data.damages.map((d, i) => (
              <div key={d.id} className="flex items-start justify-between py-3">
                <div className="space-y-1 min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="size-6 rounded-full bg-red-500 text-white text-xs flex items-center justify-center font-bold shrink-0">{i + 1}</span>
                    <span className="text-sm font-semibold text-ink capitalize">{d.damage_type.replace('_', ' ')}</span>
                    <StatusBadge tone={SEVERITY_TONE[d.severity] ?? 'neutral'} size="sm">{statusLabel(d.severity)}</StatusBadge>
                    <span className="text-xs font-medium text-neutral-500 capitalize">{d.diagram_view} view</span>
                    {d.is_pre_existing && <StatusBadge tone="warning" size="sm">Pre-existing</StatusBadge>}
                  </div>
                  {d.description && <p className="text-sm font-medium text-neutral-600 ml-8 break-words">{d.description}</p>}
                </div>
                {isEditable && (
                  <button type="button" onClick={() => setConfirmDeleteId(d.id)} disabled={deleting === d.id}
                    aria-label={`Delete ${statusLabel(d.severity).toLowerCase()} damage`}
                    className="dashboard-touch ml-3 p-2 rounded-md text-neutral-500 hover:text-[var(--status-danger-fg)] transition-colors touch-manipulation shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink">
                    {deleting === d.id ? <Spinner size="sm" /> : (
                      <svg className="size-5" aria-hidden fill="none" viewBox="0 0 24 24" stroke="currentColor">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
                      </svg>
                    )}
                  </button>
                )}
              </div>
            ))}
            </div>
          </div>
        )}
      </div>
      <ConfirmDialog
        open={confirmDeleteId != null}
        onClose={() => setConfirmDeleteId(null)}
        onConfirm={handleDeleteConfirm}
        title="Delete this damage record?"
        description="This action cannot be undone."
        confirmLabel="Delete"
        variant="danger"
      />
    </section>
  );
}
