// ui/theme.js turns lib/palette.js into CSS variables (one source for the colours).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as L from '../logic.js';
import { themeCSS, themeColors } from '../ui/theme.js';

const css = themeCSS();
const [lightPart, darkPart] = css.split('@media (prefers-color-scheme: dark)');
const rule = (part, selector) => {
  const at = part.indexOf(`${selector} {`);
  assert.ok(at >= 0, `${selector} is defined`);
  return part.slice(at, part.indexOf('}', at));
};

test('every accent sets the hero stops, the solid and the text colour, for light and dark', () => {
  assert.ok(darkPart, 'has a dark block');
  for (const key of L.ACCENT_KEYS) {
    for (const [part, mode] of [
      [lightPart, 'light'],
      [darkPart, 'dark'],
    ]) {
      const a = L.ACCENTS[key][mode];
      const r = rule(part, `[data-accent="${key}"]`);
      assert.ok(r.includes(`--hero-from: ${a.from};`), `${key} ${mode} from`);
      assert.ok(r.includes(`--hero-to: ${a.to};`), `${key} ${mode} to`);
      assert.ok(r.includes(`--accent: ${a.solid};`), `${key} ${mode} solid`);
      assert.ok(r.includes(`--accent-text: ${a.text};`), `${key} ${mode} text`);
    }
  }
});

test('category colours become --cat-* variables and data-color sets --c', () => {
  for (const key of L.CATEGORY_COLOR_KEYS) {
    assert.ok(rule(lightPart, ':root').includes(`--cat-${key}: ${L.CATEGORY_COLORS[key].light};`), `${key} light`);
    assert.ok(rule(darkPart, ':root').includes(`--cat-${key}: ${L.CATEGORY_COLORS[key].dark};`), `${key} dark`);
    assert.ok(rule(lightPart, `[data-color="${key}"]`).includes(`--c: var(--cat-${key});`));
  }
});

test('hero ink comes from the palette values the contrast test checks', () => {
  const root = rule(lightPart, ':root');
  assert.ok(root.includes(`--hero-ink: ${L.HERO.text};`));
  assert.ok(root.includes(`--hero-muted: rgba(255, 255, 255, ${L.HERO.mutedAlpha});`));
  assert.ok(root.includes(`--hero-tile: rgba(0, 0, 0, ${L.HERO.tileShade});`));
});

test('the Android status bar colour is the first hero stop of the accent, for light and dark', () => {
  for (const key of L.ACCENT_KEYS) {
    assert.deepEqual(themeColors(key), { light: L.ACCENTS[key].light.from, dark: L.ACCENTS[key].dark.from }, key);
  }
  const fallback = { light: L.ACCENTS[L.DEFAULT_ACCENT].light.from, dark: L.ACCENTS[L.DEFAULT_ACCENT].dark.from };
  assert.deepEqual(themeColors('no-such-accent'), fallback);
  assert.deepEqual(themeColors(undefined), fallback);
});
