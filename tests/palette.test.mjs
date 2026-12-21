// Colour tokens (lib/palette.js): stored keys stay stable, and every text colour used on the
// accent hero, accent buttons and accent links keeps WCAG AA contrast (4.5:1) in light and dark.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as L from '../logic.js';

// ---------- WCAG 2.x relative luminance and contrast (no dependencies) ----------

const rgb = (hex) => {
  assert.match(hex, /^#[0-9a-f]{6}$/i, `${hex} is a #rrggbb colour`);
  return [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
};
const channel = (c) => {
  const s = c / 255;
  return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
};
const luminance = ([r, g, b]) => 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
const contrast = (a, b) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};
// Colour `fg` at opacity `alpha` composited over `bg` (what the browser paints).
const over = (fg, alpha, bg) => fg.map((v, i) => Math.round(v * alpha + bg[i] * (1 - alpha)));
const AA = 4.5;

test('contrast helper matches the WCAG reference values', () => {
  assert.equal(contrast(rgb('#ffffff'), rgb('#000000')).toFixed(2), '21.00');
  assert.equal(contrast(rgb('#ffffff'), rgb('#767676')).toFixed(2), '4.54');
  assert.equal(contrast(rgb('#257de0'), rgb('#ffffff')).toFixed(2), '4.13', "today's blue alone fails AA with white text");
});

// Surfaces come from styles.css, the file that ships, so the check follows any change there.
function surfaces() {
  const css = readFileSync(new URL('../styles.css', import.meta.url), 'utf8');
  const light = css.match(/^:root\s*\{([\s\S]*?)\n\}/m)[1];
  const dark = css.match(/@media \(prefers-color-scheme: dark\)\s*\{\s*:root\s*\{([\s\S]*?)\}/)[1];
  const read = (block, name) => block.match(new RegExp(`--${name}:\\s*(#[0-9a-f]{6})`, 'i'))[1];
  return {
    light: { surface: read(light, 'surface'), page: read(light, 'page') },
    dark: { surface: read(dark, 'surface'), page: read(dark, 'page') },
  };
}

// ---------- Keys ----------

test('accent and category colour keys are the stored W1 keys, in the same order', () => {
  assert.equal(L.DEFAULT_ACCENT, 'ocean');
  assert.deepEqual(L.ACCENT_KEYS, ['ocean', 'teal', 'violet', 'rose', 'amber', 'emerald', 'graphite']);
  assert.deepEqual(Object.keys(L.ACCENTS), L.ACCENT_KEYS);
  assert.deepEqual(L.CATEGORY_COLOR_KEYS, ['blue', 'orange', 'aqua', 'yellow', 'magenta', 'green', 'violet', 'red']);
  assert.deepEqual(Object.keys(L.CATEGORY_COLORS), L.CATEGORY_COLOR_KEYS);
});

test('every accent has a name and light and dark steps', () => {
  for (const key of L.ACCENT_KEYS) {
    const a = L.ACCENTS[key];
    assert.equal(typeof a.name, 'string');
    assert.ok(a.name.length > 0);
    for (const mode of ['light', 'dark']) {
      for (const part of ['from', 'to', 'solid', 'text']) rgb(a[mode][part]);
    }
  }
});

// ---------- Contrast ----------

test('white hero text keeps 4.5:1 on every accent gradient stop, in light and dark', () => {
  const ink = rgb(L.HERO.text);
  assert.deepEqual(ink, [255, 255, 255]);
  const failures = [];
  for (const key of L.ACCENT_KEYS) {
    for (const mode of ['light', 'dark']) {
      for (const stop of ['from', 'to']) {
        const bg = rgb(L.ACCENTS[key][mode][stop]);
        const tile = over([0, 0, 0], L.HERO.tileShade, bg); // the Income / Spent tiles inside the hero
        const pairs = {
          text: contrast(ink, bg),
          muted: contrast(over(ink, L.HERO.mutedAlpha, bg), bg),
          tileText: contrast(ink, tile),
          tileMuted: contrast(over(ink, L.HERO.mutedAlpha, tile), tile),
        };
        for (const [what, ratio] of Object.entries(pairs)) {
          if (ratio < AA) failures.push(`${key} ${mode} ${stop} ${what} ${ratio.toFixed(2)}`);
        }
      }
    }
  }
  assert.deepEqual(failures, []);
});

test('accent buttons (white on solid) and accent text on the page keep 4.5:1', () => {
  const s = surfaces();
  const failures = [];
  for (const key of L.ACCENT_KEYS) {
    for (const mode of ['light', 'dark']) {
      const a = L.ACCENTS[key][mode];
      const button = contrast([255, 255, 255], rgb(a.solid));
      if (button < AA) failures.push(`${key} ${mode} button ${button.toFixed(2)}`);
      for (const plane of ['surface', 'page']) {
        const text = contrast(rgb(a.text), rgb(s[mode][plane]));
        if (text < AA) failures.push(`${key} ${mode} text on ${plane} ${text.toFixed(2)}`);
      }
    }
  }
  assert.deepEqual(failures, []);
});

test('category colours are the validated dataviz hues for light and dark', () => {
  const expected = {
    blue: ['#257de0', '#338ced'],
    orange: ['#f47230', '#e76624'],
    aqua: ['#00b894', '#00a888'],
    yellow: ['#f2a600', '#d28e05'],
    magenta: ['#ee7fac', '#e24d8b'],
    green: ['#008a17', '#0aac23'],
    violet: ['#6a4ce2', '#9887ef'],
    red: ['#ec4647', '#eb6263'],
  };
  for (const key of L.CATEGORY_COLOR_KEYS) {
    const c = L.CATEGORY_COLORS[key];
    assert.deepEqual([c.light, c.dark], expected[key], key);
    assert.ok(c.name.length > 0);
  }
});

// ---------- Emoji ----------

test('cleanEmoji keeps only the first grapheme of what was typed', () => {
  assert.equal(L.cleanEmoji('🛒'), '🛒');
  assert.equal(L.cleanEmoji('  🍕🍔 '), '🍕');
  assert.equal(L.cleanEmoji('👩‍👩‍👧 family'), '👩‍👩‍👧', 'a ZWJ family is one grapheme');
  assert.equal(L.cleanEmoji('🇿🇦x'), '🇿🇦', 'a flag is one grapheme');
  assert.equal(L.cleanEmoji('🛡️'), '🛡️', 'keeps the emoji presentation selector');
  assert.equal(L.cleanEmoji('Ab'), 'A');
  assert.equal(L.cleanEmoji(''), '');
  assert.equal(L.cleanEmoji('   '), '');
  assert.equal(L.cleanEmoji(null), '');
});

test('cleanEmoji falls back to the first code point without Intl.Segmenter', () => {
  assert.equal(L.cleanEmoji(' 🍕🍔', null), '🍕');
  assert.equal(L.cleanEmoji('', null), '');
});

test('emoji suggestions fill whole rows of 8 with unique single graphemes', () => {
  const list = L.EMOJI_SUGGESTIONS;
  assert.ok(list.length >= 32);
  assert.equal(list.length % 8, 0);
  assert.equal(new Set(list).size, list.length);
  for (const e of list) assert.equal(L.cleanEmoji(e), e, `${e} is one grapheme`);
});
