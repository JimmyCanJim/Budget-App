// Export: JSON backup of the whole root, CSV of one budget.
import { categoryById, accountById } from './budget.js';

function csvCell(v) {
  const s = String(v ?? '');
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

// Account is the paying account for expenses and the card for card payments (pay) and draws;
// Other account is where a card payment came from or a draw went (empty when not tracked).
export function toCSV(b) {
  const rows = [['Date', 'Type', 'Category', 'Account', 'Amount', 'Note', 'Goal', 'Other account']];
  const txs = [...b.transactions].sort((a, c) => (a.date < c.date ? -1 : a.date > c.date ? 1 : 0));
  for (const t of txs) {
    const cat = categoryById(b, t.categoryId);
    const categoryName = cat ? cat.name : t.type === 'income' || t.type === 'expense' ? 'Uncategorised' : '';
    const acc = t.type === 'expense' || t.type === 'pay' || t.type === 'draw' ? accountById(b, t.accountId) : null;
    const other = t.transferAccountId ? accountById(b, t.transferAccountId) : null;
    const goal = t.goalId ? (b.goals || []).find((g) => g.id === t.goalId) : null;
    rows.push([t.date, t.type, categoryName, acc ? acc.name : '', (t.amount / 100).toFixed(2), t.note || '', goal ? goal.name : '', other ? other.name : '']);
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
