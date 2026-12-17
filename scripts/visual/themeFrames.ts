import assert from 'node:assert/strict';
import { parseHex } from '@/lib/theme/color';
import { resolvedLooks } from '@/lib/theme/pinned';
import type { ThemePref } from '@/lib/theme/theme';

type ThemeFrame = {
  atMs: number;
  theme: string;
  mode: string;
  chrome: string | null;
  bodyBackground: string | null;
  htmlBackground: string | null;
};

type FrameWindow = Window & { __themeFrames?: ThemeFrame[]; __themeAuthEndMs?: number };

// Self-contained for Playwright. Never wait for the expected look or a loading
// element before recording: either could hide the very first incorrect frame.
export function startThemeFrames(defaultId: string) {
  const target = window as FrameWindow;
  const frames: ThemeFrame[] = [];
  target.__themeFrames = frames;
  const probe = {
    id: 0,
    sample() {
      const root = document.documentElement;
      frames.push({
        atMs: performance.now(),
        theme: root?.dataset.theme ?? defaultId,
        mode: root?.dataset.mode ?? 'light',
        chrome: root?.dataset.chrome ?? null,
        bodyBackground: document.body ? getComputedStyle(document.body).backgroundColor : null,
        htmlBackground: root ? getComputedStyle(root).backgroundColor : null,
      });
      probe.id = requestAnimationFrame(probe.sample);
    },
  };
  const observer = new PerformanceObserver(list => {
    for (const entry of list.getEntries() as PerformanceResourceTiming[]) {
      const url = new URL(entry.name);
      if (url.origin !== location.origin || url.pathname !== '/api/auth/me') continue;
      cancelAnimationFrame(probe.id);
      observer.disconnect();
      // Resource observers run asynchronously. Exclude callbacks after the
      // actual response boundary, even if the observer runs a frame later.
      while (frames.length && frames[frames.length - 1].atMs >= entry.responseEnd) frames.pop();
      target.__themeAuthEndMs = entry.responseEnd;
      break;
    }
  });
  observer.observe({ type: 'resource' });
  probe.id = requestAnimationFrame(probe.sample);
}

export function themeFramesDone() {
  return (window as FrameWindow).__themeAuthEndMs !== undefined;
}

export function readThemeFrames() {
  return (window as FrameWindow).__themeFrames ?? [];
}

const visible = (color: string | null): color is string => color !== null && color !== 'rgba(0, 0, 0, 0)' && color !== 'transparent';

export function summarizeFrames(theme: ThemePref, frames: ThemeFrame[]) {
  const look = resolvedLooks().find(entry => entry.id === theme.theme && entry.mode === theme.mode);
  assert(look, 'Expected a resolved drive theme');
  // Use the independent pins, not custom properties from a possibly wrong frame.
  const backgrounds = [look.tokens['--ds-bg-page'], look.tokens['--ds-surface']]
    .map(value => 'rgb(' + parseHex(value).join(', ') + ')');
  const index = frames.findIndex(frame => {
    const colors = [frame.bodyBackground, frame.htmlBackground].filter(visible);
    return frame.theme !== look.id || frame.mode !== look.mode || frame.chrome !== look.chrome ||
      colors.length === 0 || colors.some(color => !backgrounds.includes(color));
  });
  return {
    firstPaint: frames[0] ?? null,
    frameCount: frames.length,
    firstMismatchingFrame: index < 0 ? null : { index, ...frames[index] },
  };
}

// Offsets refer to the original response text, before React or the HTML parser
// can move nodes. Next also serializes the boot source inside a flight script.
export function bootPosition(html: string, frames: ThemeFrame[]) {
  const boot = Array.from(html.matchAll(/(<script\b[^>]*\bnonce\s*=[^>]*>)([\s\S]*?)<\/script\s*>/gi))
    .find(([, , text]) => text.trimStart().startsWith('(function') && text.includes('fleetops:theme') && text.includes('data-chrome'));
  const htmlIndex = html.search(/<html\b/i);
  const bodyIndex = html.search(/<body\b/i);
  const loadingSurfaceIndex = html.search(/<div\b[^>]*\bclass=["'][^"']*\bbg-surface\b[^"']*["']/i);
  const first = frames.find(frame => visible(frame.htmlBackground) || visible(frame.bodyBackground));
  const firstBackgroundTag = visible(first?.htmlBackground ?? null) ? 'html'
    : visible(first?.bodyBackground ?? null) ? 'body' : null;
  return {
    bootScriptIndex: boot?.index ?? -1,
    bootTextIndex: boot ? boot.index + boot[1].length + boot[2].indexOf('(function') : -1,
    htmlIndex, bodyIndex, loadingSurfaceIndex, firstBackgroundTag,
    firstBackgroundIndex: firstBackgroundTag === 'html' ? htmlIndex : firstBackgroundTag === 'body' ? bodyIndex : -1,
  };
}
