import type { GuideRecipe } from '../_content/types';
import { listKeys, uniqueAnchors } from '../_lib/anchors';

/** "How do I…" answers as accordions. `open` expands them all (print). */
export function RecipeList({ recipes, open = false, idPrefix = '' }: { recipes: readonly GuideRecipe[]; open?: boolean; idPrefix?: string }) {
  const ids = uniqueAnchors(`${idPrefix}how`, recipes.map((r) => r.question));
  return (
    <div className="ug-recipes">
      {recipes.map((r, i) => (
        <details key={ids[i]} id={ids[i]} className="ug-recipe" open={open || undefined}>
          <summary className="ug-recipe-q">
            <span>{r.question}</span>
            <svg className="ug-recipe-icon" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
              <path d="M10 4.5v11M4.5 10h11" strokeLinecap="round" />
            </svg>
          </summary>
          <div className="ug-recipe-a">
            <ol className="ug-recipe-steps">
              {listKeys(r.steps).map((k, j) => (
                <li key={k}>{r.steps[j]}</li>
              ))}
            </ol>
            {r.tip ? (
              <p className="ug-tip">
                <span className="ug-tip-label">Tip</span>
                <span>{r.tip}</span>
              </p>
            ) : null}
          </div>
        </details>
      ))}
    </div>
  );
}
