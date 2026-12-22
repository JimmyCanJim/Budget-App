import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as L from '../logic.js';

function budget(opts = {}) {
  const b = L.createBudget({ name: 'Test', today: '2026-12-01', ...opts });
  const cat = (name) => b.categories.find((c) => c.name === name);
  const acc = (name) => b.accounts.find((a) => a.name === name);
  return { b, cat, acc };
}

test('txInPeriod and periodSummary follow the budget start day', () => {
  const { b, cat } = budget({ startDay: 25 });
  b.transactions.push(
    { id: '1', date: '2026-12-24', type: 'expense', amount: 100, categoryId: cat('Fuel').id, accountId: null, goalId: null, note: '' },
    { id: '2', date: '2026-12-25', type: 'income', amount: 5000, categoryId: cat('Salary').id, accountId: null, goalId: null, note: '' },
    { id: '3', date: '2027-01-24', type: 'expense', amount: 300, categoryId: cat('Fuel').id, accountId: null, goalId: null, note: '' },
    { id: '4', date: '2027-01-25', type: 'expense', amount: 999, categoryId: cat('Fuel').id, accountId: null, goalId: null, note: '' },
  );
  assert.deepEqual(L.txInPeriod(b, '2026-12').map((t) => t.id), ['3', '2'], 'newest first, inside 25 Dec - 24 Jan');
  const s = L.periodSummary(b, '2026-12');
  assert.equal(s.income, 5000);
  assert.equal(s.expense, 300);
  assert.equal(L.periodSummary(b, '2026-11').expense, 100);
  assert.deepEqual(L.history(b, '2027-01', 3).map((h) => [h.key, h.income, h.expense]), [
    ['2026-11', 0, 100],
    ['2026-12', 5000, 300],
    ['2027-01', 0, 999],
  ]);
});

test('periodSummary ignores save and withdraw for income, spending and categories', () => {
  const { b, cat } = budget();
  b.transactions.push(
    { id: '1', date: '2026-12-02', type: 'income', amount: 10000, categoryId: cat('Salary').id, accountId: null, goalId: null, note: '' },
    { id: '2', date: '2026-12-03', type: 'expense', amount: 2000, categoryId: cat('Fuel').id, accountId: null, goalId: null, note: '' },
    { id: '3', date: '2026-12-04', type: 'save', amount: 3000, categoryId: null, accountId: null, goalId: 'g1', note: '' },
    { id: '4', date: '2026-12-05', type: 'withdraw', amount: 500, categoryId: null, accountId: null, goalId: 'g1', note: '' },
  );
  const s = L.periodSummary(b, '2026-12');
  assert.equal(s.income, 10000);
  assert.equal(s.expense, 2000);
  assert.equal(s.byCategory.reduce((sum, r) => sum + r.spent, 0), 2000);
  assert.deepEqual(L.history(b, '2026-12', 1), [{ key: '2026-12', income: 10000, expense: 2000 }]);
  assert.equal(L.allocate(b, '2026-12').rows.reduce((sum, r) => sum + r.spent, 0), 0, 'no account on the expense');
});

test('plannedForCategory counts the recurring charges that fall in the period', () => {
  const { b, cat } = budget({ startDay: 31 });
  const ins = cat('Insurance');
  b.recurring.push({ id: 'r', type: 'expense', amount: 10000, categoryId: ins.id, accountId: null, note: '', day: 30, startMonth: '2026-01', generated: [], subscription: false, reviewedOn: null });
  assert.equal(L.plannedForCategory(b, ins, '2027-02'), 20000, 'two charges: 28 Feb and 30 Mar');
  assert.equal(L.plannedForCategory(b, ins, '2027-01'), 0, 'no charge between 31 Jan and 27 Feb');
  ins.budget = 5000;
  assert.equal(L.plannedForCategory(b, ins, '2027-01'), 5000);
});

test('plannedForCategory ignores recurring items before their start month', () => {
  const { b, cat } = budget();
  const ins = cat('Insurance');
  b.recurring.push({ id: 'r', type: 'expense', amount: 10000, categoryId: ins.id, accountId: null, note: '', day: 1, startMonth: '2027-01', generated: [], subscription: false, reviewedOn: null });
  assert.equal(L.plannedForCategory(b, ins, '2026-12'), 0);
  assert.equal(L.plannedForCategory(b, ins, '2027-01'), 10000);
});

test('allocate splits the income logged in the period for any start day', () => {
  const { b, cat, acc } = budget({ startDay: 25 });
  cat('Rent / Bond').budget = 800000;
  b.transactions.push(
    { id: 's', date: '2026-12-25', type: 'income', amount: 1000000, categoryId: cat('Salary').id, accountId: null, goalId: null, note: '' },
    { id: 'x', date: '2027-01-02', type: 'expense', amount: 50000, categoryId: cat('Fuel').id, accountId: acc('Debit').id, goalId: null, note: '' },
  );
  const a = L.allocate(b, '2026-12');
  const row = (n) => a.rows.find((r) => r.account.name === n);
  assert.equal(a.income, 1000000);
  assert.equal(row('Debit').allocated, 800000);
  assert.equal(row('Debit').spent, 50000);
  assert.equal(row('Savings').allocated, 200000);
  assert.equal(L.allocate(b, '2026-11').income, 0);
});

test('deleteAccount also moves goals to the fallback account', () => {
  const { b, acc } = budget();
  b.goals.push({ id: 'g', name: 'Holiday', accountId: acc('Credit').id });
  L.deleteAccount(b, acc('Credit').id);
  assert.equal(b.goals[0].accountId, acc('Debit').id);
});

test('deleteCategory also clears wishlist links to the deleted category', () => {
  const { b, cat } = budget();
  const fun = cat('Entertainment');
  b.wishlist.push({ id: 'w', name: 'Headphones', categoryId: fun.id }, { id: 'v', name: 'Book', categoryId: cat('Other').id });
  assert.equal(L.deleteCategory(b, fun.id).ok, true);
  assert.equal(b.wishlist[0].categoryId, null);
  assert.equal(b.wishlist[1].categoryId, cat('Other').id);
});

test('toCSV fills the Goal column with the goal name', () => {
  const { b } = budget();
  b.goals.push({ id: 'g', name: 'Holiday' });
  b.transactions.push({ id: '1', date: '2026-12-01', type: 'save', amount: 5000, categoryId: null, accountId: null, goalId: 'g', note: '' });
  assert.equal(L.toCSV(b), 'Date,Type,Category,Account,Amount,Note,Goal,Other account\r\n2026-12-01,save,,,50.00,,Holiday,\r\n');
});

test('budgetSlug makes a safe file name part', () => {
  assert.equal(L.budgetSlug('Household (restored)'), 'household-restored');
  assert.equal(L.budgetSlug('  Trip: Cape Town 2027! '), 'trip-cape-town-2027');
  assert.equal(L.budgetSlug('🏖️'), 'budget');
});

test('ruleName matches the saving-rule presets by value', () => {
  assert.equal(L.ruleName({ need: 50, want: 30, saving: 20, combined: false }), '50/30/20');
  assert.equal(L.ruleName({ need: 70, want: 10, saving: 20, combined: false }), '70/20/10');
  assert.equal(L.ruleName({ need: 80, want: 0, saving: 20, combined: true }), '80/20');
  assert.equal(L.ruleName({ need: 60, want: 20, saving: 20, combined: false }), 'Custom');
});

// ---------- Card payments and draws, credit accounts ----------

const CARD = { openingBalance: 500000, openingDate: '2026-12-01', limit: 2000000, rateBps: 2075, payment: 150000 };

// A budget with a salary and a groceries expense, and the same budget plus card moves on the Credit account.
function withCardMoves() {
  const { b, cat, acc } = budget();
  b.settings.split = true;
  cat('Groceries').budget = 400000;
  b.transactions.push(
    { id: 's', date: '2026-12-02', type: 'income', amount: 2000000, categoryId: cat('Salary').id, accountId: null, goalId: null, note: '' },
    { id: 'g', date: '2026-12-03', type: 'expense', amount: 120000, categoryId: cat('Groceries').id, accountId: acc('Debit').id, goalId: null, note: '' },
  );
  const plain = structuredClone(b);
  acc('Credit').credit = { ...CARD };
  b.transactions.push(
    { id: 'p', date: '2026-12-10', type: 'pay', amount: 150000, accountId: acc('Credit').id, transferAccountId: acc('Debit').id, categoryId: null, goalId: null, note: '' },
    { id: 'd', date: '2026-12-12', type: 'draw', amount: 80000, accountId: acc('Credit').id, transferAccountId: acc('Debit').id, categoryId: null, goalId: null, note: '' },
  );
  return { b, plain, cat, acc };
}

test('periodSummary, history and allocate ignore card payments and draws', () => {
  const { b, plain } = withCardMoves();
  assert.deepEqual(L.periodSummary(b, '2026-12'), L.periodSummary(plain, '2026-12'));
  assert.deepEqual(L.history(b, '2026-12', 3), L.history(plain, '2026-12', 3));
  const rows = (x) => L.allocate(x, '2026-12').rows.map((r) => [r.account.name, r.allocated, r.spent, r.left]);
  assert.deepEqual(rows(b), rows(plain), 'a credit account stays a normal split row');
  assert.equal(L.periodSummary(b, '2026-12').income, 2000000);
  assert.equal(L.periodSummary(b, '2026-12').expense, 120000);
});

test('accountFallback prefers the first remaining account that is not a credit account', () => {
  const { b, acc } = budget();
  assert.equal(L.accountFallback(b, acc('Debit').id).name, 'Credit', 'no credit accounts: the first remaining');
  acc('Credit').credit = { ...CARD };
  assert.equal(L.accountFallback(b, acc('Debit').id).name, 'Savings');
  acc('Savings').credit = { ...CARD };
  assert.equal(L.accountFallback(b, acc('Debit').id).name, 'Credit', 'only credit accounts left: the first remaining');
});

test('deleteAccount moves expenses to a non-credit account, never onto a card', () => {
  const { b, cat, acc } = budget();
  acc('Credit').credit = { ...CARD };
  cat('Fuel').accountId = acc('Debit').id;
  b.transactions.push({ id: 'f', date: '2026-12-05', type: 'expense', amount: 100, categoryId: cat('Fuel').id, accountId: acc('Debit').id, goalId: null, note: '' });
  const res = L.deleteAccount(b, acc('Debit').id);
  assert.deepEqual([res.ok, res.movedTo.name, res.removedMoves], [true, 'Savings', 0]);
  assert.equal(b.transactions[0].accountId, acc('Savings').id);
  assert.equal(cat('Fuel').accountId, acc('Savings').id);
});

test('deleting a credit account removes its payments and draws; deleting the other side keeps them as not tracked', () => {
  let { b, acc } = withCardMoves();
  const card = acc('Credit');
  const res = L.deleteAccount(b, card.id);
  assert.deepEqual([res.ok, res.movedTo.name, res.removedMoves], [true, 'Debit', 2]);
  assert.deepEqual(b.transactions.map((t) => t.id), ['s', 'g']);

  ({ b, acc } = withCardMoves());
  const debit = acc('Debit');
  assert.equal(L.deleteAccount(b, debit.id).removedMoves, 0);
  assert.deepEqual(
    b.transactions.filter((t) => t.type === 'pay' || t.type === 'draw').map((t) => [t.id, t.accountId, t.transferAccountId]),
    [
      ['p', acc('Credit').id, null],
      ['d', acc('Credit').id, null],
    ],
  );
});

test('deleting an account or a category drops its Left to spend picks', () => {
  const { b, cat, acc } = budget();
  b.settings.rings = [
    { kind: 'category', id: cat('Fuel').id },
    { kind: 'account', id: acc('Debit').id },
    { kind: 'category', id: cat('Groceries').id },
    { kind: 'account', id: acc('Savings').id },
  ];
  L.deleteAccount(b, acc('Debit').id);
  L.deleteCategory(b, cat('Fuel').id);
  assert.deepEqual(b.settings.rings, [
    { kind: 'category', id: cat('Groceries').id },
    { kind: 'account', id: acc('Savings').id },
  ]);
  b.settings.rings = null;
  L.deleteCategory(b, cat('Groceries').id);
  assert.equal(b.settings.rings, null, 'never customised stays null');
});

test('toCSV shows card payments and draws with the card in Account and the other side in Other account', () => {
  const { b, acc } = withCardMoves();
  b.transactions.push({ id: 'q', date: '2026-12-13', type: 'pay', amount: 5000, accountId: acc('Credit').id, transferAccountId: null, categoryId: null, goalId: null, note: 'Cashback' });
  assert.equal(
    L.toCSV(b),
    'Date,Type,Category,Account,Amount,Note,Goal,Other account\r\n' +
      '2026-12-02,income,Salary,,20000.00,,,\r\n' +
      '2026-12-03,expense,Groceries,Debit,1200.00,,,\r\n' +
      '2026-12-10,pay,,Credit,1500.00,,,Debit\r\n' +
      '2026-12-12,draw,,Credit,800.00,,,Debit\r\n' +
      '2026-12-13,pay,,Credit,50.00,Cashback,,\r\n',
  );
});
