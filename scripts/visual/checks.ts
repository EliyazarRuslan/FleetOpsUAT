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
      // Not something a finger aims at: a 1px screen-reader-only input, or a subtree hidden from input.
      if ((width <= 1 && height <= 1) || el.closest('[aria-hidden="true"],[inert]')) continue;
      const bounds = toolbar?.getBoundingClientRect();
      const slack = 0.5; // fractional layout is not clipping
      const clipped = bounds && (left < bounds.left - slack || top < bounds.top - slack ||
        right > bounds.right + slack || bottom > bounds.bottom + slack);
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
// true: the header stays in view once its own position has scrolled past the top of its
// scroller. false: it scrolls away, or a rendered table has no header. null: no table, or
// the page is too short to scroll the header away, so stickiness cannot be observed.
export async function measureStickyHeader(page: Page) {
  return page.evaluate(async () => {
    const shown = (el: HTMLElement) => el.offsetWidth > 0 && el.offsetHeight > 0;
    const head = Array.from(document.querySelectorAll('thead')).find(shown);
    if (!head) return Array.from(document.querySelectorAll('table')).some(shown) ? false : null;
    const table = head.closest('table');
    // A pinned <th> leaves the <thead> box scrolling, so measure the first cell.
    const cell = head.querySelector('th, td') ?? head;
    const page = document.scrollingElement;
    const overflows = (el: Element) => el.scrollHeight > el.clientHeight &&
      (el === page || /(auto|scroll)/.test(getComputedStyle(el).overflowY));
    let scroller: Element | null = head.parentElement;
    while (scroller && !overflows(scroller)) scroller = scroller.parentElement;
    if (!scroller || !table) return null;
    const box = scroller;
    const edge = () => (box === page ? 0 : box.getBoundingClientRect().top + box.clientTop);
    const distance = cell.getBoundingClientRect().top - edge() + 40;
    if (distance <= 0 || box.scrollHeight - box.clientHeight - box.scrollTop < distance) return null;
    box.scrollBy({ top: distance, behavior: 'instant' });
    await new Promise(resolve => requestAnimationFrame(resolve));
    // The table itself has left the view: nothing for a header to stay above.
    if (table.getBoundingClientRect().bottom <= edge() + head.offsetHeight) return null;
    const top = cell.getBoundingClientRect().top;
    return top >= edge() - 1 && top < edge() + box.clientHeight;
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
