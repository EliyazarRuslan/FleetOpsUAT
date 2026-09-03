import type { ChecklistPhotos } from '@/lib/detailingChecklist';

/** Pure state helpers for detaching a saved photo URL client-side after the
 *  server confirmed removal — mirrors removeDetailingJobPhoto's three targets. */
export function withoutUrl(urls: string[], url: string): string[] {
  return urls.filter((u) => u !== url);
}

export function checklistWithoutUrl(cl: ChecklistPhotos, url: string): ChecklistPhotos {
  return { front: withoutUrl(cl.front, url), back: withoutUrl(cl.back, url), obu: withoutUrl(cl.obu, url) };
}

export function pairsWithoutUrl<T extends { photos: string[] }>(pairs: T[], url: string): T[] {
  return pairs.map((p) => (p.photos.includes(url) ? { ...p, photos: withoutUrl(p.photos, url) } : p));
}
