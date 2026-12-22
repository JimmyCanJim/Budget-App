// Budget templates (wizard step 1), the saving-rule check (step 5) and the accounts check (step 3).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as L from '../logic.js';

const TODAY = '2026-12-21';
const names = (b, kind) => L.categoriesOfKind(b, kind).map((c) => c.name);
const accountsOf = (b) => b.accounts.map((a) => [a.name, a.share, a.extra]);

test('the wizard offers four templates in a fixed order, each with a label, icon and blurb', () => {
  assert.deepEqual(L.TEMPLATE_KEYS, ['household', 'trip', 'side', 'blank']);
  assert.deepEqual(L.TEMPLATE_KEYS.map((k) => L.TEMPLATES[k].label), ['Household', 'Trip / Event', 'Side business', 'Blank']);
  for (const k of L.TEMPLATE_KEYS) {
    const t = L.TEMPLATES[k];
    assert.equal(L.cleanEmoji(t.icon), t.icon);
    assert.ok(t.blurb.length > 10);
    assert.ok(t.name.length > 0);
  }
});

test('every template category has an emoji, a palette colour and a tag for expenses only', () => {
  for (const k of L.TEMPLATE_KEYS) {
    const b = L.createBudget({ template: k, today: TODAY });
    for (const c of b.categories) {
      assert.equal(L.cleanEmoji(c.emoji), c.emoji, `${k} ${c.name} emoji`);
      assert.ok(L.CATEGORY_COLOR_KEYS.includes(c.color), `${k} ${c.name} colour`);
      if (c.kind === 'income') assert.equal(c.tag, null);
      else assert.ok(['need', 'want', 'saving'].includes(c.tag), `${k} ${c.name} tag`);
    }
    assert.deepEqual(L.normaliseBudget(structuredClone(b)), b, `${k} is already normalised`);
  }
});

test('Household keeps the v1 defaults: three accounts, split on, expenses paid from Debit', () => {
  const b = L.createBudget({ template: 'household', today: TODAY });
  assert.equal(b.name, 'Household');
  assert.equal(b.settings.split, true);
  assert.deepEqual(accountsOf(b), [['Credit', 0, 0], ['Debit', 0, 0], ['Savings', 100, 0]]);
  assert.ok(L.categoriesOfKind(b, 'expense').every((c) => c.accountId === b.accounts[1].id));
  assert.equal(names(b, 'expense').length, 10);
  assert.deepEqual(names(b, 'income'), ['Salary', 'Other Income']);
});

test('Trip / Event: one Main account, split off, trip categories', () => {
  const b = L.createBudget({ template: 'trip', today: TODAY });
  assert.equal(b.name, 'Trip');
  assert.equal(b.settings.split, false);
  assert.deepEqual(accountsOf(b), [['Main', 100, 0]]);
  assert.deepEqual(names(b, 'expense'), ['Flights', 'Accommodation', 'Food & drinks', 'Transport', 'Activities', 'Shopping', 'Other']);
  assert.deepEqual(names(b, 'income'), ['Trip money', 'Contributions']);
  assert.ok(L.categoriesOfKind(b, 'expense').every((c) => c.accountId === b.accounts[0].id));
});

test('Side business: one Main account, split off, business categories', () => {
  const b = L.createBudget({ template: 'side', today: TODAY });
  assert.equal(b.name, 'Side business');
  assert.equal(b.settings.split, false);
  assert.deepEqual(accountsOf(b), [['Main', 100, 0]]);
  assert.deepEqual(names(b, 'expense'), ['Stock & materials', 'Equipment', 'Fees & subscriptions', 'Marketing', 'Transport', 'Tax', 'Other']);
  assert.deepEqual(names(b, 'income'), ['Sales', 'Services', 'Other Income']);
});

test('Blank: the minimum a budget needs, one "Other" expense and one "Income" category', () => {
  const b = L.createBudget({ template: 'blank', today: TODAY });
  assert.equal(b.name, 'My budget');
  assert.equal(b.settings.split, false);
  assert.deepEqual(accountsOf(b), [['Main', 100, 0]]);
  assert.deepEqual(names(b, 'expense'), ['Other']);
  assert.deepEqual(names(b, 'income'), ['Income']);
});

test('createBudget takes the wizard choices over the template defaults', () => {
  const rule = { need: 80, want: 0, saving: 20, combined: true };
  const b = L.createBudget({
    template: 'household',
    name: 'Home',
    startDay: 25,
    split: false,
    accent: 'rose',
    rule,
    accounts: [
      { name: 'Cheque', share: 60, expense: true },
      { name: 'Savings', share: 40 },
    ],
    today: TODAY,
  });
  assert.equal(b.name, 'Home');
  assert.deepEqual(b.settings, { accent: 'rose', startDay: 25, split: false, rule, rings: null, periodStarts: {} });
  assert.deepEqual(accountsOf(b), [['Cheque', 60, 0], ['Savings', 40, 0]]);
  assert.ok(!('expense' in b.accounts[0]), 'the expense marker is not stored');
  assert.ok(L.categoriesOfKind(b, 'expense').every((c) => c.accountId === b.accounts[0].id), 'expenses paid from the marked account');
  const trip = L.createBudget({ template: 'trip', split: true, accounts: [{ name: 'Card', share: 100 }], today: TODAY });
  assert.equal(trip.settings.split, true);
  assert.ok(L.categoriesOfKind(trip, 'expense').every((c) => c.accountId === trip.accounts[0].id), 'no marker: the first account');
});

test('checkRule accepts whole percentages that make 100 and explains anything else', () => {
  for (const p of L.RULE_PRESETS) assert.equal(L.checkRule(p), null, p.name);
  assert.equal(L.checkRule({ need: 60, want: 25, saving: 15, combined: false }), null);
  assert.equal(L.checkRule({ need: 60, want: 25, saving: 5, combined: false }), 'These add up to 90%. Make them 100%.');
  assert.equal(L.checkRule({ need: 60.5, want: 20, saving: 19.5, combined: false }), 'Use whole numbers from 0 to 100.');
  assert.equal(L.checkRule({ need: -10, want: 90, saving: 20, combined: false }), 'Use whole numbers from 0 to 100.');
  assert.equal(L.checkRule({ need: 50, want: 30, saving: null, combined: false }), 'Use whole numbers from 0 to 100.');
});

test('the rule name is derived from the values: presets by name, anything else Custom', () => {
  assert.equal(L.ruleName({ need: 80, want: 0, saving: 20, combined: true }), '80/20');
  assert.equal(L.ruleName({ need: 80, want: 0, saving: 20, combined: false }), 'Custom');
  assert.equal(L.ruleName({ need: 60, want: 25, saving: 15, combined: false }), 'Custom');
});

test('checkAccounts needs at least one named account, and shares of 100% when the split is on', () => {
  const two = (a, b) => [
    { name: 'Credit', share: a },
    { name: 'Savings', share: b },
  ];
  assert.equal(L.checkAccounts([], false), 'Add at least one account.');
  assert.equal(L.checkAccounts([{ name: '  ', share: 100 }], false), 'Give every account a name.');
  assert.equal(L.checkAccounts(two(30, 70), true), null);
  assert.equal(L.checkAccounts(two(30, 60), true), 'Shares add up to 90%. Make them 100%.');
  assert.equal(L.checkAccounts(two(30, 60), false), null, 'shares do not matter with the split off');
  assert.equal(L.checkAccounts(two(30.5, 69.5), true), 'Use whole numbers from 0 to 100 for the shares.');
  assert.equal(L.checkAccounts(two(-30, 130), true), 'Use whole numbers from 0 to 100 for the shares.');
});

test('checkAccounts always rejects shares that are not whole numbers from 0 to 100, split on or off', () => {
  // A saved account share must load back (checkLedger), so the split mode never excuses one.
  for (const share of [NaN, 150, -1, 30.5, null, undefined, '50']) {
    for (const split of [true, false]) {
      assert.equal(L.checkAccounts([{ name: 'Main', share }], split), 'Use whole numbers from 0 to 100 for the shares.', `${String(share)}, split ${split}`);
    }
  }
});

test('resetInvalidShares turns shares the user can no longer see into 0 and keeps valid ones', () => {
  const accounts = [
    { name: 'Credit', share: NaN, expense: true },
    { name: 'Debit', share: 150 },
    { name: 'Savings', share: 100 },
  ];
  const out = L.resetInvalidShares(accounts);
  assert.deepEqual(out, [
    { name: 'Credit', share: 0, expense: true },
    { name: 'Debit', share: 0 },
    { name: 'Savings', share: 100 },
  ]);
  assert.ok(Number.isNaN(accounts[0].share), 'input not mutated');
  assert.equal(L.checkAccounts(out, false), null);
});
