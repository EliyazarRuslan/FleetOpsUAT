'use client';

import { allTerms } from '../_content/glossary';
import { BasicsArticle } from './BasicsArticle';
import { FlowDiagram } from './FlowDiagram';
import { ModuleArticle } from './ModuleArticle';
import { TermList } from './TermList';
import { PhoneArticle } from './PhoneArticle';
import { useGuideAccess } from './useGuideAccess';

/** The whole guide on one page for printing or saving as PDF. Follows the Show all switch. */
export function PrintView() {
  const { modules, showAll } = useGuideAccess();
  return (
    <div className="ug-print">
      <div className="ug-print-bar">
        <p>
          The whole guide on one page{showAll ? ', every module' : ', for the modules in your menu'}.
          Use Print to save it as a PDF.
        </p>
        <button type="button" className="ug-btn ug-btn-gold" onClick={() => window.print()}>
          Print
        </button>
      </div>

      <header className="ug-print-cover">
        <p className="ug-kicker">FleetOps User Guide</p>
        <h1 className="ug-intro-title ug-display">Welcome to FleetOps</h1>
        <p className="ug-lead">Every job, vehicle and claim lives here. This guide shows you around.</p>
      </header>
      <FlowDiagram />

      <section className="ug-print-part" aria-labelledby="print-basics-h">
        <h2 id="print-basics-h" className="ug-module-title ug-display">The basics</h2>
        <BasicsArticle mode="print" />
      </section>

      {modules.map((m) => (
        <div key={m.slug} className="ug-print-part">
          <ModuleArticle module={m} mode="print" />
        </div>
      ))}

      <div className="ug-print-part">
        <PhoneArticle mode="print" />
      </div>

      <section className="ug-print-part" aria-labelledby="print-glossary-h">
        <h2 id="print-glossary-h" className="ug-module-title ug-display">Glossary</h2>
        <TermList terms={allTerms(modules)} idPrefix="print-" />
      </section>
    </div>
  );
}
