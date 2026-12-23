// Queries and mutations on one budget. Every reference is budget-local.
import { addMonths, monthRange } from './dates.js';
import { uid } from './ids.js';
import { budgetPeriodRange } from './period.js';
import { isCredit, defaultIncomeAccountId } from './accounts.js';
import { formatMoney } from './money.js';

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

// ---------- Split expenses ----------
// A split expense keeps one total (amount), account, date and note, has categoryId null, and lists
// its categories in parts: [{ categoryId, amount }], at least two, each category once, every amount
// 1 cent or more, adding up exactly to amount (partsProblem is the rule). Income is never split.

// A split expense: its categories are in parts.
export function isSplit(t) {
  return Array.isArray(t.parts);
}

// The category parts of a transaction: a split's parts, else one part with the whole amount.
export function txParts(t) {
  return isSplit(t) ? t.parts : [{ categoryId: t.categoryId, amount: t.amount }];
}

const isPartCategory = (id) => typeof id === 'string' && id !== '';
const isPartAmount = (n) => Number.isInteger(n) && n >= 1;

// The total minus the valid part amounts (a blank or invalid amount counts as 0): what is still to
// assign, or minus what the parts come to above the total.
export function partsLeft(total, parts) {
  return total - parts.reduce((sum, p) => sum + (isPartAmount(p.amount) ? p.amount : 0), 0);
}

// Null when the parts can be saved for this total, else the first reason they cannot.
export function partsProblem(total, parts) {
  if (parts.length < 2) return 'A split needs at least two categories.';
  if (!parts.every((p) => isPartCategory(p.categoryId))) return 'Pick a category on every line.';
  if (!parts.every((p) => isPartAmount(p.amount))) return 'Enter an amount on every line, e.g. 150 or 150,50.';
  if (new Set(parts.map((p) => p.categoryId)).size !== parts.length) return 'Use each category once.';
  const left = partsLeft(total, parts);
  if (left > 0) return `Assign the rest: ${formatMoney(left)} left.`;
  if (left < 0) return `The parts come to ${formatMoney(0 - left)} more than the total.`;
  return null;
}

// Spent this period: the figure typed for a category becomes its logged transactions plus one
// adjustment expense (t.adjustment === true) for the difference. An adjustment is spending that is
// already reflected in the account balances (e.g. from before the budget was started), so it counts in
// the period's spending but never in a balance (lib/accounts.js accountBalance). It is paid from the
// category's account (else the default income account) so the income split sees it, is never split,
// and there is at most one per category per period.
export const isAdjustment = (t) => t.adjustment === true;

// Expense categories' spending in a period: Map categoryId -> { logged, adjusted, spent } (cents).
export function spentInPeriod(b, key) {
  const out = new Map(categoriesOfKind(b, 'expense').map((c) => [c.id, { logged: 0, adjusted: 0, spent: 0 }]));
  for (const t of txInPeriod(b, key)) {
    if (t.type !== 'expense') continue;
    for (const p of txParts(t)) {
      const row = out.get(p.categoryId);
      if (!row) continue;
      if (isAdjustment(t)) row.adjusted += p.amount;
      else row.logged += p.amount;
      row.spent += p.amount;
    }
  }
  return out;
}

// Sets what was spent per category in the period: rows = [{ categoryId, spent }] (cents). All or
// nothing: a figure below a category's logged transactions refuses the lot. Each changed category's
// adjustments in the period are replaced by one on `date` (none when the figure equals the logged
// total). Mutates b; returns { ok: true, changed } or { error: 'below-logged', category, logged }.
export function setSpentThisPeriod(b, key, rows, { date }) {
  const spent = spentInPeriod(b, key);
  const plan = [];
  for (const { categoryId, spent: target } of rows) {
    const cat = categoryById(b, categoryId);
    const now = spent.get(categoryId);
    if (!cat || !now || !Number.isInteger(target) || target < 0) continue;
    if (target < now.logged) return { error: 'below-logged', category: cat, logged: now.logged };
    if (target !== now.spent) plan.push({ cat, amount: target - now.logged });
  }
  const { start, end } = budgetPeriodRange(b, key);
  for (const { cat, amount } of plan) {
    b.transactions = b.transactions.filter((t) => !(isAdjustment(t) && t.categoryId === cat.id && t.date >= start && t.date <= end));
    if (amount === 0) continue;
    const accountId = accountById(b, cat.accountId) ? cat.accountId : defaultIncomeAccountId(b);
    b.transactions.push({ id: uid(), type: 'expense', amount, categoryId: cat.id, accountId, date, note: 'Adjustment', goalId: null, adjustment: true });
  }
  return { ok: true, changed: plan.length };
}

// Income, spending and per-category budgets for a period. A split expense counts each part in its
// own category (txParts); spending stays the transaction total.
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
      for (const p of txParts(t)) spentBy.set(p.categoryId, (spentBy.get(p.categoryId) || 0) + p.amount);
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
// A split's part in the category moves too (movePart).
export function deleteCategory(b, id) {
  const cat = categoryById(b, id);
  if (!cat) return { ok: false, error: 'Category not found.' };
  const siblings = categoriesOfKind(b, cat.kind).filter((c) => c.id !== id);
  if (siblings.length === 0) {
    return { ok: false, error: `You need at least one ${cat.kind} category.` };
  }
  const fallback = siblings.find((c) => /^other/i.test(c.name)) || siblings[0];
  for (const t of b.transactions) {
    if (t.categoryId === id) t.categoryId = fallback.id;
    else if (isSplit(t) && t.parts.some((p) => p.categoryId === id)) movePart(t, id, fallback.id);
  }
  for (const r of b.recurring) if (r.categoryId === id) r.categoryId = fallback.id;
  for (const w of b.wishlist || []) if (w.categoryId === id) w.categoryId = null;
  dropRingPick(b, id);
  b.categories = b.categories.filter((c) => c.id !== id);
  return { ok: true, movedTo: fallback };
}

// Moves a split's part from category fromId to toId. Parts that then share a category merge into
// one (at the position of the first). A split left with one part becomes a plain entry in that
// category, with no parts key.
function movePart(t, fromId, toId) {
  const merged = [];
  for (const p of t.parts) {
    const categoryId = p.categoryId === fromId ? toId : p.categoryId;
    const same = merged.find((m) => m.categoryId === categoryId);
    if (same) same.amount += p.amount;
    else merged.push({ categoryId, amount: p.amount });
  }
  if (merged.length > 1) {
    t.parts = merged;
    return;
  }
  t.categoryId = merged[0].categoryId;
  delete t.parts;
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
