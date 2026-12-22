// "Left to spend" rings on Home: which expense categories and accounts to show, and their numbers.
// budget.settings.rings = null (never customised: the default rule) | [{ kind: 'category'|'account', id }].
// The numbers come only from periodSummary (categories) and allocate (accounts), so a ring always
// agrees with Category limits and the Income split card.
import { categoriesOfKind, periodSummary, budgetStatus } from './budget.js';
import { allocate } from './split.js';
import { isCredit } from './credit.js';

const DEFAULT_CATEGORIES = 4;
const NO_LIMIT = 'Set a limit to track this';

// Categories with a limit. Accounts only with the income split on, and never credit accounts
// (they show under What you owe, where their debt is the number that matters).
const eligibleCategories = (b) => categoriesOfKind(b, 'expense').filter((c) => c.budget > 0);
const eligibleAccounts = (b) => (b.settings.split ? b.accounts.filter((a) => !isCredit(a)) : []);

const pickOf = (kind) => (x) => ({ kind, id: x.id });
const sameAs = (p) => (q) => q.kind === p.kind && q.id === p.id;

function isEligible(b, p) {
  const list = p.kind === 'category' ? eligibleCategories(b) : eligibleAccounts(b);
  return list.some((x) => x.id === p.id);
}

function defaultPicks(b, alloc) {
  const top = [...eligibleCategories(b)].sort((x, y) => y.budget - x.budget).slice(0, DEFAULT_CATEGORIES); // stable: ties keep category order
  const withIncome = alloc ? eligibleAccounts(b).filter((a) => alloc.rows.find((r) => r.account.id === a.id)?.allocated > 0) : [];
  return [...top.map(pickOf('category')), ...withIncome.map(pickOf('account'))];
}

function picks(b, alloc) {
  const list = b.settings.rings ?? defaultPicks(b, alloc);
  return list.filter((p) => isEligible(b, p)).map((p) => ({ kind: p.kind, id: p.id }));
}

const splitFor = (b, key) => (b.settings.split ? allocate(b, key) : null);

// Before anything is picked: the top 4 categories by limit, then the accounts that have income
// assigned in the period.
export function defaultRingPicks(b, key) {
  return defaultPicks(b, splitFor(b, key));
}

// What Home shows: the saved picks (or the default), without anything that can no longer be tracked.
export function ringPicks(b, key) {
  return picks(b, splitFor(b, key));
}

// One ring per pick: { kind, id, name, emoji, color, limit, spent, left, pct, status }.
// Status as elsewhere: 'near' at 90 % of the limit, 'over' past it; an account with nothing
// assigned is 'over' once money is spent from it, else 'none'.
export function ringItems(b, key) {
  const alloc = splitFor(b, key);
  const list = picks(b, alloc);
  if (!list.length) return [];
  const sum = periodSummary(b, key);
  const categoryRing = (id) => {
    const row = sum.byCategory.find((r) => r.category.id === id);
    const c = row.category;
    return { name: c.name, emoji: c.emoji, color: c.color, limit: row.budget, spent: row.spent, status: budgetStatus(row) };
  };
  const accountRing = (id) => {
    const { account, allocated: limit, spent } = alloc.rows.find((r) => r.account.id === id);
    const status = limit === 0 ? (spent > 0 ? 'over' : 'none') : budgetStatus({ budget: limit, spent });
    return { name: account.name, emoji: null, color: null, limit, spent, status };
  };
  return list.map((p) => {
    const ring = p.kind === 'category' ? categoryRing(p.id) : accountRing(p.id);
    const pct = ring.limit > 0 ? Math.min(1, ring.spent / ring.limit) : ring.spent > 0 ? 1 : 0;
    return { kind: p.kind, id: p.id, ...ring, left: ring.limit - ring.spent, pct };
  });
}

// The Customise list: the current picks first (in order), then the other categories with a limit,
// the other accounts, and last the categories without a limit (disabled, with the reason).
// Each: { kind, id, name, emoji, color, limit (category limit, null for accounts), picked, disabled, reason }.
export function ringChoices(b, key) {
  const current = ringPicks(b, key);
  const choice = (kind, x, picked, reason = null) => ({
    kind,
    id: x.id,
    name: x.name,
    emoji: kind === 'category' ? x.emoji : null,
    color: kind === 'category' ? x.color : null,
    limit: kind === 'category' ? x.budget : null,
    picked,
    disabled: reason !== null,
    reason,
  });
  const byPick = (p) => (p.kind === 'category' ? b.categories : b.accounts).find((x) => x.id === p.id);
  const notPicked = (kind) => (x) => !current.some(sameAs({ kind, id: x.id }));
  return [
    ...current.map((p) => choice(p.kind, byPick(p), true)),
    ...eligibleCategories(b).filter(notPicked('category')).map((c) => choice('category', c, false)),
    ...eligibleAccounts(b).filter(notPicked('account')).map((a) => choice('account', a, false)),
    ...categoriesOfKind(b, 'expense')
      .filter((c) => !(c.budget > 0))
      .map((c) => choice('category', c, false, NO_LIMIT)),
  ];
}
