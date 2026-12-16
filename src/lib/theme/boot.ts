import { DEFAULT_THEME_ID, THEMES, themeChrome } from './recipes';
import { THEME_CACHE_KEY, MODE_CACHE_KEY } from './dom';
import { THEME_MODES } from './theme';

const ids = THEMES.map(({ id }) => id);
const desktopOnly = THEMES.filter((entry) => entry.desktopOnly).map(({ id }) => id);
const lightChrome = ids.filter((id) => themeChrome(id, 'light') === 'light');

/** Parser-blocking dashboard script. Interpolate only constants from the app. */
export const THEME_BOOT_SOURCE = `(function () {
  try {
    var root = document.documentElement;
    var fallback = ${JSON.stringify(DEFAULT_THEME_ID)};
    var pref;
    try {
      var raw = window.localStorage.getItem('${THEME_CACHE_KEY}');
      pref = raw === null ? {
        theme: fallback,
        mode: window.localStorage.getItem('${MODE_CACHE_KEY}') === 'dark' ? 'dark' : 'light'
      } : JSON.parse(raw);
    } catch (err) { pref = null; }
    if (!pref || ${JSON.stringify(ids)}.indexOf(pref.theme) < 0 ||
        ${JSON.stringify(THEME_MODES)}.indexOf(pref.mode) < 0 ||
        (pref.festive !== undefined && pref.festive !== 'on' && pref.festive !== 'off') ||
        (pref.userId !== undefined && (typeof pref.userId !== 'number' || pref.userId < 1 ||
          pref.userId > 9007199254740991 || pref.userId % 1 !== 0)) ||
        Object.keys(pref).length !== (pref.festive === undefined ? 2 : 3) + (pref.userId === undefined ? 0 : 1)) {
      pref = { theme: fallback, mode: 'light' };
    }
    var coarse = window.matchMedia && window.matchMedia('(pointer: coarse)').matches;
    var touch = coarse || (/Mac/.test(navigator.platform) && navigator.maxTouchPoints > 1);
    var theme = touch && ${JSON.stringify(desktopOnly)}.indexOf(pref.theme) >= 0 ? fallback : pref.theme;
    var dark = pref.mode === 'dark' || (pref.mode === 'system' && window.matchMedia &&
      window.matchMedia('(prefers-color-scheme: dark)').matches);
    if (theme === fallback) root.removeAttribute('data-theme');
    else root.setAttribute('data-theme', theme);
    if (dark) root.setAttribute('data-mode', 'dark');
    else root.removeAttribute('data-mode');
    root.setAttribute('data-chrome', !dark && ${JSON.stringify(lightChrome)}.indexOf(theme) >= 0 ? 'light' : 'dark');
  } catch (err) {}
})();`;
