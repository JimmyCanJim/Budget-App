// Colours, the single source for the theme. Budgets store keys, never hex values, so the
// light and dark variants come from here (ui/theme.js turns them into CSS variables).
// tests/palette.test.mjs checks every text colour used on these against WCAG AA (4.5:1).

export const DEFAULT_ACCENT = 'ocean';

// Accent per budget. from/to: the hero gradient stops; solid: buttons, the add button, bars
// (white text on it); text: accent-coloured text on the page and cards.
export const ACCENTS = {
  ocean: {
    name: 'Ocean',
    light: { from: '#1a64cc', to: '#1c46a8', solid: '#1f6ad0', text: '#1b62c4' },
    dark: { from: '#1a58b8', to: '#173a85', solid: '#2367c7', text: '#6aabf1' },
  },
  teal: {
    name: 'Teal',
    light: { from: '#0a7068', to: '#0c5466', solid: '#0b7369', text: '#0b7369' },
    dark: { from: '#0a655f', to: '#0b4552', solid: '#0b7369', text: '#3cc9b5' },
  },
  violet: {
    name: 'Violet',
    light: { from: '#6440d8', to: '#4729ad', solid: '#6242d6', text: '#5b3dcc' },
    dark: { from: '#5a38c8', to: '#3b2290', solid: '#6242d6', text: '#a796f2' },
  },
  rose: {
    name: 'Rose',
    light: { from: '#c01f63', to: '#93184f', solid: '#c0215f', text: '#b51e5a' },
    dark: { from: '#ab1c5b', to: '#771341', solid: '#c0215f', text: '#f27ab0' },
  },
  amber: {
    name: 'Amber',
    light: { from: '#a84f07', to: '#86390b', solid: '#ad5007', text: '#a14a07' },
    dark: { from: '#984607', to: '#6c300a', solid: '#ad5007', text: '#f5b544' },
  },
  emerald: {
    name: 'Emerald',
    light: { from: '#05704e', to: '#065640', solid: '#06754f', text: '#06704c' },
    dark: { from: '#05664a', to: '#054434', solid: '#06754f', text: '#3fcf95' },
  },
  graphite: {
    name: 'Graphite',
    light: { from: '#4a5263', to: '#2a2f3a', solid: '#454c5c', text: '#454c5c' },
    dark: { from: '#3d4452', to: '#20242c', solid: '#4a5263', text: '#c3c9d4' },
  },
};
export const ACCENT_KEYS = Object.keys(ACCENTS);

// Text on the hero: white; secondary text is white at mutedAlpha; the Income / Spent tiles
// darken the gradient with black at tileShade (darker tiles only raise the contrast).
export const HERO = { text: '#ffffff', mutedAlpha: 0.88, tileShade: 0.16 };

// The eight hues of the validated categorical chart palette (dataviz skill), in palette order.
export const CATEGORY_COLORS = {
  blue: { name: 'Blue', light: '#257de0', dark: '#338ced' },
  orange: { name: 'Orange', light: '#f47230', dark: '#e76624' },
  aqua: { name: 'Aqua', light: '#00b894', dark: '#00a888' },
  yellow: { name: 'Yellow', light: '#f2a600', dark: '#d28e05' },
  magenta: { name: 'Pink', light: '#ee7fac', dark: '#e24d8b' },
  green: { name: 'Green', light: '#008a17', dark: '#0aac23' },
  violet: { name: 'Violet', light: '#6a4ce2', dark: '#9887ef' },
  red: { name: 'Red', light: '#ec4647', dark: '#eb6263' },
};
export const CATEGORY_COLOR_KEYS = Object.keys(CATEGORY_COLORS);

// Emoji offered in the category picker, in rows of eight.
export const EMOJI_SUGGESTIONS = [
  '🏠', '🛒', '⛽', '💡', '📱', '🛡️', '🩺', '💊',
  '🍔', '🍽️', '☕', '🍕', '🎬', '🎮', '🎵', '🎉',
  '🚗', '🚕', '🚌', '✈️', '🏨', '🧳', '🌍', '🎟️',
  '👕', '💇', '🐶', '👶', '🎓', '📚', '🏋️', '🎁',
  '💼', '💰', '💵', '💳', '🧾', '🏦', '🛠️', '📦',
];

// The first grapheme of what was typed ('' if nothing): one emoji, flag or ZWJ sequence.
// Without Intl.Segmenter it falls back to the first code point.
export function cleanEmoji(input, Segmenter = Intl.Segmenter) {
  const s = String(input ?? '').trim();
  if (!s) return '';
  if (Segmenter) {
    const first = new Segmenter('en', { granularity: 'grapheme' }).segment(s)[Symbol.iterator]().next();
    return first.done ? '' : first.value.segment;
  }
  return Array.from(s)[0];
}
