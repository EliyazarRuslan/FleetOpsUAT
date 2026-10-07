'use client';

import AdditionalChargesTable from './AdditionalChargesTable';
import GeneralRatesSection from './GeneralRatesPanel';
import RatesPanel from './RatesPanel';
import RateTabTitle from './RateTabTitle';

/** Limousine → Rates → Disposal: the Normal Period and Peak Period vehicle
 *  matrices, the Malaysia Disposal table, then the Additional charges. */
export function DisposalRatesTab({ label }: { label: string }) {
  return (
    <section className="card overflow-hidden p-0" aria-labelledby="lj-disposal-rates-heading">
      <div className="border-b border-[var(--color-warm-border)] px-5 py-4">
        <p className="label-th">Rate tables</p>
        <RateTabTitle tabKey="DISPOSAL" label={label} headingId="lj-disposal-rates-heading" />
      </div>
      <RatesPanel key="standard" set="standard" title="Normal Period" />
      <RatesPanel key="peak" set="peak" title="Peak Period" />
      <GeneralRatesSection part="malaysia" />
      <div className="px-5 py-4"><AdditionalChargesTable scope="other" /></div>
    </section>
  );
}

/** Limousine → Rates → Chauffeur: the hourly rates and additional charges
 *  that price Chauffeur jobs. */
export function ChauffeurRatesTab({ label }: { label: string }) {
  return (
    <section className="card overflow-hidden p-0" aria-labelledby="lj-chauffeur-rates-heading">
      <div className="border-b border-[var(--color-warm-border)] px-5 py-4">
        <p className="label-th">Rate tables</p>
        <RateTabTitle tabKey="CHAUFFEUR" label={label} headingId="lj-chauffeur-rates-heading" />
      </div>
      <GeneralRatesSection part="chauffeur" />
      <div className="px-5 py-4"><AdditionalChargesTable scope="chauffeur" /></div>
    </section>
  );
}
