import type { Page } from 'playwright';

type Control = { tag: string; id?: string; firstClass?: string; label?: string | null; text?: string | null };

export function controlSelector({ tag, id, firstClass, label, text }: Control) {
  const name = (label?.trim() || text || '').trim().replace(/\s+/g, ' ').slice(0, 40);
  const path = tag + (id ? '#' + id : firstClass ? '.' + firstClass : '');
  return name ? path + ' ' + JSON.stringify(name) : path;
}

export async function measureControls(page: Page) {
  const controls = await page.evaluate(() => {
    const selector = 'button,a,input,select,[role=button],[role=tab],[role=menuitem]';
    const results = [];
    let count = 0;
    for (const el of document.querySelectorAll(selector)) {
      const toolbar = el.closest('[data-toolbar]');
      if (!toolbar && (innerWidth > 767 || count >= 200)) continue;
      const { width, height, left, top, right, bottom } = el.getBoundingClientRect();
      if (!width || !height || getComputedStyle(el).visibility !== 'visible' || el.closest('details:not([open])')) continue;
      const bounds = toolbar?.getBoundingClientRect();
      const clipped = bounds && (left < bounds.left || top < bounds.top || right > bounds.right || bottom > bounds.bottom);
      const target = innerWidth <= 767 && count < 200 && (width < 44 || height < 44);
      if (!target && !clipped) continue;
      if (target) count++;
      results.push({
        tag: el.localName, id: el.id, firstClass: el.classList[0], label: el.getAttribute('aria-label'),
        text: el.textContent, width, height, target, clipped,
      });
    }
    return results;
  });
  return {
    targets: controls.filter(c => c.target).map(c => ({ selector: controlSelector(c), width: c.width, height: c.height })),
    clipped: controls.filter(c => c.clipped).map(controlSelector),
  };
}

// Run last. Scrolling may change the page, including lazy-loaded content.
export async function measureStickyHeader(page: Page) {
  return page.evaluate(async () => {
    const main = document.querySelector('main');
    const head = Array.from(document.querySelectorAll('thead')).find(el => el.offsetWidth && el.offsetHeight);
    if (!head) return Array.from(document.querySelectorAll('table')).some(t => t.offsetWidth && t.offsetHeight) ? false : null;
    if (!main) return false;
    let container = head.parentElement;
    while (container && container !== main) {
      if (/(auto|scroll)/.test(getComputedStyle(container).overflowY) && container.scrollHeight > container.clientHeight) break;
      container = container.parentElement;
    }
    const scroller = container ?? main;
    main.scrollBy({ top: 400, behavior: 'instant' });
    await new Promise(resolve => requestAnimationFrame(resolve));
    const top = scroller.getBoundingClientRect().top + scroller.clientTop;
    return Math.abs(head.getBoundingClientRect().top - top) <= 1;
  });
}

type ShiftWindow = Window & { __visualHeading?: { frame: number; min: number; max: number } };

// Installed before navigation so even the first frame containing a heading counts.
export function startShift() {
  const probe = {
    frame: 0, min: Infinity, max: -Infinity,
    sample() {
      const heading = document.querySelector('main h1');
      if (heading?.getClientRects().length && getComputedStyle(heading).visibility === 'visible') {
        const { top } = heading.getBoundingClientRect();
        probe.min = Math.min(probe.min, top);
        probe.max = Math.max(probe.max, top);
      }
      probe.frame = requestAnimationFrame(probe.sample);
    },
  };
  (window as ShiftWindow).__visualHeading = probe;
  probe.frame = requestAnimationFrame(probe.sample);
}

export function finishShift() {
  const probe = (window as ShiftWindow).__visualHeading;
  if (!probe) throw Error('Heading probe was not installed');
  cancelAnimationFrame(probe.frame);
  return Number.isFinite(probe.min) ? probe.max - probe.min : 0;
}
