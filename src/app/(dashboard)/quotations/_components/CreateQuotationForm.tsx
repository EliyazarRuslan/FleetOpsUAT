'use client';

import { useState } from 'react';
import { formatCurrency } from '@/lib/utils';
import Button from '@/components/ui/Button';
import Input from '@/components/ui/Input';
import Textarea from '@/components/ui/textarea';
import Select from '@/components/ui/Select';
import type { QuotationItem } from './types';

type DraftItem = QuotationItem & { _key: string };

function makeDraftKey(): string {
  return `item-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
}

export default function CreateQuotationForm({ onClose, onCreated }: { onClose: () => void; onCreated: () => void }) {
  const [form, setForm] = useState({
    customer_name: '', customer_code: '', vehicle_regno: '', wo_num: '', notes: '', valid_until: '',
  });
  const [items, setItems] = useState<DraftItem[]>([
    { _key: makeDraftKey(), item_type: 'labor', description: '', quantity: 1, unit_price: 0 },
  ]);
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const addItem = () => {
    setItems((prev) => [...prev, { _key: makeDraftKey(), item_type: 'labor', description: '', quantity: 1, unit_price: 0 }]);
  };

  const removeItem = (index: number) => {
    if (items.length <= 1) return;
    setItems(items.filter((_, i) => i !== index));
  };

  const updateItem = (index: number, field: keyof QuotationItem, value: string | number) => {
    setItems(items.map((item, i) => i === index ? { ...item, [field]: value } : item));
  };

  const subtotal = items.reduce((sum, item) => sum + item.quantity * item.unit_price, 0);
  const tax = Math.round(subtotal * 0.09 * 100) / 100;
  const total = Math.round((subtotal + tax) * 100) / 100;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    setSubmitting(true);
    try {
      // eslint-disable-next-line @typescript-eslint/no-unused-vars -- destructure-omit: strip the client-only _key before POST
      const apiItems = items.map(({ _key: _omit, ...rest }) => rest);
      const res = await fetch('/api/quotations', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...form, items: apiItems }),
      });
      if (res.ok) onCreated();
      else setFormError('Failed to create quotation');
    } catch { setFormError('Error creating quotation'); }
    setSubmitting(false);
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <Input label="Customer name" required value={form.customer_name} onChange={e => setForm(prev => ({ ...prev, customer_name: e.target.value }))} />
        <Input label="Customer code" value={form.customer_code} onChange={e => setForm(prev => ({ ...prev, customer_code: e.target.value }))} />
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <Input label="Vehicle reg no" value={form.vehicle_regno} onChange={e => setForm(prev => ({ ...prev, vehicle_regno: e.target.value }))} />
        <Input label="Work order #" value={form.wo_num} onChange={e => setForm(prev => ({ ...prev, wo_num: e.target.value }))} />
      </div>
      <Input label="Valid until" type="date" value={form.valid_until} onChange={e => setForm(prev => ({ ...prev, valid_until: e.target.value }))} />

      {/* Line Items */}
      <div className="border-t border-neutral-100 pt-4">
        <div className="flex items-center justify-between mb-3">
          <h3 className="text-sm font-semibold text-neutral-700">Line items</h3>
          <Button type="button" variant="ghost" size="compact" onClick={addItem}>
            + Add item
          </Button>
        </div>
        <div className="space-y-3">
          {items.map((item, i) => (
            <div key={item._key} className="grid grid-cols-12 gap-2 items-end bg-neutral-50/80 rounded-xl p-3">
              <div className="col-span-12 sm:col-span-2">
                <Select
                  label="Type"
                  value={item.item_type}
                  onChange={e => updateItem(i, 'item_type', e.target.value)}
                  options={[
                    { label: 'Labor', value: 'labor' },
                    { label: 'Material', value: 'material' },
                    { label: 'Service', value: 'service' },
                    { label: 'Other', value: 'other' },
                  ]}
                />
              </div>
              <div className="col-span-12 sm:col-span-4">
                <Input label="Description" required value={item.description} onChange={e => updateItem(i, 'description', e.target.value)} />
              </div>
              <div className="col-span-4 sm:col-span-2">
                <Input label="Qty" type="number" min="0.01" step="0.01" required value={item.quantity} onChange={e => updateItem(i, 'quantity', parseFloat(e.target.value) || 0)} />
              </div>
              <div className="col-span-5 sm:col-span-2">
                <Input label="Unit price" type="number" min="0" step="0.01" required value={item.unit_price} onChange={e => updateItem(i, 'unit_price', parseFloat(e.target.value) || 0)} />
              </div>
              <div className="col-span-2 sm:col-span-1 text-right">
                <p className="text-xs font-medium text-neutral-500">Total</p>
                <p className="mt-1 py-2 text-sm font-bold tabular-nums text-neutral-700">{formatCurrency(item.quantity * item.unit_price)}</p>
              </div>
              <div className="col-span-1 flex items-end justify-center">
                {/* react-doctor-disable-next-line react-doctor/no-gray-on-colored-background -- neutral-500 is default state; on hover text shifts to red-700 paired with bg-red-50 */}
                <button type="button" onClick={() => removeItem(i)} disabled={items.length <= 1}
                  aria-label={`Remove line item ${i + 1}`}
                  className="p-2 rounded-lg text-neutral-500 hover:text-red-700 hover:bg-red-50 transition-colors disabled:opacity-30 disabled:cursor-not-allowed">
                  <svg className="size-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" aria-hidden>
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
                  </svg>
                </button>
              </div>
            </div>
          ))}
        </div>

        {/* Totals */}
        <div className="mt-4 flex flex-col items-end gap-1 text-sm">
          <div className="flex gap-8"><span className="text-neutral-500 font-medium">Subtotal:</span><span className="font-bold text-neutral-700 w-28 text-right tabular-nums">{formatCurrency(subtotal)}</span></div>
          <div className="flex gap-8"><span className="text-neutral-500 font-medium">Tax (9%):</span><span className="font-bold text-neutral-700 w-28 text-right tabular-nums">{formatCurrency(tax)}</span></div>
          <div className="flex gap-8 border-t border-neutral-200 pt-1 mt-1"><span className="text-neutral-900 font-bold">Total:</span><span className="font-bold text-neutral-900 w-28 text-right tabular-nums">{formatCurrency(total)}</span></div>
        </div>
      </div>

      <Textarea label="Notes" rows={3} value={form.notes} onChange={e => setForm(prev => ({ ...prev, notes: e.target.value }))} placeholder="Additional notes..." />

      {formError && (
        <p className="text-xs font-medium text-red-600">{formError}</p>
      )}

      <div className="flex gap-3 justify-end pt-3 border-t border-neutral-100">
        <Button type="button" variant="outline" onClick={onClose}>Cancel</Button>
        <Button type="submit" loading={submitting}>
          {submitting ? 'Creating...' : 'Create quotation'}
        </Button>
      </div>
    </form>
  );
}
