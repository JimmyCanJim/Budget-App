// Account balances (plan D2). account.opening = null | { balance, date }: the money in the account
// at the END of that date, in signed cents (below zero = owed, e.g. on a credit card). The balance on
// a later day is derived from it and the transactions dated after it; it is never stored.
// account.credit = null | { limit, rateBps, payment } marks a credit card or loan (lib/credit.js).

export const isCredit = (acc) => Boolean(acc?.credit);

export function creditAccounts(b) {
  return b.accounts.filter(isCredit);
}

// The balance on `today`, or null when the account has no balance set (not tracked). Income paid
// into the account adds, expenses paid from it subtract, and moves add on the "to" side and subtract
// on the "from" side; only entries dated after the opening date and up to today count, so history
// on or before that day is never counted twice. Goal money (save/withdraw) and spending adjustments
// do not move balances.
export function accountBalance(b, acc, today) {
  if (!acc.opening) return null;
  const { balance: opening, date: from } = acc.opening;
  let balance = opening;
  for (const t of b.transactions) {
    // An adjustment (lib/budget.js setSpentThisPeriod) is spending already in the balance.
    if (t.date <= from || t.date > today || t.adjustment === true) continue;
    if (t.type === 'income' && t.accountId === acc.id) balance += t.amount;
    else if (t.type === 'expense' && t.accountId === acc.id) balance -= t.amount;
    else if (t.type === 'move') {
      if (t.toAccountId === acc.id) balance += t.amount;
      if (t.fromAccountId === acc.id) balance -= t.amount;
    }
  }
  return balance;
}

// Every account's balance today, in account order, and the totals the Home card shows:
//   available  money in the accounts that are not credit accounts (only those with a balance)
//   owed       what is owed on credit accounts with a balance (below zero = in credit)
//   net        available - owed
//   unset      how many accounts have no balance (they count in no total)
//   anyNonCreditSet  an account that is not a credit account has a balance, so `available` means
//                    something (with only cards set, nothing is known to be available)
export function accountsOverview(b, today) {
  const rows = b.accounts.map((account) => ({ account, balance: accountBalance(b, account, today), isCredit: isCredit(account) }));
  const set = rows.filter((r) => r.balance !== null);
  const available = set.filter((r) => !r.isCredit).reduce((s, r) => s + r.balance, 0);
  const owed = set.filter((r) => r.isCredit).reduce((s, r) => s - r.balance, 0);
  return {
    rows,
    available,
    owed,
    net: available - owed,
    unset: rows.length - set.length,
    anyNonCreditSet: set.some((r) => !r.isCredit),
    anyCreditSet: set.some((r) => r.isCredit),
  };
}

// The account income is paid into unless a category or entry says otherwise: the account that is
// not a credit account and pays the most expense categories (ties: account order), else the first
// account that is not a credit account, else the first account. Null only without accounts.
export function defaultIncomeAccountId(b) {
  const plain = b.accounts.filter((a) => !isCredit(a));
  const counts = new Map(plain.map((a) => [a.id, 0]));
  for (const c of b.categories) if (c.kind === 'expense' && counts.has(c.accountId)) counts.set(c.accountId, counts.get(c.accountId) + 1);
  let best = null;
  for (const a of plain) if (counts.get(a.id) > (best ? counts.get(best.id) : 0)) best = a;
  return (best ?? plain[0] ?? b.accounts[0])?.id ?? null;
}
