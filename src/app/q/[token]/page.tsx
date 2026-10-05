'use client';

import { use, useEffect, useRef, useState } from 'react';
import Spinner from '@/components/ui/spinner';

import { TENANT, pageTitle } from '@/lib/tenant';
interface JobContext {
  workshopName: string | null;
  woNum: string | null;
  vehicleNumber: string | null;
  vehicleModel: string | null;
  customerName: string | null;
  closed: boolean;
}

interface LineItem {
  /** Client-only row identity for stable React keys; not part of the payload. */
  uid: number;
  description: string;
  quantity: string;
  unitPrice: string;
}

const GST_RATE = 0.09;
// Module counter keeps uids deterministic across SSR + hydration (both start at 1).
let lineItemUid = 0;
const blankItem = (): LineItem => ({ uid: ++lineItemUid, description: '', quantity: '1', unitPrice: '' });

function money(n: number): string {
  return n.toLocaleString('en-SG', { style: 'currency', currency: 'SGD' });
}

export default function QuotationPortalPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = use(params);
  const [ctx, setCtx] = useState<JobContext | null>(null);
  const [loadErr, setLoadErr] = useState<string | null>(null);
  const [items, setItems] = useState<LineItem[]>([blankItem()]);
  // File never drives render (the input is uncontrolled, no filename shown), so
  // a ref avoids a re-render on every pick.
  const fileRef = useRef<File | null>(null);
  const [notes, setNotes] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [submitErr, setSubmitErr] = useState<string | null>(null);
  const [done, setDone] = useState<{ ref: string; total: number } | null>(null);

  // Public portal route — renders under the root layout, which has no
  // QueryClientProvider, so useQuery is unavailable here. Instead the effect is
  // hardened: an AbortController + ignore flag drop any stale/in-flight response
  // when the token changes or the component unmounts, so a late reply can't
  // clobber newer state or leak a setState after unmount.
  // react-doctor-disable-next-line react-doctor/nextjs-no-client-fetch-for-server-data -- interactive public portal page ('use client' for the quote-response form); the token fetch must follow client-side token state and keeping it client-side avoids caching signed quote data in server rendering
  useEffect(() => {
    const controller = new AbortController();
    let ignore = false;
    // react-doctor-disable-next-line react-doctor/no-promise-then-side-effect-in-effect-without-catch -- chain ends in a .catch that sets loadErr; the AbortController + ignore flag drop stale/unmounted responses
    fetch(`/api/quotations/portal/${token}`, { signal: controller.signal })
      .then((r): Promise<{ ok: boolean; j: { success?: boolean; data?: JobContext; error?: string } | null }> => {
        if (!r.ok) return r.json().catch(() => null).then((j) => ({ ok: false, j }));
        return r.json().then((j) => ({ ok: true, j }));
      })
      .then(({ ok, j }) => {
        if (ignore) return;
        if (ok && j?.success && j.data) setCtx(j.data);
        else setLoadErr(j?.error || 'Invalid link');
      })
      .catch((e) => {
        if (ignore || (e instanceof Error && e.name === 'AbortError')) return;
        setLoadErr('Could not load this quotation link.');
      });
    return () => {
      ignore = true;
      controller.abort();
    };
  }, [token]);

  const subtotal = items.reduce((s, it) => s + (Number(it.quantity) || 0) * (Number(it.unitPrice) || 0), 0);
  const tax = Math.round(subtotal * GST_RATE * 100) / 100;
  const total = Math.round((subtotal + tax) * 100) / 100;

  function updateItem(i: number, key: keyof LineItem, value: string) {
    setItems((prev) => prev.map((it, idx) => (idx === i ? { ...it, [key]: value } : it)));
  }

  function removeItem(i: number) {
    setItems((prev) => (prev.length > 1 ? prev.filter((_, idx) => idx !== i) : prev));
  }

  function addItem() {
    setItems((prev) => [...prev, blankItem()]);
  }

  const validItems = items.filter((it) => it.description.trim() && Number(it.quantity) > 0 && it.unitPrice !== '');

  async function submit() {
    setSubmitErr(null);
    if (validItems.length === 0) {
      setSubmitErr('Add at least one line item with a description, quantity and price.');
      return;
    }
    setSubmitting(true);
    try {
      const fd = new FormData();
      fd.append(
        'items',
        JSON.stringify(
          validItems.map((it) => ({
            description: it.description.trim(),
            quantity: Number(it.quantity),
            unitPrice: Number(it.unitPrice),
          })),
        ),
      );
      if (notes.trim()) fd.append('notes', notes.trim());
      if (fileRef.current) fd.append('file', fileRef.current);
      const res = await fetch(`/api/quotations/portal/${token}/submit`, { method: 'POST', body: fd });
      if (!res.ok) {
        const j = await res.json().catch(() => ({}));
        throw new Error((j as { error?: string }).error || 'Submission failed');
      }
      const j = await res.json();
      if (!j.success) throw new Error(j.error || 'Submission failed');
      setDone({ ref: j.data.quotationRef, total: j.data.totalAmount });
    } catch (e) {
      setSubmitErr(e instanceof Error ? e.message : 'Submission failed');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <main className="min-h-full bg-[var(--color-cream)] px-4 py-8 sm:py-12">
      <div className="mx-auto w-full max-w-2xl">
        <div className="mb-6 flex items-center gap-3">
          {/* eslint-disable-next-line @next/next/no-img-element -- small static brand SVG */}
          <img src={TENANT.logo.svg} alt={TENANT.name} className="size-9" />
          <div className="leading-none">
            <p className="text-xs font-bold uppercase tracking-eyebrow text-[var(--color-primary)]">{TENANT.name}</p>
            <h1 className="font-display mt-0.5 text-lg font-semibold text-charcoal">Workshop Quotation</h1>
          </div>
        </div>

        {loadErr ? (
          <div className="rounded-xl border border-[var(--color-warm-border)] bg-white p-6 text-sm text-red-600">{loadErr}</div>
        ) : !ctx ? (
          <div className="flex justify-center rounded-xl border border-[var(--color-warm-border)] bg-white p-8"><Spinner /></div>
        ) : done ? (
          <SubmittedCard done={done} />
        ) : (
          <div className="space-y-5">
            <JobContextCard ctx={ctx} />

            <LineItemsCard
              items={items}
              subtotal={subtotal}
              tax={tax}
              total={total}
              onUpdate={updateItem}
              onRemove={removeItem}
              onAdd={addItem}
            />

            {/* PDF + notes */}
            <div className="rounded-xl border border-[var(--color-warm-border)] bg-white p-5 space-y-3">
              <div>
                <label htmlFor="quote-pdf" className="mb-1 block text-xs font-bold uppercase tracking-label text-neutral-400">Attach quotation PDF (optional)</label>
                <input
                  id="quote-pdf"
                  type="file"
                  accept="application/pdf,image/jpeg,image/png,image/webp,image/heic,image/heif"
                  onChange={(e) => { fileRef.current = e.target.files?.[0] ?? null; }}
                  className="block w-full text-sm text-neutral-600 file:mr-3 file:rounded-lg file:border-0 file:bg-[var(--color-primary)] file:px-3 file:py-2 file:text-sm file:font-bold file:text-black"
                />
              </div>
              <div>
                <label htmlFor="quote-notes" className="mb-1 block text-xs font-bold uppercase tracking-label text-neutral-400">Notes (optional)</label>
                <textarea
                  id="quote-notes"
                  value={notes} onChange={(e) => setNotes(e.target.value)} rows={2}
                  className="w-full rounded-lg border border-neutral-200 px-2.5 py-2 text-sm focus:border-charcoal focus:outline-none"
                />
              </div>
            </div>

            {submitErr && <p className="text-sm font-semibold text-red-600">{submitErr}</p>}

            <button
              type="button"
              onClick={submit}
              disabled={submitting || ctx.closed}
              className="interactive w-full rounded-xl bg-[var(--color-primary)] py-3 text-sm font-bold text-black hover:bg-[var(--color-primary-dark)] disabled:opacity-50"
            >
              {submitting ? 'Submitting…' : 'Submit Quotation'}
            </button>
            <p className="text-center text-xs text-neutral-400">{pageTitle()} · this link is private to your workshop</p>
          </div>
        )}
      </div>
    </main>
  );
}

/** Post-submit confirmation — the workshop's proof the quote went through. */
function SubmittedCard({ done }: { done: { ref: string; total: number } }) {
  return (
    <div className="rounded-xl border border-[var(--color-warm-border)] bg-white p-8 text-center">
      <div className="mx-auto mb-3 flex size-12 items-center justify-center rounded-full bg-emerald-100">
        <svg className="size-6 text-emerald-700" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}><path strokeLinecap="round" strokeLinejoin="round" d="M4.5 12.75l6 6 9-13.5" /></svg>
      </div>
      <h2 className="font-display text-xl font-semibold text-charcoal">Quotation submitted</h2>
      <p className="mt-1 text-sm text-neutral-600">Ref <span className="font-semibold">{done.ref}</span> · {money(done.total)}</p>
      <p className="mt-3 text-sm text-neutral-500">{TENANT.name} will review and approve it. You can close this page.</p>
    </div>
  );
}

/** Job context the quote is for — read-only, straight from the token lookup. */
function JobContextCard({ ctx }: { ctx: JobContext }) {
  return (
    <div className="rounded-xl border border-[var(--color-warm-border)] bg-white p-5">
      <p className="text-xs font-bold uppercase tracking-label text-neutral-400">Quote for</p>
      <p className="font-display mt-1 text-lg font-semibold text-charcoal">{ctx.vehicleNumber ?? '—'}</p>
      <div className="mt-1 flex flex-wrap gap-x-4 gap-y-0.5 text-sm text-neutral-500">
        {ctx.vehicleModel && <span>{ctx.vehicleModel}</span>}
        {ctx.customerName && <span>{ctx.customerName}</span>}
        {ctx.woNum && <span>WO #{ctx.woNum}</span>}
        {ctx.workshopName && <span>{ctx.workshopName}</span>}
      </div>
      {ctx.closed && <p className="mt-2 text-sm font-semibold text-red-600">This job is closed — submission disabled.</p>}
    </div>
  );
}

/** Editable line items + GST totals. State stays in the page. */
function LineItemsCard({
  items,
  subtotal,
  tax,
  total,
  onUpdate,
  onRemove,
  onAdd,
}: {
  items: LineItem[];
  subtotal: number;
  tax: number;
  total: number;
  onUpdate: (i: number, key: keyof LineItem, value: string) => void;
  onRemove: (i: number) => void;
  onAdd: () => void;
}) {
  return (
    <div className="rounded-xl border border-[var(--color-warm-border)] bg-white p-5">
      <p className="mb-3 text-xs font-bold uppercase tracking-label text-neutral-400">Line items</p>
      <div className="space-y-2">
        {items.map((it, i) => (
          <div key={it.uid} className="grid grid-cols-12 gap-2">
            <input
              aria-label="Description"
              placeholder="Description (e.g. brake pads)"
              value={it.description}
              onChange={(e) => onUpdate(i, 'description', e.target.value)}
              className="col-span-6 rounded-lg border border-neutral-200 px-2.5 py-2 text-sm focus:border-charcoal focus:outline-none"
            />
            <input
              aria-label="Quantity" type="number" min="0" step="1" placeholder="Qty"
              value={it.quantity}
              onChange={(e) => onUpdate(i, 'quantity', e.target.value)}
              className="col-span-2 rounded-lg border border-neutral-200 px-2.5 py-2 text-sm focus:border-charcoal focus:outline-none"
            />
            <input
              aria-label="Unit price" type="number" min="0" step="0.01" placeholder="Unit $"
              value={it.unitPrice}
              onChange={(e) => onUpdate(i, 'unitPrice', e.target.value)}
              className="col-span-3 rounded-lg border border-neutral-200 px-2.5 py-2 text-sm focus:border-charcoal focus:outline-none"
            />
            <button
              type="button"
              onClick={() => onRemove(i)}
              aria-label="Remove line"
              className="col-span-1 rounded-lg text-neutral-400 hover:text-red-600"
            >×</button>
          </div>
        ))}
      </div>
      <button
        type="button"
        onClick={onAdd}
        className="mt-2 text-sm font-semibold text-[var(--color-primary-accessible)] hover:underline"
      >+ Add line</button>

      <div className="mt-4 space-y-1 border-t border-neutral-100 pt-3 text-sm">
        <div className="flex justify-between text-neutral-500"><span>Subtotal</span><span className="tabular-nums">{money(subtotal)}</span></div>
        <div className="flex justify-between text-neutral-500"><span>GST 9%</span><span className="tabular-nums">{money(tax)}</span></div>
        <div className="flex justify-between font-semibold text-charcoal"><span>Total</span><span className="tabular-nums">{money(total)}</span></div>
      </div>
    </div>
  );
}
