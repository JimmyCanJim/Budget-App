import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as L from '../logic.js';

const readJSON = (name) => JSON.parse(readFileSync(new URL(`./fixtures/${name}`, import.meta.url), 'utf8'));
const V1 = readJSON('v1-state.json');
const V1_MINIMAL = readJSON('v1-backup-minimal.json');
const EXPECTED = readJSON('v1-expected.json');
const V1_RAW = JSON.stringify(V1); // what v1 saveState wrote to localStorage
const TODAY = '2026-12-21';
const clone = (x) => structuredClone(x);

function memoryStorage(entries = []) {
  const map = new Map(entries);
  return {
    map,
    get length() {
      return map.size;
    },
    key: (i) => [...map.keys()][i] ?? null,
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => map.set(k, String(v)),
    removeItem: (k) => map.delete(k),
  };
}

const byName = (b, name) => b.categories.find((c) => c.name === name);
const ids = (list) => list.map((x) => x.id);

// A root holding the given budgets, the first one open.
function rootOf(...budgets) {
  const root = L.freshRoot();
  for (const b of budgets) L.addBudget(root, b);
  root.activeBudgetId = budgets[0].id;
  return root;
}

test('migrateV1 turns the v1 state into one Household budget and keeps every record', () => {
  const input = clone(V1);
  const root = L.migrateV1(L.validateV1(input), { today: TODAY });
  assert.deepEqual(input, V1, 'v1 data is not mutated');
  assert.equal(root.version, 2);
  assert.equal(root.budgets.length, 1);
  const b = root.budgets[0];
  assert.equal(root.activeBudgetId, b.id);
  assert.equal(b.name, 'Household');
  assert.deepEqual(b.settings, { accent: 'ocean', startDay: 1, split: true, rule: { need: 50, want: 30, saving: 20, combined: false }, rings: null });
  assert.equal(b.createdOn, '2026-10-01', 'earliest date in the v1 data');
  assert.equal(b.dismissedUnspent, null);
  assert.deepEqual(ids(b.accounts), ids(V1.accounts));
  assert.deepEqual(ids(b.categories), ids(V1.categories));
  assert.deepEqual(ids(b.transactions), ids(V1.transactions));
  assert.deepEqual(ids(b.recurring), ids(V1.recurring));
  assert.deepEqual(ids(b.reminders), ids(V1.reminders));
  assert.deepEqual(b.accounts, V1.accounts.map((a) => ({ ...a, credit: null })), 'accounts unchanged, not credit accounts');
  for (const [i, t] of b.transactions.entries()) {
    const old = V1.transactions[i];
    assert.deepEqual(t, { ...old, goalId: null }, `transaction ${old.id} keeps its fields`);
  }
  for (const [i, r] of b.recurring.entries()) {
    assert.deepEqual(r, { ...V1.recurring[i], subscription: false, reviewedOn: null });
  }
  assert.deepEqual(b.reminders, V1.reminders);
  assert.deepEqual(b.goals, []);
  assert.deepEqual(b.wishlist, []);
  assert.equal(root.lastBackup, '2026-11-30');
  assert.equal('lastBackup' in b, false);
});

test('migrateV1 maps v1 category names to emoji and tags', () => {
  const b = L.migrateV1(L.validateV1(clone(V1)), { today: TODAY }).budgets[0];
  const expect = {
    'Rent / Bond': ['🏠', 'need'],
    Groceries: ['🛒', 'need'],
    Fuel: ['⛽', 'need'],
    'Electricity & Water': ['💡', 'need'],
    'Airtime / Data': ['📱', 'need'],
    Insurance: ['🛡️', 'need'],
    'Medical Aid': ['🩺', 'need'],
    'Eating Out': ['🍔', 'want'],
    Entertainment: ['🎬', 'want'],
    Other: ['📦', 'want'],
    'Pet Food': ['🏷️', 'need'], // unknown name (Assumption A2)
    Salary: ['💼', null],
    'Other Income': ['💰', null],
  };
  for (const [name, [emoji, tag]] of Object.entries(expect)) {
    const c = byName(b, name);
    assert.equal(c.emoji, emoji, `${name} emoji`);
    assert.equal(c.tag, tag, `${name} tag`);
    assert.ok(L.CATEGORY_COLOR_KEYS.includes(c.color), `${name} colour is a palette key`);
    assert.equal(c.rollover, false);
    assert.equal(c.rolloverFrom, null);
  }
  assert.equal(byName(b, 'Groceries').budget, 400000, 'budget kept');
  assert.equal(byName(b, 'Groceries').accountId, V1.categories.find((c) => c.name === 'Groceries').accountId);
});

test('upgrade is idempotent and deterministic', () => {
  const once = L.upgrade(clone(V1), { today: TODAY });
  assert.deepEqual(L.upgrade(clone(once), { today: TODAY }), once);
  assert.deepEqual(L.upgrade(JSON.parse(JSON.stringify(once)), { today: TODAY }), once);
  assert.deepEqual(L.upgrade(clone(V1), { today: TODAY }), once, 'same v1 input gives the same root');
});

test('upgrade rejects files it cannot read', () => {
  assert.throws(() => L.upgrade(null), /not a budget backup/);
  assert.throws(() => L.upgrade('text'), /not a budget backup/);
  assert.throws(() => L.upgrade({}), /Unsupported backup version/);
  assert.throws(() => L.upgrade({ version: 'x' }), /Unsupported backup version/);
  assert.throws(() => L.upgrade({ ...clone(V1), version: 3 }), /^Error: This backup is from a newer version of the app\.$/);
});

test('v1 rejection cases still reject through upgrade', () => {
  const bad = (patch) => ({ ...clone(V1), ...patch });
  assert.throws(() => L.upgrade(bad({ transactions: [{ id: 'x', date: 'nope', type: 'expense', amount: 1 }] })), /transaction/);
  assert.throws(() => L.upgrade(bad({ accounts: [] })), /no accounts/);
  assert.throws(() => L.upgrade(bad({ categories: V1.categories.filter((c) => c.kind === 'expense') })), /no income categories/);
  assert.throws(() => L.upgrade(bad({ recurring: undefined })), /missing/);
  assert.throws(() => L.upgrade(bad({ reminders: 'x' })), /reminders/);
  assert.throws(() => L.upgrade(bad({ transactions: [{ ...V1.transactions[0], type: 'save', goalId: 'g' }] })), /transaction/, 'v1 has no save type');
});

test('a v1 backup without a reminders key imports', () => {
  const root = L.upgrade(clone(V1_MINIMAL), { today: TODAY });
  const b = root.budgets[0];
  assert.deepEqual(b.reminders, []);
  assert.equal(b.transactions.length, 2);
  assert.equal(byName(b, 'Groceries').emoji, '🛒');
  assert.equal(root.lastBackup, '2026-11-28');
});

test('migrated budget gives the same monthly summaries, history and split as v1', () => {
  const b = L.upgrade(clone(V1), { today: TODAY }).budgets[0];
  assert.equal(b.transactions.length, EXPECTED.transactionCount);
  for (const [key, exp] of Object.entries(EXPECTED.summaries)) {
    const s = L.periodSummary(b, key);
    const got = {
      income: s.income,
      expense: s.expense,
      balance: s.balance,
      totalBudget: s.totalBudget,
      byCategory: s.byCategory.map((r) => ({ categoryId: r.category.id, spent: r.spent, budget: r.budget, remaining: r.remaining })),
    };
    assert.deepEqual(got, exp, `summary ${key}`);
  }
  assert.deepEqual(L.history(b, '2027-01', 6), EXPECTED.history);
  for (const [key, exp] of Object.entries(EXPECTED.allocations)) {
    const a = L.allocate(b, key);
    const got = {
      income: a.income,
      remainder: a.remainder,
      shareTotal: a.shareTotal,
      sharesValid: a.sharesValid,
      unallocated: a.unallocated,
      shortfall: a.shortfall,
      unassignedSpent: a.unassignedSpent,
      rows: a.rows.map((r) => ({
        accountId: r.account.id, need: r.need, extra: r.extra, coveredNeed: r.coveredNeed, coveredExtra: r.coveredExtra,
        fromRemainder: r.fromRemainder, allocated: r.allocated, short: r.short, left: r.left, spent: r.spent,
      })),
    };
    assert.deepEqual(got, exp, `allocate ${key}`);
  }
});

test('loadRoot migrates the v1 key once, writes the v2 key and leaves v1 untouched', () => {
  const storage = memoryStorage([[L.LEGACY_V1_KEY, V1_RAW]]);
  const { root, problem } = L.loadRoot(storage, { today: TODAY });
  assert.equal(problem, null);
  assert.deepEqual(root, L.upgrade(clone(V1), { today: TODAY }));
  assert.equal(storage.getItem(L.LEGACY_V1_KEY), V1_RAW, 'v1 raw unchanged');
  assert.deepEqual(JSON.parse(storage.getItem(L.STORAGE_KEY)), root, 'v2 key written');
  assert.equal(L.STORAGE_KEY, 'budget-app');
  assert.equal(L.LEGACY_V1_KEY, 'budget-app-v1');
});

test('loadRoot reads only the v2 key once it exists', () => {
  const storage = memoryStorage([[L.LEGACY_V1_KEY, V1_RAW]]);
  const first = L.loadRoot(storage, { today: TODAY }).root;
  // An old v1 tab keeps writing to the v1 key after the migration: v2 ignores it.
  const changed = clone(V1);
  changed.transactions.push({ ...changed.transactions[0], id: 'late-v1-write' });
  storage.setItem(L.LEGACY_V1_KEY, JSON.stringify(changed));
  const second = L.loadRoot(storage, { today: TODAY }).root;
  assert.deepEqual(second, first);
  assert.equal(storage.getItem(L.LEGACY_V1_KEY), JSON.stringify(changed));
});

const corruptKeys = (storage) => [...storage.map.keys()].filter((k) => k.startsWith(`${L.STORAGE_KEY}-corrupt-`));

test('loadRoot keeps corrupt v2 data aside once, starts empty and reports it', () => {
  const storage = memoryStorage([[L.STORAGE_KEY, '{not json']]);
  const first = L.loadRoot(storage, { today: TODAY });
  assert.deepEqual(first.root, L.freshRoot(), 'starts with no budgets (the wizard runs)');
  const aside = corruptKeys(storage);
  assert.equal(aside.length, 1);
  assert.equal(storage.getItem(aside[0]), '{not json');
  assert.deepEqual(first.problem, { kind: 'set-aside', key: aside[0] });
  assert.equal(storage.getItem(L.STORAGE_KEY), null, 'the unreadable value is removed once copied');

  const second = L.loadRoot(storage, { today: TODAY });
  assert.equal(second.problem, null, 'reported only once');
  assert.deepEqual(second.root, first.root);
  assert.equal(corruptKeys(storage).length, 1, 'copied exactly once across two loads');
});

test('loadRoot does not migrate the frozen v1 key again once v2 data was set aside', () => {
  const storage = memoryStorage([
    [L.LEGACY_V1_KEY, V1_RAW],
    [L.STORAGE_KEY, '{not json'],
  ]);
  const first = L.loadRoot(storage, { today: TODAY });
  assert.equal(first.problem.kind, 'set-aside');
  assert.deepEqual(first.root.budgets, []);
  const second = L.loadRoot(storage, { today: TODAY });
  assert.equal(second.problem, null);
  assert.deepEqual(second.root.budgets, [], 'still fresh, like the first launch said');
  assert.equal(storage.getItem(L.LEGACY_V1_KEY), V1_RAW, 'v1 untouched');
  assert.equal(storage.getItem(L.STORAGE_KEY), null, 'nothing written');
});

test('loadRoot never overwrites unreadable v2 data it could not copy', () => {
  const storage = memoryStorage([[L.STORAGE_KEY, '{"version":2,"budgets":"half-written']]);
  storage.setItem = () => {
    throw new Error('QuotaExceededError');
  };
  for (let i = 0; i < 2; i++) {
    const { root, problem } = L.loadRoot(storage, { today: TODAY });
    assert.deepEqual(problem, { kind: 'unsaved', key: L.STORAGE_KEY });
    assert.deepEqual(root.budgets, []);
    assert.equal(storage.getItem(L.STORAGE_KEY), '{"version":2,"budgets":"half-written', 'v2 value untouched');
    assert.equal(corruptKeys(storage).length, 0);
  }
});

test('eraseUnreadable on a full phone: the frozen v1 copy does not come back on the next launch', () => {
  const storage = memoryStorage([
    [L.LEGACY_V1_KEY, V1_RAW],
    [L.STORAGE_KEY, '{"version":2,"budgets":"half-written'],
  ]);
  const setItem = storage.setItem;
  storage.setItem = () => {
    throw new Error('QuotaExceededError');
  };
  const first = L.loadRoot(storage, { today: TODAY });
  assert.deepEqual(first.problem, { kind: 'unsaved', key: L.STORAGE_KEY });
  storage.setItem = setItem; // erasing frees the space

  assert.equal(L.eraseUnreadable(storage, first.root, first.problem), false, 'no budgets yet, so nothing is saved');
  assert.equal(storage.getItem(L.STORAGE_KEY), null, 'unreadable value erased');
  const next = L.loadRoot(storage, { today: TODAY });
  assert.equal(next.problem, null);
  assert.deepEqual(next.root.budgets, [], 'starts fresh (the wizard runs), no migrated v1 budget');
  assert.equal(storage.getItem(L.STORAGE_KEY), null, 'nothing written');
});

test('eraseUnreadable saves a root that has budgets and then keeps the frozen v1 copy', () => {
  const storage = memoryStorage([
    [L.LEGACY_V1_KEY, V1_RAW],
    [L.STORAGE_KEY, '{broken'],
  ]);
  const root = rootOf(L.createBudget({ name: 'Home', today: TODAY }));
  assert.equal(L.eraseUnreadable(storage, root, { kind: 'unsaved', key: L.STORAGE_KEY }), true);
  assert.deepEqual(JSON.parse(storage.getItem(L.STORAGE_KEY)), root);
  assert.equal(storage.getItem(L.LEGACY_V1_KEY), V1_RAW);
});

test('a one-pot budget made from shares the user typed and then hid saves and loads back', () => {
  const typed = [
    { name: 'Main', share: Number('abc'), expense: true },
    { name: 'Card', share: 150 },
  ];
  const accounts = L.resetInvalidShares(typed);
  assert.equal(L.checkAccounts(accounts, false), null);
  const storage = memoryStorage();
  const root = rootOf(L.createBudget({ template: 'trip', split: false, accounts, today: TODAY }));
  assert.equal(L.saveRoot(storage, root), true);
  const back = L.loadRoot(storage, { today: TODAY });
  assert.equal(back.problem, null, 'not set aside as unreadable');
  assert.deepEqual(back.root, root);
  assert.deepEqual(back.root.budgets[0].accounts.map((a) => [a.name, a.share]), [['Main', 0], ['Card', 0]]);
});

test('loadRoot removes the unreadable v2 value once copied, even when the v2 key cannot be written', () => {
  const storage = memoryStorage([[L.STORAGE_KEY, '{not json']]);
  const setItem = storage.setItem;
  storage.setItem = (k, v) => {
    if (k === L.STORAGE_KEY) throw new Error('QuotaExceededError');
    setItem(k, v);
  };
  const { problem } = L.loadRoot(storage, { today: TODAY });
  assert.equal(problem.kind, 'set-aside');
  assert.equal(storage.getItem(L.STORAGE_KEY), null, 'no second copy on the next launch');
  assert.equal(storage.getItem(problem.key), '{not json');
});

test('loadRoot on a fresh install starts with no budgets and writes nothing (the wizard runs)', () => {
  const storage = memoryStorage();
  const { root, problem } = L.loadRoot(storage, { today: TODAY });
  assert.equal(problem, null);
  assert.deepEqual(root, { version: 2, activeBudgetId: null, budgets: [], lastBackup: null });
  assert.deepEqual(L.freshRoot(), root);
  assert.equal(L.activeBudget(root), null);
  assert.equal(storage.length, 0);
});

test('loadRoot ignores an unreadable v1 key without touching it', () => {
  const storage = memoryStorage([[L.LEGACY_V1_KEY, '{broken']]);
  const { root } = L.loadRoot(storage, { today: TODAY });
  assert.deepEqual(root.budgets, []);
  assert.equal(storage.getItem(L.LEGACY_V1_KEY), '{broken');
  assert.equal(storage.getItem(L.STORAGE_KEY), null);
});

test('loadRoot still returns the migrated data when the v2 write fails', () => {
  const storage = memoryStorage([[L.LEGACY_V1_KEY, V1_RAW]]);
  storage.setItem = () => {
    throw new Error('QuotaExceededError');
  };
  const { root, problem } = L.loadRoot(storage, { today: TODAY });
  assert.equal(problem, null);
  assert.equal(root.budgets[0].transactions.length, V1.transactions.length);
});

test('saveRoot writes the root under the v2 key', () => {
  const storage = memoryStorage();
  const root = rootOf(L.createBudget({ name: 'Home', today: TODAY }));
  assert.equal(L.saveRoot(storage, root), true);
  assert.deepEqual(JSON.parse(storage.getItem('budget-app')), root);
});

test('saveRoot never writes a root without budgets (a saved root always has one)', () => {
  const storage = memoryStorage();
  assert.equal(L.saveRoot(storage, L.freshRoot()), false);
  assert.equal(storage.length, 0);
});

test('restoring a v1 backup adds a "Household (restored)" budget and keeps the others', () => {
  const root = L.upgrade(clone(V1), { today: TODAY });
  const trip = L.createBudget({ name: 'Trip', today: TODAY });
  L.addBudget(root, trip);
  const before = clone(root.budgets);

  const res = L.restoreBackup(root, clone(V1_MINIMAL), { today: TODAY });
  assert.equal(res.kind, 'v1');
  assert.equal(res.root.budgets.length, before.length + 1);
  assert.deepEqual(res.root.budgets.slice(0, before.length), before, 'existing budgets unchanged');
  assert.deepEqual(root.budgets, before, 'input root not mutated');
  const added = res.root.budgets.at(-1);
  assert.equal(added, res.budget);
  assert.equal(added.name, 'Household (restored)');
  assert.equal(res.root.activeBudgetId, added.id);
  assert.ok(!before.some((b) => b.id === added.id), 'new budget id');
  assert.deepEqual(ids(added.transactions), ['t1', 't2'], 'v1 record ids kept');

  const again = L.restoreBackup(res.root, clone(V1_MINIMAL), { today: TODAY });
  assert.equal(again.root.budgets.length, before.length + 2, 'restoring twice gives two budgets');
  assert.notEqual(again.budget.id, added.id);
});

test('restoring a v1 backup into an empty root makes it the only budget, named Household', () => {
  const empty = { version: 2, activeBudgetId: null, budgets: [], lastBackup: null };
  const res = L.restoreBackup(empty, clone(V1_MINIMAL), { today: TODAY });
  assert.deepEqual(res.root.budgets.map((b) => b.name), ['Household']);
  assert.equal(res.root.activeBudgetId, res.budget.id);
});

test('restoring a v2 backup replaces everything', () => {
  const root = L.freshRoot({ today: TODAY });
  const file = L.upgrade(clone(V1), { today: TODAY });
  L.addBudget(file, L.createBudget({ name: 'Trip', today: TODAY }));
  const res = L.restoreBackup(root, JSON.parse(L.exportRoot(file)), { today: TODAY });
  assert.equal(res.kind, 'v2');
  assert.deepEqual(res.root, file);
});

test('createBudget builds a Household budget from the template', () => {
  const b = L.createBudget({ name: 'Trip', today: TODAY });
  assert.equal(b.name, 'Trip');
  assert.equal(b.createdOn, TODAY);
  assert.deepEqual(b.settings, { accent: 'ocean', startDay: 1, split: true, rule: { need: 50, want: 30, saving: 20, combined: false }, rings: null });
  assert.deepEqual(b.accounts.map((a) => [a.name, a.share, a.extra]), [['Credit', 0, 0], ['Debit', 0, 0], ['Savings', 100, 0]]);
  const debit = b.accounts[1];
  assert.ok(L.categoriesOfKind(b, 'expense').every((c) => c.accountId === debit.id && c.emoji && c.tag && c.color));
  assert.ok(L.categoriesOfKind(b, 'income').every((c) => c.accountId === null && c.tag === null && c.emoji));
  assert.deepEqual(L.categoriesOfKind(b, 'income').map((c) => c.name), ['Salary', 'Other Income']);
  assert.equal(byName(b, 'Eating Out').tag, 'want');
  assert.deepEqual([b.transactions, b.recurring, b.reminders, b.goals, b.wishlist], [[], [], [], [], []]);
  const other = L.createBudget({ name: 'Trip', today: TODAY });
  assert.notEqual(other.id, b.id);
  assert.notEqual(other.accounts[0].id, b.accounts[0].id);
  assert.deepEqual(L.normaliseBudget(clone(b)), b, 'already normalised');
});

test('createBudget accepts a start day and split setting', () => {
  const b = L.createBudget({ name: 'Side', startDay: 25, split: false, today: TODAY });
  assert.equal(b.settings.startDay, 25);
  assert.equal(b.settings.split, false);
});

test('addBudget makes the new budget active; deleteBudget refuses the last and re-points the active one', () => {
  const root = L.freshRoot({ today: TODAY });
  const home = L.createBudget({ name: 'Home', today: TODAY });
  L.addBudget(root, home);
  assert.equal(root.activeBudgetId, home.id, 'the first budget becomes active');
  assert.equal(L.deleteBudget(root, home.id).ok, false);
  assert.equal(root.budgets.length, 1);

  const trip = L.createBudget({ name: 'Trip', today: TODAY });
  L.addBudget(root, trip);
  assert.equal(root.activeBudgetId, trip.id);
  assert.equal(L.activeBudget(root), trip);

  assert.equal(L.deleteBudget(root, trip.id).ok, true);
  assert.equal(root.activeBudgetId, home.id);
  assert.deepEqual(root.budgets, [home]);

  const side = L.createBudget({ name: 'Side', today: TODAY });
  L.addBudget(root, side);
  root.activeBudgetId = home.id;
  L.deleteBudget(root, side.id);
  assert.equal(root.activeBudgetId, home.id, 'deleting another budget keeps the active one');
  assert.equal(L.deleteBudget(root, 'missing').ok, false);
});

test('validateRoot repairs a dangling activeBudgetId and fills defaults for optional fields', () => {
  const root = L.upgrade(clone(V1), { today: TODAY });
  const raw = clone(root);
  raw.activeBudgetId = 'gone';
  const b = raw.budgets[0];
  delete b.settings;
  delete b.goals;
  delete b.wishlist;
  delete b.dismissedUnspent;
  delete b.categories[0].emoji;
  delete b.categories[0].tag;
  delete b.categories[0].color;
  delete b.transactions[0].goalId;
  delete b.recurring[0].subscription;
  delete b.accounts[0].credit;
  const fixed = L.validateRoot(raw, { today: TODAY });
  assert.equal(fixed.activeBudgetId, root.budgets[0].id);
  assert.deepEqual(fixed, root, 'defaults restore the same values');
});

test('validateRoot keeps valid settings and replaces invalid ones with defaults', () => {
  const root = L.upgrade(clone(V1), { today: TODAY });
  const raw = clone(root);
  raw.budgets[0].settings = { accent: 'teal', startDay: 25, split: false, rule: { need: 80, want: 0, saving: 20, combined: true }, rings: [{ kind: 'category', id: 'c1' }] };
  assert.deepEqual(L.validateRoot(clone(raw)).budgets[0].settings, raw.budgets[0].settings);
  raw.budgets[0].settings = { accent: 'neon', startDay: 40, split: 'yes', rule: { need: 50, want: 50, saving: 50, combined: false } };
  assert.deepEqual(L.validateRoot(clone(raw)).budgets[0].settings, { accent: 'ocean', startDay: 1, split: true, rule: { need: 50, want: 30, saving: 20, combined: false }, rings: null });
});

test('validateRoot accepts save/withdraw with a goal and rejects broken budgets', () => {
  const root = L.upgrade(clone(V1), { today: TODAY });
  const withTx = (t) => {
    const r = clone(root);
    r.budgets[0].transactions.push({ id: 'n', date: '2026-12-01', amount: 100, categoryId: null, accountId: null, note: '', ...t });
    return r;
  };
  assert.doesNotThrow(() => L.validateRoot(withTx({ type: 'save', goalId: 'g1' })));
  assert.doesNotThrow(() => L.validateRoot(withTx({ type: 'withdraw', goalId: 'g1' })));
  assert.throws(() => L.validateRoot(withTx({ type: 'save', goalId: null })), /transaction/);
  assert.throws(() => L.validateRoot(withTx({ type: 'refund' })), /transaction/);
  assert.throws(() => L.validateRoot({ ...clone(root), budgets: [] }), /no budgets/);
  const noExpense = clone(root);
  noExpense.budgets[0].categories = noExpense.budgets[0].categories.filter((c) => c.kind === 'income');
  assert.throws(() => L.validateRoot(noExpense), /no expense categories/);
  const dup = clone(root);
  dup.budgets.push(clone(dup.budgets[0]));
  assert.throws(() => L.validateRoot(dup), /duplicate/);
  const noName = clone(root);
  delete noName.budgets[0].name;
  assert.throws(() => L.validateRoot(noName), /invalid budget/);
});

test('eraseAllKeys removes every budget-app key and nothing else', () => {
  const storage = memoryStorage([
    ['budget-app', '{}'],
    ['budget-app-v1', '{}'],
    ['budget-app-corrupt-123', 'x'],
    ['other-app', 'keep'],
    // Other apps on the same GitHub Pages origin:
    ['budget-apple-store', 'keep'],
    ['budget-app-v3-other', 'keep'],
  ]);
  L.eraseAllKeys(storage);
  assert.deepEqual([...storage.map.keys()], ['other-app', 'budget-apple-store', 'budget-app-v3-other']);
});

test('exportRoot writes the whole root as JSON', () => {
  const root = L.upgrade(clone(V1), { today: TODAY });
  assert.deepEqual(JSON.parse(L.exportRoot(root)), root);
});

// ---------- Credit accounts, card payments and draws, Left to spend rings ----------

const CARD = { openingBalance: 1523456, openingDate: '2026-12-01', limit: 2000000, rateBps: 2075, payment: 150000 };

// The migrated fixture with the given change applied to its budget (on a copy).
function withBudget(change) {
  const r = clone(L.upgrade(clone(V1), { today: TODAY }));
  change(r.budgets[0]);
  return r;
}

test('accounts are not credit accounts by default (v1 migration, old v2 roots, new budgets)', () => {
  const migrated = L.upgrade(clone(V1), { today: TODAY }).budgets[0];
  assert.ok(migrated.accounts.every((a) => a.credit === null));
  assert.equal(migrated.settings.rings, null);
  assert.ok(L.createBudget({ name: 'New', today: TODAY }).accounts.every((a) => a.credit === null));
  assert.equal(L.createBudget({ name: 'New', today: TODAY }).settings.rings, null);
});

test('a v2 root saved before credit and rings existed loads with the defaults', () => {
  const old = withBudget((b) => {
    for (const a of b.accounts) delete a.credit;
    delete b.settings.rings;
  });
  assert.ok(!('credit' in old.budgets[0].accounts[0]) && !('rings' in old.budgets[0].settings));
  const loaded = L.upgrade(clone(old), { today: TODAY });
  assert.deepEqual(loaded, L.upgrade(clone(V1), { today: TODAY }));
});

test('a valid credit setup is kept, with unknown keys dropped', () => {
  const r = withBudget((b) => (b.accounts[0].credit = { ...CARD, balance: 99, note: 'x' }));
  const acc = L.validateRoot(r).budgets[0].accounts[0];
  assert.deepEqual(acc.credit, CARD);
  const off = withBudget((b) => (b.accounts[0].credit = null));
  assert.equal(L.validateRoot(off).budgets[0].accounts[0].credit, null);
});

test('an invalid credit setup refuses the backup', () => {
  const bad = [
    'yes',
    [],
    { ...CARD, openingBalance: -1 },
    { ...CARD, openingBalance: 1.5 },
    { ...CARD, openingDate: '1 Dec 2026' },
    { ...CARD, openingDate: undefined },
    { ...CARD, limit: -100 },
    { ...CARD, rateBps: 10001 },
    { ...CARD, rateBps: 20.75 },
    { ...CARD, payment: '1500' },
  ];
  for (const credit of bad) {
    assert.throws(() => L.validateRoot(withBudget((b) => (b.accounts[0].credit = credit))), /invalid account/, JSON.stringify(credit));
  }
  const edge = { ...CARD, limit: 0, rateBps: 10000, payment: 0, openingBalance: 0 };
  assert.doesNotThrow(() => L.validateRoot(withBudget((b) => (b.accounts[0].credit = edge))));
});

test('card payments and draws are accepted with an account and normalised; without an account they are refused', () => {
  const withTx = (t) => withBudget((b) => b.transactions.push({ id: 'n', date: '2026-12-10', amount: 150000, categoryId: null, goalId: null, note: '', ...t }));
  const card = clone(V1).accounts[0].id;
  const debit = clone(V1).accounts[1].id;
  const last = (r) => L.validateRoot(r).budgets[0].transactions.at(-1);
  assert.equal(last(withTx({ type: 'pay', accountId: card, transferAccountId: debit })).transferAccountId, debit);
  assert.equal(last(withTx({ type: 'draw', accountId: card })).transferAccountId, null, 'missing: not tracked');
  assert.equal(last(withTx({ type: 'pay', accountId: card, transferAccountId: '' })).transferAccountId, null, 'empty: not tracked');
  assert.equal(last(withTx({ type: 'pay', accountId: card, transferAccountId: 7 })).transferAccountId, null);
  assert.throws(() => L.validateRoot(withTx({ type: 'pay', accountId: null })), /transaction/);
  assert.throws(() => L.validateRoot(withTx({ type: 'draw', accountId: '' })), /transaction/);
  assert.throws(() => L.validateRoot(withTx({ type: 'pay' })), /transaction/);
  const expense = L.validateRoot(withBudget(() => {})).budgets[0].transactions[0];
  assert.equal('transferAccountId' in expense, false, 'income and expenses do not get the field');
});

test('card payments and draws never carry a category or a goal', () => {
  const card = clone(V1).accounts[0].id;
  const cat = clone(V1).categories[0].id;
  const r = withBudget((b) =>
    b.transactions.push(
      { id: 'p', date: '2026-12-10', type: 'pay', amount: 100, accountId: card, categoryId: cat, goalId: 'g1', note: '' },
      { id: 'd', date: '2026-12-11', type: 'draw', amount: 100, accountId: card, note: '' },
    ),
  );
  const moves = L.validateRoot(r).budgets[0].transactions.filter((t) => t.type === 'pay' || t.type === 'draw');
  assert.deepEqual(
    moves.map((t) => [t.id, t.categoryId, t.goalId]),
    [
      ['p', null, null],
      ['d', null, null],
    ],
  );
  const save = L.validateRoot(withBudget((b) => b.transactions.push({ id: 's', date: '2026-12-12', type: 'save', amount: 100, categoryId: null, accountId: null, goalId: 'g1', note: '' })));
  assert.equal(save.budgets[0].transactions.at(-1).goalId, 'g1', 'goal money keeps its goal');
});

test('settings.rings is normalised leniently', () => {
  const rings = (value) => L.validateRoot(withBudget((b) => (b.settings.rings = value))).budgets[0].settings.rings;
  assert.equal(rings(undefined), null);
  assert.equal(rings('all'), null);
  assert.equal(rings({ kind: 'category', id: 'c1' }), null);
  assert.deepEqual(rings([]), [], 'an empty pick list is kept');
  assert.deepEqual(
    rings([
      { kind: 'category', id: 'c1', extra: true },
      { kind: 'account', id: 'a1' },
      { kind: 'goal', id: 'g1' },
      { kind: 'category', id: '' },
      { kind: 'category', id: 5 },
      null,
      'c2',
      { kind: 'category', id: 'c1' },
      { kind: 'account', id: 'c1' },
    ]),
    [
      { kind: 'category', id: 'c1' },
      { kind: 'account', id: 'a1' },
      { kind: 'account', id: 'c1' },
    ],
  );
});

test('upgrade is idempotent with credit accounts, card moves and rings present', () => {
  const r = withBudget((b) => {
    b.accounts[0].credit = { ...CARD };
    b.transactions.push(
      { id: 'p', date: '2026-12-10', type: 'pay', amount: 150000, accountId: b.accounts[0].id, transferAccountId: b.accounts[1].id, categoryId: null, goalId: null, note: '' },
      { id: 'd', date: '2026-12-12', type: 'draw', amount: 80000, accountId: b.accounts[0].id, transferAccountId: null, categoryId: null, goalId: null, note: 'ATM' },
    );
    b.settings.rings = [{ kind: 'category', id: b.categories[0].id }, { kind: 'account', id: b.accounts[1].id }];
  });
  const once = L.upgrade(JSON.parse(L.exportRoot(r)), { today: TODAY });
  assert.deepEqual(once, r);
  assert.deepEqual(L.upgrade(clone(once), { today: TODAY }), once);
  const storage = memoryStorage();
  L.saveRoot(storage, once);
  assert.deepEqual(L.loadRoot(storage, { today: TODAY }), { root: once, problem: null });
});
