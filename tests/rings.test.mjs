import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as L from '../logic.js';

const KEY = '2026-12';
const CARD = { openingBalance: 0, openingDate: '2026-12-01', limit: 0, rateBps: 0, payment: 0 };

// Household budget (split on; Credit 0 %, Debit 0 %, Savings 100 %; every expense paid from Debit)
// with limits and R20 000 income: Debit gets R19 000 for its limits, Savings the R1 000 left.
function ringBudget() {
  const b = L.createBudget({ name: 'Test', today: '2026-12-01' });
  const cat = (name) => b.categories.find((c) => c.name === name);
  const acc = (name) => b.accounts.find((a) => a.name === name);
  const limits = { 'Rent / Bond': 800000, Groceries: 400000, Fuel: 150000, Insurance: 150000, 'Medical Aid': 250000, 'Eating Out': 150000 };
  for (const [name, budget] of Object.entries(limits)) cat(name).budget = budget;
  let n = 0;
  const tx = (type, amount, extra = {}) => b.transactions.push({ id: `t${++n}`, date: '2026-12-05', type, amount, categoryId: null, accountId: null, goalId: null, note: '', ...extra });
  tx('income', 2000000, { categoryId: cat('Salary').id });
  const spend = (catName, amount, accName = 'Debit') => tx('expense', amount, { categoryId: cat(catName).id, accountId: acc(accName).id });
  return { b, cat, acc, spend };
}

const picks = (list) => list.map((p) => `${p.kind}:${p.name ?? p.id}`);
const named = (b) => (p) => ({ ...p, name: (p.kind === 'category' ? b.categories : b.accounts).find((x) => x.id === p.id).name });

test('default picks: the top 4 categories by limit (ties in category order), then accounts with income assigned', () => {
  const { b } = ringBudget();
  assert.deepEqual(picks(L.defaultRingPicks(b, KEY).map(named(b))), [
    'category:Rent / Bond',
    'category:Groceries',
    'category:Medical Aid',
    'category:Fuel',
    'account:Debit',
    'account:Savings',
  ]);
  assert.equal(b.settings.rings, null);
  assert.deepEqual(L.ringPicks(b, KEY), L.defaultRingPicks(b, KEY), 'never customised: the default');
});

test('default picks: no accounts with the split off, never credit accounts, none without income', () => {
  const { b, acc } = ringBudget();
  acc('Savings').credit = { ...CARD };
  assert.deepEqual(picks(L.defaultRingPicks(b, KEY).map(named(b))).slice(4), ['account:Debit'], 'credit accounts show under What you owe');
  b.settings.split = false;
  assert.equal(L.defaultRingPicks(b, KEY).length, 4);
  assert.ok(L.defaultRingPicks(b, KEY).every((p) => p.kind === 'category'));
  b.settings.split = true;
  assert.ok(L.defaultRingPicks(b, '2026-11').every((p) => p.kind === 'category'), 'no income in November: no account has an allocation');
});

test('saved picks keep their order and drop what can no longer be tracked', () => {
  const { b, cat, acc } = ringBudget();
  b.settings.rings = [
    { kind: 'account', id: acc('Debit').id },
    { kind: 'category', id: cat('Fuel').id },
    { kind: 'category', id: 'gone' },
    { kind: 'category', id: cat('Airtime / Data').id },
    { kind: 'category', id: cat('Salary').id },
    { kind: 'account', id: acc('Savings').id },
    { kind: 'category', id: cat('Groceries').id },
    { kind: 'account', id: acc('Credit').id },
  ];
  acc('Savings').credit = { ...CARD };
  assert.deepEqual(picks(L.ringPicks(b, KEY).map(named(b))), ['account:Debit', 'category:Fuel', 'category:Groceries', 'account:Credit']);
  b.settings.split = false;
  assert.deepEqual(picks(L.ringPicks(b, KEY).map(named(b))), ['category:Fuel', 'category:Groceries']);
  b.settings.rings = [];
  assert.deepEqual(L.ringPicks(b, KEY), [], 'nothing picked stays nothing');
  assert.deepEqual(L.ringItems(b, KEY), []);
});

test('ring items: category numbers and status come from the period summary', () => {
  const { b, cat, spend } = ringBudget();
  b.settings.rings = [
    { kind: 'category', id: cat('Groceries').id },
    { kind: 'category', id: cat('Fuel').id },
    { kind: 'category', id: cat('Rent / Bond').id },
  ];
  spend('Groceries', 360000);
  spend('Fuel', 160000);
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

test('ring items: account numbers come from the income split', () => {
  const { b, acc, spend } = ringBudget();
  b.settings.rings = [
    { kind: 'account', id: acc('Debit').id },
    { kind: 'account', id: acc('Savings').id },
    { kind: 'account', id: acc('Credit').id },
  ];
  spend('Groceries', 1710000);
  spend('Fuel', 50000, 'Credit');
  const [debit, savings, credit] = L.ringItems(b, KEY);
  assert.deepEqual(debit, { kind: 'account', id: acc('Debit').id, name: 'Debit', emoji: null, color: null, limit: 1900000, spent: 1710000, left: 190000, pct: 0.9, status: 'near' });
  assert.deepEqual([savings.limit, savings.spent, savings.left, savings.pct, savings.status], [100000, 0, 100000, 0, 'ok']);
  assert.deepEqual([credit.limit, credit.spent, credit.left, credit.pct, credit.status], [0, 50000, -50000, 1, 'over'], 'nothing assigned but money spent: over');
  const rows = L.allocate(b, KEY).rows;
  for (const item of [debit, savings, credit]) {
    const row = rows.find((r) => r.account.id === item.id);
    assert.deepEqual([item.limit, item.spent, item.left], [row.allocated, row.spent, row.left], 'the same numbers as the Income split card');
  }
  b.transactions = b.transactions.filter((t) => t.accountId !== acc('Credit').id);
  const idle = L.ringItems(b, KEY)[2];
  assert.deepEqual([idle.pct, idle.status], [0, 'none'], 'nothing assigned and nothing spent');
});

test('ring choices: picks first, then other categories, other accounts, then categories without a limit (disabled)', () => {
  const { b, cat, acc } = ringBudget();
  b.settings.rings = [
    { kind: 'category', id: cat('Fuel').id },
    { kind: 'account', id: acc('Debit').id },
  ];
  const choices = L.ringChoices(b, KEY);
  assert.deepEqual(
    choices.map((c) => [c.kind, c.name, c.picked, c.disabled]),
    [
      ['category', 'Fuel', true, false],
      ['account', 'Debit', true, false],
      ['category', 'Rent / Bond', false, false],
      ['category', 'Groceries', false, false],
      ['category', 'Insurance', false, false],
      ['category', 'Medical Aid', false, false],
      ['category', 'Eating Out', false, false],
      ['account', 'Credit', false, false],
      ['account', 'Savings', false, false],
      ['category', 'Electricity & Water', false, true],
      ['category', 'Airtime / Data', false, true],
      ['category', 'Entertainment', false, true],
      ['category', 'Other', false, true],
    ],
  );
  assert.deepEqual(choices[0], { kind: 'category', id: cat('Fuel').id, name: 'Fuel', emoji: '⛽', color: 'orange', limit: 150000, picked: true, disabled: false, reason: null });
  assert.equal(choices.at(-1).reason, 'Set a limit to track this');
  acc('Credit').credit = { ...CARD };
  b.settings.split = false;
  assert.ok(L.ringChoices(b, KEY).every((c) => c.kind === 'category'), 'split off: no accounts listed');
  b.settings.rings = null;
  assert.deepEqual(
    L.ringChoices(b, KEY).filter((c) => c.picked).map((c) => c.name),
    ['Rent / Bond', 'Groceries', 'Medical Aid', 'Fuel'],
    'never customised: the default picks are ticked',
  );
});
