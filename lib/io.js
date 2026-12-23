// Export: JSON backup of the whole root, CSV of one budget.
import { categoryById, accountById, txParts } from './budget.js';

function csvCell(v) {
  const s = String(v ?? '');
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

// Account is where an expense was paid from, where income was paid into, and where a move came
// from; To account is where a move went. Not tracked (or no account) is empty.
// A split expense gives one row per part (lib/budget.js txParts): the part's category and amount,
// and the transaction's date, account and note.
export function toCSV(b) {
  const rows = [['Date', 'Type', 'Category', 'Account', 'Amount', 'Note', 'Goal', 'To account']];
  const txs = [...b.transactions].sort((a, c) => (a.date < c.date ? -1 : a.date > c.date ? 1 : 0));
  const nameOf = (id) => (id ? accountById(b, id)?.name ?? '' : '');
  for (const t of txs) {
    const account = t.type === 'move' ? nameOf(t.fromAccountId) : t.type === 'income' || t.type === 'expense' ? nameOf(t.accountId) : '';
    const to = t.type === 'move' ? nameOf(t.toAccountId) : '';
    const goal = t.goalId ? (b.goals || []).find((g) => g.id === t.goalId) : null;
    for (const p of txParts(t)) {
      const cat = categoryById(b, p.categoryId);
      const categoryName = cat ? cat.name : t.type === 'income' || t.type === 'expense' ? 'Uncategorised' : '';
      rows.push([t.date, t.type, categoryName, account, (p.amount / 100).toFixed(2), t.note || '', goal ? goal.name : '', to]);
    }
  }
  return rows.map((r) => r.map(csvCell).join(',')).join('\r\n') + '\r\n';
}

export function exportRoot(root) {
  return JSON.stringify(root, null, 2);
}

// File-name part from a budget name, e.g. "Household (restored)" -> "household-restored".
export function budgetSlug(name) {
  const slug = String(name ?? '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return slug || 'budget';
}
