import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as L from '../logic.js';

const TODAY = '2026-12-22';

// A Household budget whose "Credit" account tracks a debt from 1 Dec (R10 000 owed at the end of that day).
function cardBudget(credit = {}) {
  const b = L.createBudget({ name: 'Test', today: '2026-12-01' });
  const acc = (name) => b.accounts.find((a) => a.name === name);
  const cat = (name) => b.categories.find((c) => c.name === name);
  const card = acc('Credit');
  card.credit = { openingBalance: 1000000, openingDate: '2026-12-01', limit: 2000000, rateBps: 2075, payment: 150000, ...credit };
  let n = 0;
  const tx = (date, type, amount, extra = {}) =>
    b.transactions.push({ id: `t${++n}`, date, type, amount, categoryId: null, accountId: card.id, goalId: null, note: '', ...extra });
  return { b, card, acc, cat, tx };
}

test('isCredit and creditAccounts follow account.credit', () => {
  const { b, card, acc } = cardBudget();
  assert.equal(L.isCredit(card), true);
  assert.equal(L.isCredit(acc('Debit')), false);
  assert.equal(L.isCredit(null), false);
  assert.deepEqual(L.creditAccounts(b).map((a) => a.name), ['Credit']);
});

test('creditBalance adds card spending and draws, subtracts payments, ignores other types and accounts', () => {
  const { b, card, acc, cat, tx } = cardBudget();
  tx('2026-12-05', 'expense', 20000, { categoryId: cat('Groceries').id });
  tx('2026-12-06', 'draw', 50000, { transferAccountId: acc('Debit').id });
  tx('2026-12-07', 'pay', 150000, { transferAccountId: acc('Debit').id });
  tx('2026-12-08', 'income', 99999, { categoryId: cat('Salary').id });
  tx('2026-12-09', 'save', 7777, { goalId: 'g' });
  tx('2026-12-09', 'withdraw', 3333, { goalId: 'g' });
  tx('2026-12-10', 'expense', 55555, { categoryId: cat('Fuel').id, accountId: acc('Debit').id });
  assert.equal(L.creditBalance(b, card, TODAY), 1000000 + 20000 + 50000 - 150000);
});

test('creditBalance ignores entries dated on or before the opening date (restored history) and after today', () => {
  const { b, card, tx } = cardBudget();
  tx('2026-11-30', 'expense', 11111);
  tx('2026-12-01', 'expense', 22222);
  tx('2026-12-01', 'pay', 33333);
  tx('2026-12-23', 'expense', 44444);
  assert.equal(L.creditBalance(b, card, TODAY), 1000000, 'only the opening balance counts');
  assert.equal(L.creditBalance(b, card, '2026-12-23'), 1000000 + 44444, 'a future entry counts from its date');
});

test('creditBalance can go below zero (overpaid)', () => {
  const { b, card, tx } = cardBudget({ openingBalance: 10000 });
  tx('2026-12-02', 'pay', 25000);
  assert.equal(L.creditBalance(b, card, TODAY), -15000);
});

test('creditSummary: available credit and the 90 % / over status against the limit', () => {
  const at = (openingBalance) => {
    const { b, card } = cardBudget({ openingBalance, limit: 100000 });
    return L.creditSummary(b, card, TODAY);
  };
  assert.deepEqual([at(89000).available, at(89000).status], [11000, 'ok']);
  assert.deepEqual([at(90000).available, at(90000).status], [10000, 'near']);
  assert.deepEqual([at(100000).available, at(100000).status], [0, 'near']);
  assert.deepEqual([at(100001).available, at(100001).status], [-1, 'over']);
  const { b, card } = cardBudget({ limit: 0 });
  const s = L.creditSummary(b, card, TODAY);
  assert.deepEqual([s.available, s.status], [null, 'none'], 'no limit: no available credit');
});

test('creditSummary: paid off since tracking started, clamped progress', () => {
  const { b, card, tx } = cardBudget({ openingBalance: 100000 });
  tx('2026-12-02', 'pay', 25000);
  let s = L.creditSummary(b, card, TODAY);
  assert.deepEqual([s.balance, s.paidOff, s.progress], [75000, 25000, 0.25]);
  tx('2026-12-03', 'pay', 100000);
  s = L.creditSummary(b, card, TODAY);
  assert.deepEqual([s.balance, s.paidOff, s.progress], [-25000, 125000, 1], 'overpaid: progress stops at 100 %');
  tx('2026-12-04', 'expense', 200000);
  s = L.creditSummary(b, card, TODAY);
  assert.deepEqual([s.balance, s.paidOff, s.progress], [175000, -75000, 0], 'more owed than at the start');
  const zero = cardBudget({ openingBalance: 0 });
  zero.tx('2026-12-02', 'expense', 5000);
  s = L.creditSummary(zero.b, zero.card, TODAY);
  assert.deepEqual([s.balance, s.paidOff, s.progress], [5000, -5000, null], 'nothing owed at the start: no progress');
});

test('creditSummary carries the payoff estimate for today\'s balance', () => {
  const { b, card } = cardBudget({ openingBalance: 100000, rateBps: 1200, payment: 50000 });
  const s = L.creditSummary(b, card, TODAY);
  assert.deepEqual(s.estimate, { state: 'ok', months: 3, totalInterest: 1525, payoffMonth: '2027-03' });
});

test('payoffEstimate: the hand-checked case (R1 000 at 12 %, R500 a month)', () => {
  // Interest 1000, 510 and 15 cents; paid off in the third month.
  assert.deepEqual(L.payoffEstimate({ balance: 100000, rateBps: 1200, payment: 50000 }, TODAY), { state: 'ok', months: 3, totalInterest: 1525, payoffMonth: '2027-03' });
});

test('payoffEstimate: no interest takes balance / payment months, rounded up', () => {
  assert.deepEqual(L.payoffEstimate({ balance: 100001, rateBps: 0, payment: 25000 }, TODAY), { state: 'ok', months: 5, totalInterest: 0, payoffMonth: '2027-05' });
  assert.deepEqual(L.payoffEstimate({ balance: 100000, rateBps: 0, payment: 25000 }, TODAY).months, 4);
});

test('payoffEstimate: clear, no payment, never and too long', () => {
  assert.deepEqual(L.payoffEstimate({ balance: 0, rateBps: 2075, payment: 0 }, TODAY), { state: 'clear' });
  assert.deepEqual(L.payoffEstimate({ balance: -500, rateBps: 2075, payment: 1000 }, TODAY), { state: 'clear' });
  assert.deepEqual(L.payoffEstimate({ balance: 100000, rateBps: 2075, payment: 0 }, TODAY), { state: 'no-payment' });
  // R100 000 at 24 %: R2 000 interest in the first month.
  assert.deepEqual(L.payoffEstimate({ balance: 10000000, rateBps: 2400, payment: 200000 }, TODAY), { state: 'never', interest: 200000 });
  assert.deepEqual(L.payoffEstimate({ balance: 10000000, rateBps: 2400, payment: 150000 }, TODAY), { state: 'never', interest: 200000 });
  assert.deepEqual(L.payoffEstimate({ balance: 10000000, rateBps: 1200, payment: 100001 }, TODAY), { state: 'too-long' }, 'more than 600 months');
});

test('parseRate reads a yearly % with up to 2 decimals into basis points', () => {
  assert.equal(L.parseRate('20.75'), 2075);
  assert.equal(L.parseRate('20,75'), 2075);
  assert.equal(L.parseRate('7.5'), 750);
  assert.equal(L.parseRate('0'), 0);
  assert.equal(L.parseRate('100'), 10000);
  assert.equal(L.parseRate(' 11 '), 1100);
  for (const bad of ['101', '-1', 'abc', '1.234', '', null, '100.01']) assert.equal(L.parseRate(bad), null, `expected null for ${bad}`);
});

test('rateToInput and formatRate show basis points as a %', () => {
  assert.deepEqual([2075, 750, 2000, 0, 7].map(L.rateToInput), ['20.75', '7.5', '20', '0', '0.07']);
  assert.deepEqual([2075, 2000, 0].map(L.formatRate), ['20,75%', '20%', '0%']);
});
