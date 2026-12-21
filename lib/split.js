// Income split across accounts (only shown when the budget's split setting is on).
import { periodRange, chargesInPeriod } from './period.js';
import { recurringAmountOn } from './recurring.js';
import { categoriesOfKind, periodSummary, txInPeriod } from './budget.js';

// Planned expense for a category in a period: its budget, or its recurring bills
// charged in the period (at the amount due on each charge date) if higher.
export function plannedForCategory(b, cat, key) {
  const range = periodRange(key, b.settings.startDay);
  const recurringTotal = b.recurring
    .filter((r) => r.type === 'expense' && r.categoryId === cat.id)
    .reduce((s, r) => s + chargesInPeriod(r, range).reduce((t, date) => t + recurringAmountOn(b, r, date), 0), 0);
  return Math.max(cat.budget, recurringTotal);
}

// Splits the period's logged income across accounts:
//   1. each account's planned expenses (account order, until income runs out)
//   2. each account's extra fixed amount (account order)
//   3. the remainder by each account's % share (only when shares total 100%)
// Rounding cents from step 3 go to the last account with a share.
export function allocate(b, key) {
  const { income } = periodSummary(b, key);
  const expenseCats = categoriesOfKind(b, 'expense');
  const periodTx = txInPeriod(b, key).filter((t) => t.type === 'expense');

  const rows = b.accounts.map((acc) => {
    const need = expenseCats
      .filter((c) => c.accountId === acc.id)
      .reduce((s, c) => s + plannedForCategory(b, c, key), 0);
    const spent = periodTx.filter((t) => t.accountId === acc.id).reduce((s, t) => s + t.amount, 0);
    return { account: acc, need, extra: acc.extra, coveredNeed: 0, coveredExtra: 0, fromRemainder: 0, spent };
  });

  let available = income;
  for (const r of rows) {
    r.coveredNeed = Math.min(r.need, available);
    available -= r.coveredNeed;
  }
  for (const r of rows) {
    r.coveredExtra = Math.min(r.extra, available);
    available -= r.coveredExtra;
  }

  const remainder = available;
  const shareTotal = b.accounts.reduce((s, a) => s + a.share, 0);
  const sharesValid = shareTotal === 100;
  let unallocated = remainder;
  if (sharesValid && remainder > 0) {
    let given = 0;
    for (const r of rows) {
      r.fromRemainder = Math.floor((remainder * r.account.share) / 100);
      given += r.fromRemainder;
    }
    const last = [...rows].reverse().find((r) => r.account.share > 0);
    last.fromRemainder += remainder - given;
    unallocated = 0;
  }

  for (const r of rows) {
    r.allocated = r.coveredNeed + r.coveredExtra + r.fromRemainder;
    r.short = r.need - r.coveredNeed + (r.extra - r.coveredExtra);
    r.left = r.allocated - r.spent;
  }

  const accountIds = new Set(b.accounts.map((a) => a.id));
  const unassignedSpent = periodTx.filter((t) => !accountIds.has(t.accountId)).reduce((s, t) => s + t.amount, 0);

  return {
    income,
    rows,
    remainder,
    shareTotal,
    sharesValid,
    unallocated,
    shortfall: rows.reduce((s, r) => s + r.short, 0),
    unassignedSpent,
  };
}
