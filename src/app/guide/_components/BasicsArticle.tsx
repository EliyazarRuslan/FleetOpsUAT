import { BASICS, BASICS_RECIPES, BASICS_SHOT_HREF } from '../_content/basics';
import { RecipeList } from './RecipeList';
import { TourList } from './TourList';

/** The Basics tour and recipes. Shared by /guide/basics (which adds its own intro) and print. */
export function BasicsArticle({ mode = 'page' }: { mode?: 'page' | 'print' }) {
  const print = mode === 'print';
  const Sub = print ? 'h3' : 'h2';
  const idPrefix = print ? 'basics-' : '';
  return (
    <>
      <TourList tours={BASICS} href={BASICS_SHOT_HREF} idPrefix={idPrefix} headingLevel={print ? 3 : 2} eagerAll={print} />
      <section id={print ? undefined : 'recipes'} className="ug-block" aria-labelledby={print ? undefined : 'recipes-h'}>
        <Sub id={print ? undefined : 'recipes-h'} className="ug-h2 ug-display">How do I…</Sub>
        <RecipeList recipes={BASICS_RECIPES} open={print} idPrefix={idPrefix} />
      </section>
    </>
  );
}
