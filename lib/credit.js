// Credit cards and loans: an account with `credit` set (lib/accounts.js isCredit).
// account.credit = null | { limit, rateBps, payment } (cents, basis points a year). What is owed is
// minus the account's balance (lib/accounts.js accountBalance): derived, never stored.
import { addMonths, monthKey } from './dates.js';
import { accountBalance } from './accounts.js';

// 0 - n, so that nothing owed is 0 and never -0.
const negate = (n) => 0 - n;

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

// Everything the Home card shows for one credit account on `today`, or null when its balance is not
// set. balance = what is owed today (below zero = in credit); openingOwed = what was owed at the end
// of openingDate, from which "paid off" counts.
export function creditSummary(b, acc, today) {
  if (!acc.opening) return null;
  const { limit, rateBps, payment } = acc.credit;
  const balance = negate(accountBalance(b, acc, today));
  const openingOwed = negate(acc.opening.balance);
  const openingDate = acc.opening.date;
  let status = 'none';
  if (limit > 0) status = balance > limit ? 'over' : balance >= limit * 0.9 ? 'near' : 'ok';
  const paidOff = openingOwed - balance;
  return {
    balance,
    limit,
    available: limit > 0 ? limit - balance : null,
    status,
    openingOwed,
    openingDate,
    paidOff,
    progress: openingOwed > 0 ? Math.min(1, Math.max(0, paidOff / openingOwed)) : null,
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
