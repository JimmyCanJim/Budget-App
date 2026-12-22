import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as L from '../logic.js';

const TODAY = '2026-12-22';

// A Household budget (Credit, Debit, Savings) whose Debit account has R1 000 at the end of 1 Dec.
function balanceBudget() {
  const b = L.createBudget({ name: 'Test', today: '2026-12-01' });
  const acc = (name) => b.accounts.find((a) => a.name === name);
  const cat = (name) => b.categories.find((c) => c.name === name);
  acc('Debit').opening = { balance: 100000, date: '2026-12-01' };
  let n = 0;
  const tx = (date, type, amount, extra = {}) =>
    b.transactions.push({ id: `t${++n}`, date, type, amount, categoryId: null, accountId: null, goalId: null, note: '', ...extra });
  const move = (date, amount, from, to) => tx(date, 'move', amount, { fromAccountId: from, toAccountId: to });
  return { b, acc, cat, tx, move };
}

test('isCredit and creditAccounts follow account.credit', () => {
  const { b, acc } = balanceBudget();
  acc('Credit').credit = { limit: 0, rateBps: 0, payment: 0 };
  assert.equal(L.isCredit(acc('Credit')), true);
  assert.equal(L.isCredit(acc('Debit')), false);
  assert.equal(L.isCredit(null), false);
  assert.deepEqual(L.creditAccounts(b).map((a) => a.name), ['Credit']);
});

test('accountBalance: income adds, spending subtracts, moves shift money, other types and accounts are ignored', () => {
  const { b, acc, cat, tx, move } = balanceBudget();
  const debit = acc('Debit').id;
  const savings = acc('Savings').id;
  tx('2026-12-02', 'income', 500000, { categoryId: cat('Salary').id, accountId: debit });
  tx('2026-12-03', 'expense', 20000, { categoryId: cat('Groceries').id, accountId: debit });
  move('2026-12-04', 30000, debit, savings);
  move('2026-12-05', 7000, savings, debit);
  move('2026-12-06', 1000, null, debit);
  move('2026-12-07', 2000, debit, null);
  tx('2026-12-08', 'save', 7777, { goalId: 'g' });
  tx('2026-12-08', 'withdraw', 3333, { goalId: 'g' });
  tx('2026-12-09', 'expense', 55555, { categoryId: cat('Fuel').id, accountId: savings });
  tx('2026-12-09', 'income', 44444, { categoryId: cat('Salary').id, accountId: savings });
  assert.equal(L.accountBalance(b, acc('Debit'), TODAY), 100000 + 500000 - 20000 - 30000 + 7000 + 1000 - 2000);
});

test('accountBalance ignores entries dated on or before the opening date and after today', () => {
  const { b, acc, cat, tx } = balanceBudget();
  const debit = acc('Debit').id;
  tx('2026-11-30', 'expense', 11111, { categoryId: cat('Fuel').id, accountId: debit });
  tx('2026-12-01', 'income', 22222, { categoryId: cat('Salary').id, accountId: debit });
  tx('2026-12-23', 'expense', 44444, { categoryId: cat('Fuel').id, accountId: debit });
  assert.equal(L.accountBalance(b, acc('Debit'), TODAY), 100000, 'only the opening balance counts');
  assert.equal(L.accountBalance(b, acc('Debit'), '2026-12-23'), 100000 - 44444, 'a future entry counts from its date');
});

test('accountBalance is null without a balance, and can start or go below zero', () => {
  const { b, acc, move } = balanceBudget();
  assert.equal(L.accountBalance(b, acc('Savings'), TODAY), null);
  acc('Credit').opening = { balance: -260500, date: '2026-12-01' };
  move('2026-12-02', 100000, acc('Debit').id, acc('Credit').id);
  assert.equal(L.accountBalance(b, acc('Credit'), TODAY), -160500);
  assert.equal(L.accountBalance(b, acc('Debit'), TODAY), 0);
  move('2026-12-03', 50000, acc('Debit').id, null);
  assert.equal(L.accountBalance(b, acc('Debit'), TODAY), -50000);
});

test('accountsOverview: available counts accounts with a balance, cards are owed, unset accounts count in no total', () => {
  const { b, acc } = balanceBudget();
  acc('Credit').credit = { limit: 0, rateBps: 0, payment: 0 };
  acc('Credit').opening = { balance: -260500, date: '2026-12-01' };
  const o = L.accountsOverview(b, TODAY);
  assert.deepEqual(
    o.rows.map((r) => [r.account.name, r.balance, r.isCredit]),
    [
      ['Credit', -260500, true],
      ['Debit', 100000, false],
      ['Savings', null, false],
    ],
  );
  assert.deepEqual([o.available, o.owed, o.net, o.unset, o.anyNonCreditSet, o.anyCreditSet], [100000, 260500, -160500, 1, true, true]);
});

test('accountsOverview with nothing set, and with a card that is not set', () => {
  const b = L.createBudget({ name: 'Test', today: '2026-12-01' });
  b.accounts[0].credit = { limit: 0, rateBps: 0, payment: 0 };
  const o = L.accountsOverview(b, TODAY);
  assert.deepEqual([o.available, o.owed, o.net, o.unset, o.anyNonCreditSet, o.anyCreditSet], [0, 0, 0, 3, false, false]);
});

test('accountsOverview with only a card set: nothing is known to be available', () => {
  const { b, acc } = balanceBudget();
  acc('Debit').opening = null;
  acc('Credit').credit = { limit: 0, rateBps: 0, payment: 0 };
  acc('Credit').opening = { balance: -260500, date: '2026-12-01' };
  const o = L.accountsOverview(b, TODAY);
  assert.deepEqual([o.available, o.owed, o.unset, o.anyNonCreditSet, o.anyCreditSet], [0, 260500, 2, false, true]);
});

test('defaultIncomeAccountId: the non-credit account that pays the most expense categories', () => {
  const { b, acc, cat } = balanceBudget();
  assert.equal(L.defaultIncomeAccountId(b), acc('Debit').id, 'every expense category is paid from Debit');
  for (const name of ['Groceries', 'Fuel', 'Insurance', 'Rent / Bond', 'Medical Aid', 'Eating Out', 'Entertainment', 'Other']) cat(name).accountId = acc('Savings').id;
  assert.equal(L.defaultIncomeAccountId(b), acc('Savings').id);
});

test('defaultIncomeAccountId: ties go to account order, credit accounts never count', () => {
  const { b, acc } = balanceBudget();
  const expense = L.categoriesOfKind(b, 'expense');
  assert.equal(expense.length, 10);
  const payFrom = (first, rest, split = 5) => expense.forEach((c, i) => (c.accountId = acc(i < split ? first : rest).id));
  payFrom('Savings', 'Debit');
  assert.equal(L.defaultIncomeAccountId(b), acc('Debit').id, '5 and 5: the earlier account (Debit before Savings)');
  payFrom('Savings', 'Credit');
  assert.equal(L.defaultIncomeAccountId(b), acc('Credit').id, '5 and 5: Credit comes first');
  payFrom('Credit', 'Savings', 6);
  acc('Credit').credit = { limit: 0, rateBps: 0, payment: 0 };
  assert.equal(L.defaultIncomeAccountId(b), acc('Savings').id, 'a credit account never counts, even with the most categories');
});

test('defaultIncomeAccountId: no expense category on a non-credit account -> the first non-credit account, else the first account', () => {
  const { b, acc } = balanceBudget();
  acc('Credit').credit = { limit: 0, rateBps: 0, payment: 0 };
  for (const c of L.categoriesOfKind(b, 'expense')) c.accountId = acc('Credit').id;
  assert.equal(L.defaultIncomeAccountId(b), acc('Debit').id);
  for (const c of L.categoriesOfKind(b, 'expense')) c.accountId = 'gone';
  assert.equal(L.defaultIncomeAccountId(b), acc('Debit').id, 'dangling ids do not count');
  for (const a of b.accounts) a.credit = { limit: 0, rateBps: 0, payment: 0 };
  assert.equal(L.defaultIncomeAccountId(b), acc('Credit').id, 'only credit accounts: the first account');
  assert.equal(L.defaultIncomeAccountId({ accounts: [], categories: [] }), null);
});

test('defaultIncomeAccountId on the v1 fixture is Debit (Credit 4 / Debit 6 / Savings 1)', () => {
  const v1 = JSON.parse(readFileSync(new URL('./fixtures/v1-state.json', import.meta.url), 'utf8'));
  const debit = v1.accounts.find((a) => a.name === 'Debit').id;
  assert.equal(L.defaultIncomeAccountId(v1), debit);
});
