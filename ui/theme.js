// Theme: CSS variables generated from lib/palette.js (the one place colours are defined), and
// the open budget's accent on <html data-accent>. Any element with data-accent / data-color
// gets that accent's or category colour's variables (swatches, budget dots).
import * as L from '../logic.js';

const rgba = (hex, alpha) => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
};

const accentVars = (m) => `--hero-from: ${m.from}; --hero-to: ${m.to}; --accent: ${m.solid}; --accent-text: ${m.text};`;
const categoryVars = (mode) => L.CATEGORY_COLOR_KEYS.map((k) => `--cat-${k}: ${L.CATEGORY_COLORS[k][mode]};`).join(' ');
const accentRules = (mode) => L.ACCENT_KEYS.map((k) => `[data-accent="${k}"] { ${accentVars(L.ACCENTS[k][mode])} }`).join('\n');

export function themeCSS() {
  const swatches = L.CATEGORY_COLOR_KEYS.map((k) => `[data-color="${k}"] { --c: var(--cat-${k}); }`).join('\n');
  return [
    `:root { --hero-ink: ${L.HERO.text}; --hero-muted: ${rgba(L.HERO.text, L.HERO.mutedAlpha)}; --hero-tile: rgba(0, 0, 0, ${L.HERO.tileShade}); ${categoryVars('light')} }`,
    accentRules('light'),
    swatches,
    `@media (prefers-color-scheme: dark) {\n:root { ${categoryVars('dark')} }\n${accentRules('dark')}\n}`,
  ].join('\n');
}

export function installTheme() {
  const style = document.createElement('style');
  style.id = 'theme';
  style.textContent = themeCSS();
  document.head.append(style);
}

// The Android status bar (<meta name="theme-color">) continues the accent band at the top.
export function themeColors(key) {
  const a = L.ACCENTS[Object.hasOwn(L.ACCENTS, key ?? '') ? key : L.DEFAULT_ACCENT];
  return { light: a.light.from, dark: a.dark.from };
}

export function applyAccent(key) {
  const k = L.ACCENTS[key] ? key : L.DEFAULT_ACCENT;
  document.documentElement.dataset.accent = k;
  const colors = themeColors(k);
  for (const mode of ['light', 'dark']) {
    const meta = document.querySelector(`meta[name="theme-color"][media*="${mode}"]`);
    if (meta && meta.content !== colors[mode]) meta.content = colors[mode];
  }
}
