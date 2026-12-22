// Queries and mutations on one budget. Every reference is budget-local.
import { addMonths, monthRange } from './dates.js';
import { budgetPeriodRange } from './period.js';
import { isCredit } from './accounts.js';

export function categoryById(b, id) {
  return b.categories.find((c) => c.id === id) || null;
}

export function accountById(b, id) {
  return b.accounts.find((a) => a.id === id) || null;
}

export function categoriesOfKind(b, kind) {
  return b.categories.filter((c) => c.kind === kind);
}

// Transactions dated inside the period (with its one-off start, if any), newest first.
export function txInPeriod(b, key) {
  const { start, end } = budgetPeriodRange(b, key);
  return b.transactions
    .filter((t) => t.date >= start && t.date <= end)
    .sort((a, c) => (a.date < c.date ? 1 : a.date > c.date ? -1 : 0));
}

// Income, spending and per-category budgets for a period.
// Types are handled explicitly: save/withdraw move money to and from goals, and move shifts money
// between accounts (lib/accounts.js); none of them is income or category spending.
export function periodSummary(b, key) {
  let income = 0;
  let expense = 0;
  const spentBy = new Map();
  for (const t of txInPeriod(b, key)) {
    if (t.type === 'income') income += t.amount;
    else if (t.type === 'expense') {
      expense += t.amount;
      spentBy.set(t.categoryId, (spentBy.get(t.categoryId) || 0) + t.amount);
    }
  }
  const byCategory = categoriesOfKind(b, 'expense').map((c) => {
    const spent = spentBy.get(c.id) || 0;
    return {
      category: c,
      spent,
      budget: c.budget,
      remaining: c.budget - spent,
      pct: c.budget > 0 ? spent / c.budget : null,
    };
  });
  const totalBudget = byCategory.reduce((s, r) => s + r.budget, 0);
  return { income, expense, balance: income - expense, byCategory, totalBudget };
}

// Income and spending for n periods ending at endKey.
export function history(b, endKey, periods) {
  return monthRange(addMonths(endKey, -(periods - 1)), endKey).map((key) => {
    const s = periodSummary(b, key);
    return { key, income: s.income, expense: s.expense };
  });
}

// Budget status for a category row: 'none' | 'ok' | 'near' | 'over'
export function budgetStatus(row) {
  if (!row.budget) return 'none';
  if (row.spent > row.budget) return 'over';
  if (row.spent >= row.budget * 0.9) return 'near';
  return 'ok';
}

// Deletes a category, moving its transactions and recurring items to another
// category of the same kind (preferring one named "Other..."). Refuses if it is
// the last category of its kind. Wishlist items linked to it lose the link.
export function deleteCategory(b, id) {
  const cat = categoryById(b, id);
  if (!cat) return { ok: false, error: 'Category not found.' };
  const siblings = categoriesOfKind(b, cat.kind).filter((c) => c.id !== id);
  if (siblings.length === 0) {
    return { ok: false, error: `You need at least one ${cat.kind} category.` };
  }
  const fallback = siblings.find((c) => /^other/i.test(c.name)) || siblings[0];
  for (const t of b.transactions) if (t.categoryId === id) t.categoryId = fallback.id;
  for (const r of b.recurring) if (r.categoryId === id) r.categoryId = fallback.id;
  for (const w of b.wishlist || []) if (w.categoryId === id) w.categoryId = null;
  dropRingPick(b, id);
  b.categories = b.categories.filter((c) => c.id !== id);
  return { ok: true, movedTo: fallback };
}

// Removes a deleted category's Left to spend pick (null = never customised stays null).
function dropRingPick(b, categoryId) {
  if (Array.isArray(b.settings?.rings)) b.settings.rings = b.settings.rings.filter((p) => p.id !== categoryId);
}

// Where a deleted account's records go: the first remaining account that is not a credit account
// (so expenses are never moved onto a card and counted as debt), else the first remaining one.
export function accountFallback(b, id) {
  const remaining = b.accounts.filter((a) => a.id !== id);
  return remaining.find((a) => !isCredit(a)) || remaining[0] || null;
}

// Deletes an account. Moves first: its side of a move becomes "not tracked" (nulledMoves), and a
// move with no account left on either side is removed (removedMoves), so the other account of a move
// keeps its balance. Then categories, income and expenses, recurring items and goals move to
// accountFallback (moves have no accountId, so they never take it). Its % share is dropped (the UI
// flags shares != 100%).
export function deleteAccount(b, id) {
  if (!accountById(b, id)) return { ok: false, error: 'Account not found.' };
  const remaining = b.accounts.filter((a) => a.id !== id);
  if (remaining.length === 0) return { ok: false, error: 'You need at least one account.' };
  const fallback = accountFallback(b, id);
  let touched = 0;
  for (const t of b.transactions) {
    if (t.type !== 'move' || (t.fromAccountId !== id && t.toAccountId !== id)) continue;
    if (t.fromAccountId === id) t.fromAccountId = null;
    if (t.toAccountId === id) t.toAccountId = null;
    touched++;
  }
  const before = b.transactions.length;
  b.transactions = b.transactions.filter((t) => !(t.type === 'move' && t.fromAccountId === null && t.toAccountId === null));
  const removedMoves = before - b.transactions.length;
  for (const c of b.categories) if (c.accountId === id) c.accountId = fallback.id;
  for (const t of b.transactions) if (t.accountId === id) t.accountId = fallback.id;
  for (const r of b.recurring) if (r.accountId === id) r.accountId = fallback.id;
  for (const g of b.goals || []) if (g.accountId === id) g.accountId = fallback.id;
  b.accounts = remaining;
  return { ok: true, movedTo: fallback, removedMoves, nulledMoves: touched - removedMoves };
}

export function moveAccount(b, id, delta) {
  const i = b.accounts.findIndex((a) => a.id === id);
  const j = i + delta;
  if (i < 0 || j < 0 || j >= b.accounts.length) return;
  [b.accounts[i], b.accounts[j]] = [b.accounts[j], b.accounts[i]];
}
