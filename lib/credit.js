// Credit cards and loans: an account with `credit` set tracks what is owed on it.
// account.credit = null | { openingBalance, openingDate, limit, rateBps, payment } (cents, ISO date,
// basis points a year). The balance is derived from the opening balance and the account's
// transactions; it is never stored.
import { addMonths, monthKey } from './dates.js';

export const isCredit = (acc) => Boolean(acc?.credit);

export function creditAccounts(b) {
  return b.accounts.filter(isCredit);
}

// What is owed on `today`. The opening balance is what was owed at the END of the opening date, so
// only card spending (expenses paid from the account), draws (add) and payments (subtract) dated
// after that day and up to today change it. Restored history on or before the opening date is
// never counted twice. Below zero means the card is in credit.
export function creditBalance(b, acc, today) {
  const { openingBalance, openingDate } = acc.credit;
  let balance = openingBalance;
  for (const t of b.transactions) {
    if (t.accountId !== acc.id || t.date <= openingDate || t.date > today) continue;
    if (t.type === 'expense' || t.type === 'draw') balance += t.amount;
    else if (t.type === 'pay') balance -= t.amount;
  }
  return balance;
}

// Months simulated before an estimate gives up (50 years).
export const PAYOFF_MAX_MONTHS = 600;

// Monthly interest on what is owed, at the yearly rate / 12, in whole cents.
const monthlyInterest = (owed, rateBps) => Math.round((owed * rateBps) / 120000);

// When the debt is paid off at a fixed monthly payment, month by month in whole cents. Assumes the
// first payment next month, interest monthly at rate/12 and no new spending.
//   { state: 'clear' }                      nothing owed
//   { state: 'no-payment' }                 no monthly payment set
//   { state: 'never', interest }            the payment does not cover the first month's interest
//   { state: 'too-long' }                   more than PAYOFF_MAX_MONTHS
//   { state: 'ok', months, totalInterest, payoffMonth }
export function payoffEstimate({ balance, rateBps, payment }, today) {
  if (balance <= 0) return { state: 'clear' };
  if (!(payment > 0)) return { state: 'no-payment' };
  const first = monthlyInterest(balance, rateBps);
  if (payment <= first) return { state: 'never', interest: first };
  let owed = balance;
  let totalInterest = 0;
  for (let months = 1; months <= PAYOFF_MAX_MONTHS; months++) {
    const interest = monthlyInterest(owed, rateBps);
    totalInterest += interest;
    if (owed + interest <= payment) return { state: 'ok', months, totalInterest, payoffMonth: addMonths(monthKey(today), months) };
    owed = owed + interest - payment;
  }
  return { state: 'too-long' };
}

// Everything the Home card shows for one credit account on `today`.
export function creditSummary(b, acc, today) {
  const { openingBalance, openingDate, limit, rateBps, payment } = acc.credit;
  const balance = creditBalance(b, acc, today);
  let status = 'none';
  if (limit > 0) status = balance > limit ? 'over' : balance >= limit * 0.9 ? 'near' : 'ok';
  const paidOff = openingBalance - balance;
  return {
    balance,
    limit,
    available: limit > 0 ? limit - balance : null,
    status,
    openingBalance,
    openingDate,
    paidOff,
    progress: openingBalance > 0 ? Math.min(1, Math.max(0, paidOff / openingBalance)) : null,
    rateBps,
    payment,
    estimate: payoffEstimate({ balance, rateBps, payment }, today),
  };
}

// "20.75", "20,75" or "0" (a yearly %, 0 to 100, up to 2 decimals) -> basis points; else null.
export function parseRate(input) {
  const m = String(input ?? '').trim().match(/^(\d{1,3})(?:[.,](\d{1,2}))?$/);
  if (!m) return null;
  const bps = Number(m[1]) * 100 + Number((m[2] ?? '').padEnd(2, '0'));
  return bps <= 10000 ? bps : null;
}

// Basis points -> an <input> value, e.g. 2075 -> "20.75", 2000 -> "20".
export function rateToInput(bps) {
  return String(bps / 100);
}

const rateFmt = new Intl.NumberFormat('en-ZA', { style: 'percent', maximumFractionDigits: 2 });

// Basis points -> "20,75%".
export function formatRate(bps) {
  return rateFmt.format(bps / 10000);
}
