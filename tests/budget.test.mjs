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
  assert.equal(L.toCSV(b), 'Date,Type,Category,Account,Amount,Note,Goal,To account\r\n2026-12-01,save,,,50.00,,Holiday,\r\n');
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

// ---------- Moves, credit accounts, deleting accounts ----------

const OPENING = { balance: -500000, date: '2026-12-01' };
const CREDIT = { limit: 2000000, rateBps: 2075, payment: 150000 };

// A budget with a salary and a groceries expense, and the same budget plus moves between Debit and
// the Credit card (a payment to the card and a draw off it) and from Savings to nowhere tracked.
function withMoves() {
  const { b, cat, acc } = budget();
  b.settings.split = true;
  cat('Groceries').budget = 400000;
  b.transactions.push(
    { id: 's', date: '2026-12-02', type: 'income', amount: 2000000, categoryId: cat('Salary').id, accountId: acc('Debit').id, goalId: null, note: '' },
    { id: 'g', date: '2026-12-03', type: 'expense', amount: 120000, categoryId: cat('Groceries').id, accountId: acc('Debit').id, goalId: null, note: '' },
  );
  const plain = structuredClone(b);
  acc('Credit').opening = { ...OPENING };
  acc('Credit').credit = { ...CREDIT };
  acc('Debit').opening = { balance: 1000000, date: '2026-12-01' };
  const move = (id, date, amount, from, to, note = '') => ({ id, date, type: 'move', amount, fromAccountId: from, toAccountId: to, categoryId: null, accountId: null, goalId: null, note });
  b.transactions.push(
    move('p', '2026-12-10', 150000, acc('Debit').id, acc('Credit').id),
    move('d', '2026-12-12', 80000, acc('Credit').id, acc('Debit').id),
    move('c', '2026-12-13', 5000, null, acc('Credit').id, 'Cashback'),
    move('x', '2026-12-14', 9000, acc('Savings').id, null),
  );
  return { b, plain, cat, acc };
}

test('periodSummary, history and allocate ignore moves', () => {
  const { b, plain } = withMoves();
  assert.deepEqual(L.periodSummary(b, '2026-12'), L.periodSummary(plain, '2026-12'));
  assert.deepEqual(L.history(b, '2026-12', 3), L.history(plain, '2026-12', 3));
  const rows = (x) => L.allocate(x, '2026-12').rows.map((r) => [r.account.name, r.allocated, r.spent, r.left]);
  assert.deepEqual(rows(b), rows(plain), 'a credit account stays a normal split row');
  assert.equal(L.periodSummary(b, '2026-12').income, 2000000);
  assert.equal(L.periodSummary(b, '2026-12').expense, 120000);
});

test('income accounts do not change budget totals or the split', () => {
  const { b, plain, acc } = withMoves();
  b.transactions.find((t) => t.id === 's').accountId = acc('Savings').id;
  assert.deepEqual(L.periodSummary(b, '2026-12'), L.periodSummary(plain, '2026-12'));
  const rows = (x) => L.allocate(x, '2026-12').rows.map((r) => [r.account.name, r.allocated, r.spent]);
  assert.deepEqual(rows(b), rows(plain));
});

test('accountFallback prefers the first remaining account that is not a credit account', () => {
  const { b, acc } = budget();
  assert.equal(L.accountFallback(b, acc('Debit').id).name, 'Credit', 'no credit accounts: the first remaining');
  acc('Credit').credit = { ...CREDIT };
  assert.equal(L.accountFallback(b, acc('Debit').id).name, 'Savings');
  acc('Savings').credit = { ...CREDIT };
  assert.equal(L.accountFallback(b, acc('Debit').id).name, 'Credit', 'only credit accounts left: the first remaining');
});

test('deleteAccount moves expenses and income to a non-credit account, never onto a card', () => {
  const { b, cat, acc } = budget();
  acc('Credit').credit = { ...CREDIT };
  b.transactions.push(
    { id: 'f', date: '2026-12-05', type: 'expense', amount: 100, categoryId: cat('Fuel').id, accountId: acc('Debit').id, goalId: null, note: '' },
    { id: 'i', date: '2026-12-06', type: 'income', amount: 500, categoryId: cat('Salary').id, accountId: acc('Debit').id, goalId: null, note: '' },
  );
  b.recurring.push({ id: 'r', type: 'income', amount: 500, categoryId: cat('Salary').id, accountId: acc('Debit').id, note: 'Salary', day: 25, startMonth: '2026-12', generated: [], subscription: false, reviewedOn: null });
  const res = L.deleteAccount(b, acc('Debit').id);
  assert.deepEqual([res.ok, res.movedTo.name, res.removedMoves, res.nulledMoves], [true, 'Savings', 0, 0]);
  assert.deepEqual(b.transactions.map((t) => t.accountId), [acc('Savings').id, acc('Savings').id]);
  assert.equal(cat('Fuel').accountId, acc('Savings').id);
  assert.equal(cat('Salary').accountId, acc('Savings').id, 'income categories follow too');
  assert.equal(b.recurring[0].accountId, acc('Savings').id);
});

test('deleting an account: its side of a move becomes not tracked, moves with no account left are removed, the other side keeps its balance', () => {
  let { b, acc } = withMoves();
  const debitBefore = L.accountBalance(b, acc('Debit'), '2026-12-22');
  const card = acc('Credit');
  let res = L.deleteAccount(b, card.id);
  assert.deepEqual([res.ok, res.movedTo.name, res.removedMoves, res.nulledMoves], [true, 'Debit', 1, 2]);
  assert.deepEqual(
    b.transactions.filter((t) => t.type === 'move').map((t) => [t.id, t.fromAccountId, t.toAccountId]),
    [
      ['p', acc('Debit').id, null],
      ['d', null, acc('Debit').id],
      ['x', acc('Savings').id, null],
    ],
    'the cashback move (not tracked -> card) is removed',
  );
  assert.equal(L.accountBalance(b, acc('Debit'), '2026-12-22'), debitBefore, "Debit's balance is unchanged");

  ({ b, acc } = withMoves());
  const cardBefore = L.creditSummary(b, acc('Credit'), '2026-12-22').balance;
  res = L.deleteAccount(b, acc('Debit').id);
  assert.deepEqual([res.removedMoves, res.nulledMoves, res.movedTo.name], [0, 2, 'Savings']);
  assert.deepEqual(
    b.transactions.filter((t) => t.type === 'move').map((t) => [t.id, t.fromAccountId, t.toAccountId, t.accountId]),
    [
      ['p', null, acc('Credit').id, null],
      ['d', acc('Credit').id, null, null],
      ['c', null, acc('Credit').id, null],
      ['x', acc('Savings').id, null, null],
    ],
    'moves never take the fallback account',
  );
  assert.equal(L.creditSummary(b, acc('Credit'), '2026-12-22').balance, cardBefore, 'what is owed is unchanged');
});

test('deleting a category drops its Left to spend pick; deleting an account leaves the picks alone', () => {
  const { b, cat, acc } = budget();
  b.settings.rings = [
    { kind: 'category', id: cat('Fuel').id },
    { kind: 'category', id: cat('Groceries').id },
  ];
  L.deleteAccount(b, acc('Debit').id);
  L.deleteCategory(b, cat('Fuel').id);
  assert.deepEqual(b.settings.rings, [{ kind: 'category', id: cat('Groceries').id }]);
  b.settings.rings = null;
  L.deleteCategory(b, cat('Groceries').id);
  assert.equal(b.settings.rings, null, 'never customised stays null');
});

// ---------- One-off period starts ----------

test('a one-off period start regroups txInPeriod, history, plannedForCategory and allocate', () => {
  const { b, cat, acc } = budget({ startDay: 25 });
  const tx = (id, date, type, amount, catName) => ({ id, date, type, amount, categoryId: cat(catName).id, accountId: acc('Debit').id, goalId: null, note: '' });
  b.transactions.push(
    tx('nov', '2026-11-25', 'income', 1000000, 'Salary'),
    tx('e1', '2026-12-17', 'expense', 100, 'Fuel'),
    tx('dec', '2026-12-18', 'income', 2000000, 'Salary'),
    tx('e2', '2026-12-20', 'expense', 300, 'Fuel'),
  );
  const ins = cat('Insurance');
  b.recurring.push({ id: 'r', type: 'expense', amount: 10000, categoryId: ins.id, accountId: acc('Debit').id, note: '', day: 20, startMonth: '2026-01', generated: [], subscription: false, reviewedOn: null });
  assert.deepEqual(L.txInPeriod(b, '2026-11').map((t) => t.id), ['e2', 'dec', 'e1', 'nov'], 'usual payday: all four in 25 Nov - 24 Dec');
  assert.equal(L.plannedForCategory(b, ins, '2026-11'), 10000, 'the 20 Dec charge');
  assert.equal(L.setPeriodStart(b, '2026-12-18').ok, true);
  assert.deepEqual(L.txInPeriod(b, '2026-11').map((t) => t.id), ['e1', 'nov']);
  assert.deepEqual(L.txInPeriod(b, '2026-12').map((t) => t.id), ['e2', 'dec']);
  assert.deepEqual(L.history(b, '2026-12', 2).map((h) => [h.key, h.income, h.expense]), [
    ['2026-11', 1000000, 100],
    ['2026-12', 2000000, 300],
  ]);
  assert.equal(L.plannedForCategory(b, ins, '2026-11'), 0, '25 Nov - 17 Dec has no charge');
  assert.equal(L.plannedForCategory(b, ins, '2026-12'), 20000, '18 Dec - 24 Jan: 20 Dec and 20 Jan');
  assert.equal(L.allocate(b, '2026-12').income, 2000000);
});

test('applyRecurring gives income the recurring item account', () => {
  const { b, cat, acc } = budget();
  b.recurring.push({ id: 'r', type: 'income', amount: 100, categoryId: cat('Salary').id, accountId: acc('Savings').id, note: 'Salary', day: 1, startMonth: '2026-12', generated: [], subscription: false, reviewedOn: null });
  L.applyRecurring(b, '2026-12-02');
  assert.equal(b.transactions[0].accountId, acc('Savings').id);
});

test('toCSV: Account is where income went and spending came from, a move goes from Account to To account (empty when not tracked)', () => {
  const { b, acc } = withMoves();
  b.transactions.push({ id: 'n', date: '2026-12-15', type: 'income', amount: 700, categoryId: b.categories.find((c) => c.name === 'Other Income').id, accountId: acc('Savings').id, goalId: null, note: 'Interest' });
  assert.equal(
    L.toCSV(b),
    'Date,Type,Category,Account,Amount,Note,Goal,To account\r\n' +
      '2026-12-02,income,Salary,Debit,20000.00,,,\r\n' +
      '2026-12-03,expense,Groceries,Debit,1200.00,,,\r\n' +
      '2026-12-10,move,,Debit,1500.00,,,Credit\r\n' +
      '2026-12-12,move,,Credit,800.00,,,Debit\r\n' +
      '2026-12-13,move,,,50.00,Cashback,,Credit\r\n' +
      '2026-12-14,move,,Savings,90.00,,,\r\n' +
      '2026-12-15,income,Other Income,Savings,7.00,Interest,,\r\n',
  );
});

// ---------- Split expenses (parts) ----------

// A household budget with one split expense of R30 (Groceries R10, Fuel R15, Entertainment R5) and
// one plain Fuel expense of R7, both in December and paid from Debit.
function withSplit() {
  const { b, cat, acc } = budget();
  const split = {
    id: 'sp',
    date: '2026-12-05',
    type: 'expense',
    amount: 3000,
    categoryId: null,
    parts: [
      { categoryId: cat('Groceries').id, amount: 1000 },
      { categoryId: cat('Fuel').id, amount: 1500 },
      { categoryId: cat('Entertainment').id, amount: 500 },
    ],
    accountId: acc('Debit').id,
    goalId: null,
    note: 'Checkers',
  };
  const plain = { id: 'pl', date: '2026-12-06', type: 'expense', amount: 700, categoryId: cat('Fuel').id, accountId: acc('Debit').id, goalId: null, note: '' };
  b.transactions.push(split, plain);
  return { b, cat, acc, split, plain };
}

test('txParts: the parts of a split, else one part with the whole amount', () => {
  const { cat, split, plain } = withSplit();
  assert.equal(L.txParts(split), split.parts);
  assert.deepEqual(L.txParts(plain), [{ categoryId: cat('Fuel').id, amount: 700 }]);
});

test('isSplit: true only for a transaction with a parts list', () => {
  const { split, plain } = withSplit();
  assert.equal(L.isSplit(split), true);
  assert.equal(L.isSplit(plain), false);
  assert.equal(L.isSplit({ ...plain, parts: null }), false);
});

test('periodSummary counts each part of a split in its own category; total spending is unchanged', () => {
  const { b, cat } = withSplit();
  const s = L.periodSummary(b, '2026-12');
  const spent = (name) => s.byCategory.find((r) => r.category.id === cat(name).id).spent;
  assert.equal(s.expense, 3700);
  assert.equal(spent('Groceries'), 1000);
  assert.equal(spent('Fuel'), 2200, 'split part R15 plus the plain R7');
  assert.equal(spent('Entertainment'), 500);
  assert.equal(s.byCategory.reduce((sum, r) => sum + r.spent, 0), s.expense);
  assert.deepEqual(L.history(b, '2026-12', 1), [{ key: '2026-12', income: 0, expense: 3700 }]);
});

test('ringItems shows the split part in the ring of its category', () => {
  const { b, cat } = withSplit();
  cat('Groceries').budget = 400000;
  cat('Entertainment').budget = 100000;
  b.settings.rings = [{ kind: 'category', id: cat('Groceries').id }, { kind: 'category', id: cat('Entertainment').id }];
  assert.deepEqual(L.ringItems(b, '2026-12').map((r) => [r.name, r.spent, r.left]), [
    ['Groceries', 1000, 399000],
    ['Entertainment', 500, 99500],
  ]);
});

test('partsProblem gives the first reason a split cannot be saved, in order', () => {
  const total = 3000;
  const p = (categoryId, amount) => ({ categoryId, amount });
  assert.equal(L.partsProblem(total, [p('a', 1000), p('b', 2000)]), null);
  assert.equal(L.partsProblem(total, []), 'A split needs at least two categories.');
  assert.equal(L.partsProblem(total, [p('a', 3000)]), 'A split needs at least two categories.');
  assert.equal(L.partsProblem(total, [p('a', 1000), p('', null)]), 'Pick a category on every line.', 'category before amount');
  assert.equal(L.partsProblem(total, [p(null, 1000), p('b', 2000)]), 'Pick a category on every line.');
  for (const bad of [null, 0, -100, 10.5, '1000']) {
    assert.equal(L.partsProblem(total, [p('a', 1000), p('b', bad)]), 'Enter an amount on every line, e.g. 150 or 150,50.', `amount ${bad}`);
  }
  assert.equal(L.partsProblem(total, [p('a', 1000), p('a', 0)]), 'Enter an amount on every line, e.g. 150 or 150,50.', 'amount before duplicate');
  assert.equal(L.partsProblem(total, [p('a', 1000), p('a', 2000)]), 'Use each category once.');
  assert.equal(L.partsProblem(total, [p('a', 1000), p('a', 1000)]), 'Use each category once.', 'duplicate before the sum');
  assert.equal(L.partsProblem(total, [p('a', 1000), p('b', 1999)]), `Assign the rest: ${L.formatMoney(1)} left.`);
  assert.equal(L.partsProblem(308930, [p('a', 50000), p('b', 158930)]), `Assign the rest: ${L.formatMoney(100000)} left.`);
  assert.equal(L.partsProblem(total, [p('a', 1000), p('b', 2500)]), `The parts come to ${L.formatMoney(500)} more than the total.`);
});

test('partsLeft is the total minus the valid part amounts (blank or invalid count as 0)', () => {
  const p = (categoryId, amount) => ({ categoryId, amount });
  assert.equal(L.partsLeft(3000, [p('a', null), p('', null)]), 3000);
  assert.equal(L.partsLeft(3000, [p('a', 1000), p('b', null)]), 2000);
  assert.equal(L.partsLeft(3000, [p('a', 1000), p('b', 0), p('c', -5), p('d', 1.5)]), 2000);
  assert.equal(L.partsLeft(3000, [p('a', 1000), p('', 2000)]), 0, 'a line without a category still counts its amount');
  assert.equal(L.partsLeft(3000, [p('a', 1000), p('b', 2500)]), -500);
});

test('deleteCategory moves a split part to the fallback and keeps the other parts', () => {
  const { b, cat, split, plain } = withSplit();
  const groceries = cat('Groceries').id;
  const other = cat('Other').id;
  const fuel = cat('Fuel').id;
  assert.equal(L.deleteCategory(b, cat('Entertainment').id).ok, true);
  assert.equal(split.categoryId, null);
  assert.deepEqual(split.parts, [
    { categoryId: groceries, amount: 1000 },
    { categoryId: fuel, amount: 1500 },
    { categoryId: other, amount: 500 },
  ]);
  assert.equal(plain.categoryId, fuel, 'other transactions are left alone');
});

test('deleteCategory merges a moved part into the fallback part, at the position of the first one', () => {
  const { b, cat, split } = withSplit();
  const other = cat('Other').id;
  split.parts = [
    { categoryId: cat('Entertainment').id, amount: 500 },
    { categoryId: cat('Groceries').id, amount: 1000 },
    { categoryId: other, amount: 1500 },
  ];
  L.deleteCategory(b, cat('Entertainment').id);
  assert.deepEqual(split.parts, [
    { categoryId: other, amount: 2000 },
    { categoryId: cat('Groceries').id, amount: 1000 },
  ]);
  assert.equal(split.categoryId, null);
  assert.equal(split.amount, 3000);
});

test('deleteCategory turns a split left with one part into a plain entry', () => {
  const { b, cat, split } = withSplit();
  const other = cat('Other').id;
  split.parts = [
    { categoryId: cat('Entertainment').id, amount: 1000 },
    { categoryId: other, amount: 2000 },
  ];
  L.deleteCategory(b, cat('Entertainment').id);
  assert.equal(split.categoryId, other);
  assert.equal('parts' in split, false, 'no parts key left');
  assert.equal(split.amount, 3000);
  assert.equal(L.periodSummary(b, '2026-12').byCategory.find((r) => r.category.id === other).spent, 3000);
});

test('the deleteCategory dry run on a copy leaves the live split alone', () => {
  const { b, cat, split } = withSplit();
  const before = structuredClone(split);
  const copy = structuredClone(b);
  L.deleteCategory(copy, cat('Entertainment').id);
  assert.deepEqual(split, before);
});

test('toCSV writes one row per part of a split: the part category and amount, the rest as the transaction', () => {
  const { b, split } = withSplit();
  split.note = 'Checkers, Main Rd';
  split.parts[2].categoryId = 'gone';
  assert.equal(
    L.toCSV(b),
    'Date,Type,Category,Account,Amount,Note,Goal,To account\r\n' +
      '2026-12-05,expense,Groceries,Debit,10.00,"Checkers, Main Rd",,\r\n' +
      '2026-12-05,expense,Fuel,Debit,15.00,"Checkers, Main Rd",,\r\n' +
      '2026-12-05,expense,Uncategorised,Debit,5.00,"Checkers, Main Rd",,\r\n' +
      '2026-12-06,expense,Fuel,Debit,7.00,,,\r\n',
  );
});

// Spent this period: one adjustment expense per category per period holds the difference between the
// figure typed and the logged transactions. Adjustments never move account balances.
function spentSetup() {
  const { b, cat } = budget();
  const groceries = cat('Groceries');
  const fuel = cat('Fuel');
  const key = L.budgetPeriodOf(b, '2026-12-10');
  const payer = L.accountById(b, groceries.accountId) ?? L.accountById(b, L.defaultIncomeAccountId(b));
  payer.opening = { balance: 100000, date: '2026-12-01' };
  b.transactions.push({ id: 'g1', date: '2026-12-05', type: 'expense', amount: 70000, categoryId: groceries.id, accountId: payer.id, goalId: null, note: 'Shop' });
  return { b, key, groceries, fuel, payer };
}

test('spentInPeriod splits each category into logged transactions and adjustments', () => {
  const { b, key, groceries } = spentSetup();
  b.transactions.push({ id: 'a1', date: '2026-12-10', type: 'expense', amount: 5000, categoryId: groceries.id, accountId: null, goalId: null, note: 'Adjustment', adjustment: true });
  assert.deepEqual(L.spentInPeriod(b, key).get(groceries.id), { logged: 70000, adjusted: 5000, spent: 75000 });
});

test('setSpentThisPeriod adds one adjustment for the difference, paid from the category account, on the date', () => {
  const { b, key, groceries, fuel, payer } = spentSetup();
  const r = L.setSpentThisPeriod(b, key, [{ categoryId: groceries.id, spent: 100000 }, { categoryId: fuel.id, spent: 25000 }], { date: '2026-12-10' });
  assert.deepEqual(r, { ok: true, changed: 2 });
  const adj = b.transactions.filter(L.isAdjustment);
  assert.equal(adj.length, 2);
  const g = adj.find((t) => t.categoryId === groceries.id);
  assert.equal(g.amount, 30000, 'R1 000 typed minus R700 logged');
  assert.equal(g.accountId, payer.id);
  assert.equal(g.date, '2026-12-10');
  assert.equal(g.note, 'Adjustment');
  assert.equal(L.periodSummary(b, key).byCategory.find((x) => x.category.id === groceries.id).spent, 100000);
  // The balance only sees the logged R700, never the adjustment.
  assert.equal(L.accountBalance(b, payer, '2026-12-31'), 30000);
});

test('setSpentThisPeriod updates, removes and merges adjustments, and leaves unchanged rows alone', () => {
  const { b, key, groceries } = spentSetup();
  L.setSpentThisPeriod(b, key, [{ categoryId: groceries.id, spent: 100000 }], { date: '2026-12-10' });
  L.setSpentThisPeriod(b, key, [{ categoryId: groceries.id, spent: 90000 }], { date: '2026-12-11' });
  let adj = b.transactions.filter(L.isAdjustment);
  assert.deepEqual(adj.map((t) => [t.amount, t.date]), [[20000, '2026-12-11']], 'still one adjustment, now R200');
  // Two adjustments (e.g. after a category delete moved one over) collapse into one.
  b.transactions.push({ ...adj[0], id: 'extra', amount: 1000 });
  assert.equal(L.setSpentThisPeriod(b, key, [{ categoryId: groceries.id, spent: 95000 }], { date: '2026-12-12' }).changed, 1);
  adj = b.transactions.filter(L.isAdjustment);
  assert.deepEqual(adj.map((t) => t.amount), [25000]);
  // Back down to exactly what is logged: the adjustment goes.
  L.setSpentThisPeriod(b, key, [{ categoryId: groceries.id, spent: 70000 }], { date: '2026-12-12' });
  assert.equal(b.transactions.filter(L.isAdjustment).length, 0);
  // The same figure again changes nothing.
  assert.deepEqual(L.setSpentThisPeriod(b, key, [{ categoryId: groceries.id, spent: 70000 }], { date: '2026-12-12' }), { ok: true, changed: 0 });
});

test('setSpentThisPeriod refuses a figure below the logged transactions and changes nothing', () => {
  const { b, key, groceries, fuel } = spentSetup();
  const before = JSON.stringify(b.transactions);
  const r = L.setSpentThisPeriod(b, key, [{ categoryId: fuel.id, spent: 10000 }, { categoryId: groceries.id, spent: 50000 }], { date: '2026-12-10' });
  assert.deepEqual(r, { error: 'below-logged', category: groceries, logged: 70000 });
  assert.equal(JSON.stringify(b.transactions), before, 'all or nothing');
});

test('adjustments in other periods are left alone', () => {
  const { b, key, groceries } = spentSetup();
  b.transactions.push({ id: 'old', date: '2026-11-10', type: 'expense', amount: 1234, categoryId: groceries.id, accountId: null, goalId: null, note: 'Adjustment', adjustment: true });
  L.setSpentThisPeriod(b, key, [{ categoryId: groceries.id, spent: 70000 }], { date: '2026-12-10' });
  assert.ok(b.transactions.some((t) => t.id === 'old'));
});
