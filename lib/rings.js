// "Left to spend" rings on Home: which expense categories to show, and their numbers.
// budget.settings.rings = null (never customised: the default rule) | [{ kind: 'category', id }].
// The numbers come only from periodSummary, so a ring always agrees with Category limits.
// Accounts have no rings: their real balances are on the Accounts card (lib/accounts.js).
import { categoriesOfKind, categoryById, periodSummary, budgetStatus } from './budget.js';

const DEFAULT_CATEGORIES = 4;
const NO_LIMIT = 'Set a limit to track this';

// Only categories with a limit can be tracked.
const eligibleCategories = (b) => categoriesOfKind(b, 'expense').filter((c) => c.budget > 0);

// Before anything is picked: the top 4 categories by limit (stable: ties keep category order).
export function defaultRingPicks(b) {
  return [...eligibleCategories(b)]
    .sort((x, y) => y.budget - x.budget)
    .slice(0, DEFAULT_CATEGORIES)
    .map((c) => ({ kind: 'category', id: c.id }));
}

// What Home shows: the saved picks (or the default), without anything that can no longer be tracked.
// Anything but a category pick is ignored (normaliseRings already drops account picks from v2 data).
export function ringPicks(b) {
  const eligible = new Set(eligibleCategories(b).map((c) => c.id));
  return (b.settings.rings ?? defaultRingPicks(b)).filter((p) => p.kind === 'category' && eligible.has(p.id)).map((p) => ({ kind: 'category', id: p.id }));
}

// One ring per pick: { kind, id, name, emoji, color, limit, spent, left, pct, status }.
// Status as elsewhere: 'near' at 90 % of the limit, 'over' past it.
export function ringItems(b, key) {
  const list = ringPicks(b);
  if (!list.length) return [];
  const sum = periodSummary(b, key);
  return list.map((p) => {
    const row = sum.byCategory.find((r) => r.category.id === p.id);
    const c = row.category;
    return {
      kind: 'category',
      id: p.id,
      name: c.name,
      emoji: c.emoji,
      color: c.color,
      limit: row.budget,
      spent: row.spent,
      left: row.budget - row.spent,
      pct: Math.min(1, row.spent / row.budget),
      status: budgetStatus(row),
    };
  });
}

// The Customise list: the current picks first (in order), then the other categories with a limit,
// and last the categories without a limit (disabled, with the reason).
// Each: { kind: 'category', id, name, emoji, color, limit, picked, disabled, reason }.
export function ringChoices(b) {
  const current = ringPicks(b);
  const picked = new Set(current.map((p) => p.id));
  const choice = (c, isPicked, reason = null) => ({
    kind: 'category',
    id: c.id,
    name: c.name,
    emoji: c.emoji,
    color: c.color,
    limit: c.budget,
    picked: isPicked,
    disabled: reason !== null,
    reason,
  });
  return [
    ...current.map((p) => choice(categoryById(b, p.id), true)),
    ...eligibleCategories(b)
      .filter((c) => !picked.has(c.id))
      .map((c) => choice(c, false)),
    ...categoriesOfKind(b, 'expense')
      .filter((c) => !(c.budget > 0))
      .map((c) => choice(c, false, NO_LIMIT)),
  ];
}
