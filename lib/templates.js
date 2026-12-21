// Budget templates, saving-rule presets and the v1 category look-up used by the migration.
import { CATEGORY_COLOR_KEYS } from './palette.js';

// Household = the v1 defaults. Expense categories are paid from the Debit account.
export const TEMPLATES = {
  household: {
    name: 'Household',
    accounts: [
      { name: 'Credit', share: 0 },
      { name: 'Debit', share: 0 },
      { name: 'Savings', share: 100 },
    ],
    expenseAccount: 'Debit',
    expense: ['Rent / Bond', 'Groceries', 'Fuel', 'Electricity & Water', 'Airtime / Data', 'Insurance', 'Medical Aid', 'Eating Out', 'Entertainment', 'Other'],
    income: ['Salary', 'Other Income'],
  },
};

// Known category names (the v1 defaults) -> emoji, colour key and Need/Want/Saving tag.
const KNOWN_CATEGORIES = {
  'rent / bond': { emoji: '🏠', color: 'blue', tag: 'need' },
  groceries: { emoji: '🛒', color: 'green', tag: 'need' },
  fuel: { emoji: '⛽', color: 'orange', tag: 'need' },
  'electricity & water': { emoji: '💡', color: 'yellow', tag: 'need' },
  'airtime / data': { emoji: '📱', color: 'aqua', tag: 'need' },
  insurance: { emoji: '🛡️', color: 'violet', tag: 'need' },
  'medical aid': { emoji: '🩺', color: 'red', tag: 'need' },
  'eating out': { emoji: '🍔', color: 'magenta', tag: 'want' },
  entertainment: { emoji: '🎬', color: 'violet', tag: 'want' },
  other: { emoji: '📦', color: 'blue', tag: 'want' },
  salary: { emoji: '💼', color: 'green', tag: null },
  'other income': { emoji: '💰', color: 'aqua', tag: null },
};

// Default look for a category. Unknown expense names get a tag icon and the Need tag
// (Assumption A2); unknown colours cycle through the palette by position.
export function categoryLook(name, kind, index = 0) {
  const known = KNOWN_CATEGORIES[String(name ?? '').trim().toLowerCase()];
  const fallbackColor = CATEGORY_COLOR_KEYS[index % CATEGORY_COLOR_KEYS.length];
  if (kind === 'income') {
    return { emoji: known?.emoji ?? '💰', color: known?.color ?? fallbackColor, tag: null };
  }
  return { emoji: known?.emoji ?? '🏷️', color: known?.color ?? fallbackColor, tag: known?.tag ?? 'need' };
}

export const DEFAULT_RULE = { need: 50, want: 30, saving: 20, combined: false };

// 70/20/10 = 70% needs, 20% saving, 10% wants (Assumption A3). 80/20 shows needs and wants as one bucket.
export const RULE_PRESETS = [
  { name: '50/30/20', need: 50, want: 30, saving: 20, combined: false },
  { name: '70/20/10', need: 70, want: 10, saving: 20, combined: false },
  { name: '80/20', need: 80, want: 0, saving: 20, combined: true },
];

// The preset name is derived from the values, never stored.
export function ruleName(rule) {
  const preset = RULE_PRESETS.find(
    (p) => p.need === rule.need && p.want === rule.want && p.saving === rule.saving && p.combined === rule.combined,
  );
  return preset ? preset.name : 'Custom';
}
