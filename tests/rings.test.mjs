import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as L from '../logic.js';

const KEY = '2026-12';

// Household budget (split on; every expense paid from Debit) with limits and R20 000 income.
function ringBudget() {
  const b = L.createBudget({ name: 'Test', today: '2026-12-01' });
  const cat = (name) => b.categories.find((c) => c.name === name);
  const acc = (name) => b.accounts.find((a) => a.name === name);
  const limits = { 'Rent / Bond': 800000, Groceries: 400000, Fuel: 150000, Insurance: 150000, 'Medical Aid': 250000, 'Eating Out': 150000 };
  for (const [name, budget] of Object.entries(limits)) cat(name).budget = budget;
  let n = 0;
  const tx = (type, amount, extra = {}) => b.transactions.push({ id: `t${++n}`, date: '2026-12-05', type, amount, categoryId: null, accountId: null, goalId: null, note: '', ...extra });
  tx('income', 2000000, { categoryId: cat('Salary').id, accountId: acc('Debit').id });
  const spend = (catName, amount, accName = 'Debit') => tx('expense', amount, { categoryId: cat(catName).id, accountId: acc(accName).id });
  return { b, cat, acc, spend };
}

const names = (b) => (list) => list.map((p) => `${p.kind}:${b.categories.find((c) => c.id === p.id)?.name ?? p.id}`);

test('default picks: the top 4 categories by limit (ties in category order), never accounts', () => {
  const { b } = ringBudget();
  assert.deepEqual(names(b)(L.defaultRingPicks(b)), ['category:Rent / Bond', 'category:Groceries', 'category:Medical Aid', 'category:Fuel']);
  assert.equal(b.settings.rings, null);
  assert.deepEqual(L.ringPicks(b), L.defaultRingPicks(b), 'never customised: the default');
  b.settings.split = false;
  assert.deepEqual(L.defaultRingPicks(b).length, 4, 'the split setting does not matter');
});

test('saved picks keep their order and drop what can no longer be tracked', () => {
  const { b, cat, acc } = ringBudget();
  b.settings.rings = [
    { kind: 'category', id: cat('Fuel').id },
    { kind: 'category', id: 'gone' },
    { kind: 'category', id: cat('Airtime / Data').id },
    { kind: 'category', id: cat('Salary').id },
    { kind: 'category', id: cat('Groceries').id },
  ];
  assert.deepEqual(names(b)(L.ringPicks(b)), ['category:Fuel', 'category:Groceries']);
  b.settings.rings = [];
  assert.deepEqual(L.ringPicks(b), [], 'nothing picked stays nothing');
  assert.deepEqual(L.ringItems(b, KEY), []);
  // Account picks from v2 data: dropped when the data is loaded, and ignored if one gets through.
  b.settings.rings = [{ kind: 'account', id: acc('Debit').id }, { kind: 'category', id: cat('Fuel').id }];
  assert.deepEqual(names(b)(L.ringPicks(b)), ['category:Fuel']);
  assert.deepEqual(L.ringItems(b, KEY).map((r) => r.name), ['Fuel']);
  assert.deepEqual(L.normaliseBudget(b).settings.rings, [{ kind: 'category', id: cat('Fuel').id }]);
});

test('ring items: category numbers and status come from the period summary', () => {
  const { b, cat, spend } = ringBudget();
  b.settings.rings = [
    { kind: 'category', id: cat('Groceries').id },
    { kind: 'category', id: cat('Fuel').id },
    { kind: 'category', id: cat('Rent / Bond').id },
  ];
  spend('Groceries', 360000);
  spend('Fuel', 160000, 'Credit');
  spend('Rent / Bond', 100000);
  const [groceries, fuel, rent] = L.ringItems(b, KEY);
  assert.deepEqual(groceries, { kind: 'category', id: cat('Groceries').id, name: 'Groceries', emoji: '🛒', color: 'green', limit: 400000, spent: 360000, left: 40000, pct: 0.9, status: 'near' });
  assert.deepEqual([fuel.left, fuel.pct, fuel.status], [-10000, 1, 'over']);
  assert.deepEqual([rent.left, rent.pct, rent.status], [700000, 0.125, 'ok']);
  const sum = L.periodSummary(b, KEY);
  for (const item of [groceries, fuel, rent]) {
    const row = sum.byCategory.find((r) => r.category.id === item.id);
    assert.deepEqual([item.limit, item.spent, item.left], [row.budget, row.spent, row.remaining], 'the same numbers as Category limits');
  }
});

test('ring items ignore moves and income accounts', () => {
  const { b, cat, acc, spend } = ringBudget();
  b.settings.rings = [{ kind: 'category', id: cat('Groceries').id }];
  spend('Groceries', 100000);
  const before = L.ringItems(b, KEY);
  b.transactions.push({ id: 'm', date: '2026-12-06', type: 'move', amount: 50000, fromAccountId: acc('Debit').id, toAccountId: acc('Credit').id, categoryId: null, accountId: null, goalId: null, note: '' });
  b.transactions[0].accountId = acc('Savings').id;
  assert.deepEqual(L.ringItems(b, KEY), before);
});

test('ring choices: picks first, then other categories with a limit, then categories without a limit (disabled); no accounts', () => {
  const { b, cat } = ringBudget();
  b.settings.rings = [
    { kind: 'category', id: cat('Fuel').id },
    { kind: 'category', id: cat('Eating Out').id },
  ];
  const choices = L.ringChoices(b);
  assert.deepEqual(
    choices.map((c) => [c.kind, c.name, c.picked, c.disabled]),
    [
      ['category', 'Fuel', true, false],
      ['category', 'Eating Out', true, false],
      ['category', 'Rent / Bond', false, false],
      ['category', 'Groceries', false, false],
      ['category', 'Insurance', false, false],
      ['category', 'Medical Aid', false, false],
      ['category', 'Electricity & Water', false, true],
      ['category', 'Airtime / Data', false, true],
      ['category', 'Entertainment', false, true],
      ['category', 'Other', false, true],
    ],
  );
  assert.deepEqual(choices[0], { kind: 'category', id: cat('Fuel').id, name: 'Fuel', emoji: '⛽', color: 'orange', limit: 150000, picked: true, disabled: false, reason: null });
  assert.equal(choices.at(-1).reason, 'Set a limit to track this');
  b.settings.rings = null;
  assert.deepEqual(
    L.ringChoices(b).filter((c) => c.picked).map((c) => c.name),
    ['Rent / Bond', 'Groceries', 'Medical Aid', 'Fuel'],
    'never customised: the default picks are ticked',
  );
});
