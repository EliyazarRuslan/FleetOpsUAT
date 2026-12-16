export type Rgb = readonly [number, number, number];

const toLinear = (c: number) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const fromLinear = (c: number) => (c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055);

const oklabToLinearSrgb = (l: number, a: number, b: number): readonly [number, number, number] => {
  const l_ = (l + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m_ = (l - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s_ = (l - 0.0894841775 * a - 1.291485548 * b) ** 3;
  return [
    4.0767416621 * l_ - 3.3077115913 * m_ + 0.2309699292 * s_,
    -1.2684380046 * l_ + 2.6097574011 * m_ - 0.3413193965 * s_,
    -0.0041960863 * l_ - 0.7034186147 * m_ + 1.707614701 * s_,
  ];
};

const linearSrgbToOklab = (r: number, g: number, b: number): readonly [number, number, number] => {
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ];
};

// Matrix round-off peaks at 1.3033379509e-7 on the blue channel of #FFFF00.
const GAMUT_EPSILON = 1.303338e-7;
const inGamut = (rgb: readonly number[]) => rgb.every((c) => c >= -GAMUT_EPSILON && c <= 1 + GAMUT_EPSILON);

/**
 * OKLCH (L 0..1, C 0..0.4, h degrees) to an in-gamut 8-bit sRGB triple.
 * Near black, rounding can shift the hue by more than 12° after gamut mapping.
 * If rounding one channel the other way cannot preserve it, keep reducing
 * chroma at the same lightness. At C <= 0.01 the result is effectively neutral.
 */
export function oklch(l: number, c: number, h: number): Rgb {
  const rad = (h * Math.PI) / 180;
  const hueError = (degrees: number) => {
    const delta = Math.abs((degrees - h) % 360);
    return Math.min(delta, 360 - delta);
  };
  for (let chroma = c; ; chroma = Math.max(0, chroma - 0.002)) {
    const linear = oklabToLinearSrgb(l, chroma * Math.cos(rad), chroma * Math.sin(rad));
    if (chroma > 0 && !inGamut(linear)) continue;
    const channels = linear.map((v) => Math.min(1, Math.max(0, fromLinear(v))) * 255);
    const rgb: Rgb = [Math.round(channels[0]), Math.round(channels[1]), Math.round(channels[2])];
    if (!(chroma > 0 && chroma < c)) return rgb;

    const rounded = toOklch(rgb);
    if (rounded.c <= 0.01 || hueError(rounded.h) <= 12) return rgb;
    for (let i = 0; i < 3; i += 1) {
      const alternate: [number, number, number] = [...rgb];
      alternate[i] += Math.sign(channels[i] - rgb[i]);
      const candidate = toOklch(alternate);
      if (candidate.c > 0.01 && hueError(candidate.h) <= 12) return alternate;
    }
  }
}

/** sRGB triple to OKLCH. */
export function toOklch(rgb: Rgb): { l: number; c: number; h: number } {
  const [l, a, b] = linearSrgbToOklab(toLinear(rgb[0] / 255), toLinear(rgb[1] / 255), toLinear(rgb[2] / 255));
  const h = ((Math.atan2(b, a) * 180) / Math.PI + 360) % 360;
  return { l, c: Math.hypot(a, b), h };
}

const relativeLuminance = (rgb: Rgb) => {
  const [r, g, b] = rgb.map((c) => toLinear(c / 255));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};

/** WCAG 2.x contrast ratio. */
export function contrast(a: Rgb, b: Rgb): number {
  const la = relativeLuminance(a);
  const lb = relativeLuminance(b);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

/** Opaque mix of top over bottom at alpha (0..1). */
export function mix(top: Rgb, bottom: Rgb, alpha: number): Rgb {
  const channel = (i: number) => Math.round(top[i] * alpha + bottom[i] * (1 - alpha));
  return [channel(0), channel(1), channel(2)];
}

export function hex(rgb: Rgb): string {
  return '#' + rgb.map((c) => c.toString(16).padStart(2, '0')).join('').toUpperCase();
}

export function parseHex(value: string): Rgb {
  if (!/^#[0-9a-f]{6}$/i.test(value)) throw new Error(`Not a hex colour: ${value}`);
  const n = Number.parseInt(value.slice(1), 16);
  return [n >> 16, (n >> 8) & 255, n & 255];
}

const MIN_LIGHTNESS = 0.05;
const MAX_LIGHTNESS = 0.99;

/** @internal Move just inside the lightness bounds until the rounded colour respects them. */
export function boundedColor(l: number, c: number, h: number): Rgb {
  let target = l;
  let rgb = oklch(target, c, h);
  let actual = toOklch(rgb).l;
  let corrections = 0;
  while (actual < MIN_LIGHTNESS || actual > MAX_LIGHTNESS) {
    if (corrections >= 20) throw new Error('Lightness clamp not reachable');
    corrections += 1;
    target += actual < MIN_LIGHTNESS ? 0.001 : -0.001;
    rgb = oklch(target, c, h);
    actual = toOklch(rgb).l;
  }
  return rgb;
}

/**
 * Move toward the requested contrast, returning the last colour even if the
 * ratio is unreachable. The theme contrast matrix checks for unmet ratios.
 */
export function reach(color: Rgb, backgrounds: readonly Rgb[], ratio: number, direction: 1 | -1): Rgb {
  const { l, c, h } = toOklch(color);
  if (direction === 1 ? l >= MAX_LIGHTNESS : l <= MIN_LIGHTNESS) return color;
  let lightness = l;
  let current = color;
  for (let i = 0; i < 95 && backgrounds.some((bg) => contrast(current, bg) < ratio); i += 1) {
    lightness = Math.min(MAX_LIGHTNESS, Math.max(MIN_LIGHTNESS, lightness + direction * 0.01));
    current = boundedColor(lightness, c, h);
    if (lightness === (direction === 1 ? MAX_LIGHTNESS : MIN_LIGHTNESS)) break;
  }
  return current;
}
