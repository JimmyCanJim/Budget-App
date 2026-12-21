// Budget templates (setup wizard), saving-rule presets, the wizard's checks and the v1 category
// look-up used by the migration. A template only seeds a new budget; it is never stored.
import { CATEGORY_COLOR_KEYS } from './palette.js';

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

const known = (kind) => (name, i) => ({ name, ...categoryLook(name, kind, i) });
const cat = (name, emoji, color, tag = null) => ({ name, emoji, color, tag });
const MAIN = [{ name: 'Main', share: 100, expense: true }];

// label/icon/blurb: the wizard card. name: the suggested budget name. split: default for the
// income split. accounts: defaults (expense: true marks the account that pays the expenses).
export const TEMPLATES = {
  household: {
    label: 'Household',
    icon: '🏠',
    blurb: 'Rent, groceries, fuel and bills, with your income split across accounts.',
    name: 'Household',
    split: true,
    accounts: [
      { name: 'Credit', share: 0 },
      { name: 'Debit', share: 0, expense: true },
      { name: 'Savings', share: 100 },
    ],
    expense: ['Rent / Bond', 'Groceries', 'Fuel', 'Electricity & Water', 'Airtime / Data', 'Insurance', 'Medical Aid', 'Eating Out', 'Entertainment', 'Other'].map(known('expense')),
    income: ['Salary', 'Other Income'].map(known('income')),
  },
  trip: {
    label: 'Trip / Event',
    icon: '✈️',
    blurb: 'Flights, places to stay, food and activities for one trip or event.',
    name: 'Trip',
    split: false,
    accounts: MAIN,
    expense: [
      cat('Flights', '✈️', 'blue', 'need'),
      cat('Accommodation', '🏨', 'violet', 'need'),
      cat('Food & drinks', '🍽️', 'orange', 'need'),
      cat('Transport', '🚕', 'yellow', 'need'),
      cat('Activities', '🎟️', 'magenta', 'want'),
      cat('Shopping', '🛍️', 'aqua', 'want'),
      cat('Other', '📦', 'green', 'want'),
    ],
    income: [cat('Trip money', '💰', 'green'), cat('Contributions', '🤝', 'aqua')],
  },
  side: {
    label: 'Side business',
    icon: '💼',
    blurb: 'Stock, fees and marketing against your sales, kept apart from home money.',
    name: 'Side business',
    split: false,
    accounts: MAIN,
    expense: [
      cat('Stock & materials', '🏷️', 'orange', 'need'),
      cat('Equipment', '🛠️', 'blue', 'need'),
      cat('Fees & subscriptions', '💳', 'violet', 'need'),
      cat('Marketing', '📣', 'magenta', 'want'),
      cat('Transport', '🚚', 'yellow', 'need'),
      cat('Tax', '🧾', 'red', 'need'),
      cat('Other', '📦', 'aqua', 'want'),
    ],
    income: [cat('Sales', '💵', 'green'), cat('Services', '🧰', 'aqua'), cat('Other Income', '💰', 'blue')],
  },
  blank: {
    label: 'Blank',
    icon: '✨',
    blurb: 'One spending and one income category. Add your own as you go.',
    name: 'My budget',
    split: false,
    accounts: MAIN,
    expense: [cat('Other', '📦', 'blue', 'want')],
    income: [cat('Income', '💰', 'green')],
  },
};
export const TEMPLATE_KEYS = Object.keys(TEMPLATES);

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

const isPercent = (n) => Number.isInteger(n) && n >= 0 && n <= 100;

// null when the rule is usable, otherwise what to fix.
export function checkRule(rule) {
  const parts = [rule?.need, rule?.want, rule?.saving];
  if (!parts.every(isPercent)) return 'Use whole numbers from 0 to 100.';
  const total = parts.reduce((s, n) => s + n, 0);
  return total === 100 ? null : `These add up to ${total}%. Make them 100%.`;
}

// null when the accounts are usable, otherwise what to fix. Every share must be a whole number
// from 0 to 100 (a saved budget with any other share does not load back); the 100% total only
// matters with the split on.
export function checkAccounts(accounts, split) {
  if (!accounts.length) return 'Add at least one account.';
  if (accounts.some((a) => !String(a.name ?? '').trim())) return 'Give every account a name.';
  if (!accounts.every((a) => isPercent(a.share))) return 'Use whole numbers from 0 to 100 for the shares.';
  if (!split) return null;
  const total = accounts.reduce((s, a) => s + a.share, 0);
  return total === 100 ? null : `Shares add up to ${total}%. Make them 100%.`;
}

// With the split turned off the share boxes are hidden, so a share the user can no longer see or
// fix becomes 0. Valid shares are kept for when the split is turned on again.
export const resetInvalidShares = (accounts) => accounts.map((a) => (isPercent(a.share) ? a : { ...a, share: 0 }));
