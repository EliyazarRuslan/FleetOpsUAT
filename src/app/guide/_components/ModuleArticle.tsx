import Link from 'next/link';
import { GROUP_LABELS } from '@/components/layout/nav-config';
import StatusBadge from '@/components/ui/StatusBadge';
import type { GuideModule } from '../_content/types';
import { NavIcon } from './ModuleCard';
import { ModuleAccessNote, ModulePager } from './ModuleExtras';
import { RecipeList } from './RecipeList';
import { TermList } from './TermList';
import { tourIds as toursAnchors } from '../_lib/anchors';
import { TourList } from './TourList';

interface Props {
  module: GuideModule;
  /** `print` drops interactive parts, opens every recipe and steps headings down one level. */
  mode?: 'page' | 'print';
}

function OnThisPage({ module, tourIds }: { module: GuideModule; tourIds: readonly string[] }) {
  const links = [
    ...module.tour.map((t, i) => ({ href: `#${tourIds[i]}`, label: t.heading })),
    ...(module.recipes.length > 0 ? [{ href: '#recipes', label: 'How do I…' }] : []),
    ...(module.terms.length > 0 ? [{ href: '#words', label: "Words you'll hear" }] : []),
    ...(module.watchOut.length > 0 ? [{ href: '#watch-out', label: 'Watch out' }] : []),
  ];
  if (links.length < 2) return null;
  return (
    <nav className="ug-onpage" aria-label="On this page">
      <span className="ug-onpage-label">On this page</span>
      <ul className="ug-onpage-list">
        {links.map((l) => (
          <li key={l.href}>
            <a href={l.href} className="ug-onpage-link">{l.label}</a>
          </li>
        ))}
      </ul>
    </nav>
  );
}

/** One module's guide: purpose hero, tour, recipes, words, watch-outs. Shared by the module page and print. */
export function ModuleArticle({ module, mode = 'page' }: Props) {
  const print = mode === 'print';
  const Title = print ? 'h2' : 'h1';
  const Sub = print ? 'h3' : 'h2';
  const sub = (id: string) => (print ? `${module.slug}-${id}` : id);
  const headingId = `ug-module-${module.slug}`;
  const idPrefix = print ? `${module.slug}-` : '';
  const tourIds = toursAnchors(module.tour, idPrefix);

  return (
    <article className="ug-module" data-mode={mode} aria-labelledby={headingId}>
      <header className="ug-module-hero">
        <NavIcon href={module.href} className="ug-module-watermark" />
        <p className="ug-kicker">{GROUP_LABELS[module.group]}</p>
        <Title id={headingId} className="ug-module-title ug-display">{module.title}</Title>
        {module.purpose ? <p className="ug-lead">{module.purpose}</p> : null}
        {module.whoUsesIt ? (
          <p className="ug-who">
            <span className="ug-who-label">Who uses it</span>
            <span>{module.whoUsesIt}</span>
          </p>
        ) : null}
        {print ? null : (
          <Link href={module.href} className="ug-btn ug-btn-dark ug-open">
            Open {module.title} →
          </Link>
        )}
      </header>

      {print ? null : <ModuleAccessNote href={module.href} />}
      {print ? null : <OnThisPage module={module} tourIds={tourIds} />}

      <TourList tours={module.tour} href={module.href} idPrefix={idPrefix} headingLevel={print ? 3 : 2} eagerAll={print} />

      {module.recipes.length > 0 ? (
        <section id={sub('recipes')} className="ug-block" aria-labelledby={`${sub('recipes')}-h`}>
          <Sub id={`${sub('recipes')}-h`} className="ug-h2 ug-display">How do I…</Sub>
          <RecipeList recipes={module.recipes} open={print} idPrefix={idPrefix} />
        </section>
      ) : null}

      {module.terms.length > 0 ? (
        <section id={sub('words')} className="ug-block" aria-labelledby={`${sub('words')}-h`}>
          <Sub id={`${sub('words')}-h`} className="ug-h2 ug-display">Words you&rsquo;ll hear</Sub>
          <TermList terms={module.terms} idPrefix={idPrefix} />
        </section>
      ) : null}

      {module.watchOut.length > 0 ? (
        <section id={sub('watch-out')} className="ug-block ug-watch" aria-labelledby={`${sub('watch-out')}-h`}>
          <div className="ug-watch-head">
            <StatusBadge tone="warning">Careful</StatusBadge>
            <Sub id={`${sub('watch-out')}-h`} className="ug-h2 ug-display">Watch out</Sub>
          </div>
          <ul className="ug-watch-list">
            {module.watchOut.map((w) => (
              <li key={w}>{w}</li>
            ))}
          </ul>
        </section>
      ) : null}

      {print ? null : <ModulePager slug={module.slug} />}
    </article>
  );
}
