/** Points in unrotated page space, measured from the CropBox's bottom left. */
export type Box = { x: number; y: number; w: number; h: number };
type PageSize = { width: number; height: number };

const hirer = { x: 318, y: 570, w: 166, h: 110 };
const scale = (page: PageSize) => ({ x: page.width / 595.44, y: page.height / 842.4 });

export function defaultBox(page: PageSize): Box {
  const { x, y } = scale(page);
  return { x: hirer.x * x, y: hirer.y * y, w: hirer.w * x, h: hirer.h * y };
}

export function clampBox(box: Box, page: PageSize): Box {
  const w = Math.min(page.width, Math.max(60, box.w));
  const h = Math.min(page.height, Math.max(24, box.h));
  return {
    x: Math.max(0, Math.min(box.x, page.width - w)),
    y: Math.max(0, Math.min(box.y, page.height - h)),
    w, h,
  };
}

export function isNearDefault(box: Box, page: PageSize): boolean {
  const ref = defaultBox(page);
  return Math.abs(box.x - ref.x) <= 40 && Math.abs(box.y - ref.y) <= 40
    && Math.abs((box.x + box.w) - (ref.x + ref.w)) <= 40
    && Math.abs((box.y + box.h) - (ref.y + ref.h)) <= 40;
}

/** A stored (unrotated, CropBox-relative) box as a viewer shows it after rotating the page clockwise. */
export function displayedBox({ x, y, w, h }: Box, width: number, height: number, angle: number): Box {
  switch (angle) {
    case 90: return { x: y, y: width - x - w, w: h, h: w };
    case 180: return { x: width - x - w, y: height - y - h, w, h };
    case 270: return { x: height - y - h, y: x, w: h, h: w };
    default: return { x, y, w, h };
  }
}

/** Inverse of displayedBox: a box drawn on the upright preview, in stored (unrotated) space. */
export function storedBox(d: Box, width: number, height: number, angle: number): Box {
  switch (angle) {
    case 90: return { x: width - d.y - d.h, y: d.x, w: d.h, h: d.w };
    case 180: return { x: width - d.x - d.w, y: height - d.y - d.h, w: d.w, h: d.h };
    case 270: return { x: d.y, y: height - d.x - d.w, w: d.h, h: d.w };
    default: return { ...d };
  }
}

/** Offsets in reading order from the displayed box's lower left. Skip the witness NRIC line. */
export function valueOffsets(box: Box, page: PageSize) {
  const rows = [[352, -15], [374, -27], [364, -39], [356, -83], [356, -107]];
  if (!isNearDefault(box, page)) return rows.map((_, i) => ({ dx: 0, dy: -12 - i * 10 }));
  const { x, y } = scale(page);
  return rows.map(([baselineX, dy]) => ({ dx: (baselineX - hirer.x) * x, dy: dy * y }));
}
