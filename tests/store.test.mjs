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
  assert.equal(root.version, 4);
  assert.equal(root.budgets.length, 1);
  const b = root.budgets[0];
  assert.equal(root.activeBudgetId, b.id);
  assert.equal(b.name, 'Household');
  assert.deepEqual(b.settings, { accent: 'ocean', startDay: 1, split: true, rule: { need: 50, want: 30, saving: 20, combined: false }, rings: null, periodStarts: {} });
  assert.equal(b.createdOn, '2026-10-01', 'earliest date in the v1 data');
  assert.equal(b.dismissedUnspent, null);
  assert.deepEqual(ids(b.accounts), ids(V1.accounts));
  assert.deepEqual(ids(b.categories), ids(V1.categories));
  assert.deepEqual(ids(b.transactions), ids(V1.transactions));
  assert.deepEqual(ids(b.recurring), ids(V1.recurring));
  assert.deepEqual(ids(b.reminders), ids(V1.reminders));
  assert.deepEqual(b.accounts, V1.accounts.map((a) => ({ ...a, opening: null, credit: null })), 'accounts unchanged, no balance set, not credit accounts');
  // Income gets the default "Paid into" account: Debit pays the most expense categories (6 of 11).
  const debit = V1.accounts.find((a) => a.name === 'Debit').id;
  for (const [i, t] of b.transactions.entries()) {
    const old = V1.transactions[i];
    const accountId = old.type === 'income' ? debit : old.accountId;
    assert.deepEqual(t, { ...old, accountId, goalId: null }, `transaction ${old.id} keeps its fields`);
  }
  assert.ok(L.categoriesOfKind(b, 'income').every((c) => c.accountId === debit), 'income categories are paid into Debit');
  for (const c of L.categoriesOfKind(b, 'expense')) assert.equal(c.accountId, V1.categories.find((x) => x.id === c.id).accountId, 'expense categories unchanged');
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
  assert.throws(() => L.upgrade({ ...clone(V1), version: 5 }), /^Error: This backup is from a newer version of the app\.$/);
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
  assert.deepEqual(root, { version: 4, activeBudgetId: null, budgets: [], lastBackup: null });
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

// ---------- A set-aside copy that reads now (e.g. v3 data an older cached app could not read) ----------

const copyKey = (ms) => `${L.STORAGE_KEY}-corrupt-${ms}`;
const NOON_20_DEC = new Date(2026, 11, 20, 12, 0).getTime(); // local time, like Date.now() in the app

test('loadRoot offers a set-aside copy that reads now, without restoring or removing it', () => {
  const saved = rootOf(L.createBudget({ name: 'Home', today: TODAY }));
  const raw = JSON.stringify(saved);
  const storage = memoryStorage([[copyKey(NOON_20_DEC), raw]]);
  for (let i = 0; i < 2; i++) {
    const { root, problem } = L.loadRoot(storage, { today: TODAY });
    assert.deepEqual(root, L.freshRoot(), 'not restored silently: the wizard runs with the offer');
    assert.deepEqual(problem, { kind: 'recoverable', key: copyKey(NOON_20_DEC), date: '2026-12-20' });
    assert.equal(storage.getItem(L.STORAGE_KEY), null, 'nothing written');
    assert.equal(storage.getItem(copyKey(NOON_20_DEC)), raw, 'the copy is kept');
  }
  const back = L.recoverableRoot(storage, { kind: 'recoverable', key: copyKey(NOON_20_DEC) }, { today: TODAY });
  assert.deepEqual(back, L.upgrade(JSON.parse(raw), { today: TODAY }));
  assert.equal(storage.getItem(copyKey(NOON_20_DEC)), raw, 'reading it for a restore keeps the copy');
});

test('loadRoot offers the copy when the storage key is empty, and a v2 copy too', () => {
  const storage = memoryStorage([
    [L.STORAGE_KEY, ''],
    [copyKey(NOON_20_DEC), JSON.stringify(v2Root())],
  ]);
  const { root, problem } = L.loadRoot(storage, { today: TODAY });
  assert.deepEqual(root.budgets, []);
  assert.equal(problem.kind, 'recoverable');
  assert.deepEqual(L.recoverableRoot(storage, problem, { today: TODAY }), L.upgrade(v2Root(), { today: TODAY }));
});

test('loadRoot does not offer a set-aside copy that still cannot be read', () => {
  for (const raw of ['{not json', JSON.stringify({ version: 5, budgets: [] }), '{"version":3,"budgets":"half']) {
    const storage = memoryStorage([[copyKey(NOON_20_DEC), raw]]);
    const { root, problem } = L.loadRoot(storage, { today: TODAY });
    assert.equal(problem, null, raw);
    assert.deepEqual(root, L.freshRoot());
    assert.equal(storage.getItem(copyKey(NOON_20_DEC)), raw, 'never deleted');
  }
});

test('loadRoot tries only the newest set-aside copy (by its time stamp)', () => {
  const older = JSON.stringify(rootOf(L.createBudget({ name: 'Old', today: TODAY })));
  const newer = JSON.stringify(rootOf(L.createBudget({ name: 'New', today: TODAY })));
  // 1000 is newer than 999 although it sorts first as text.
  const both = memoryStorage([
    [copyKey(999), older],
    [copyKey(1000), newer],
  ]);
  const { problem } = L.loadRoot(both, { today: TODAY });
  assert.equal(problem.key, copyKey(1000));
  assert.equal(L.recoverableRoot(both, problem, { today: TODAY }).budgets[0].name, 'New');
  // The newest copy is unreadable: nothing is offered (an older copy is not tried).
  const newestBroken = memoryStorage([
    [copyKey(999), older],
    [copyKey(1000), '{not json'],
  ]);
  assert.equal(L.loadRoot(newestBroken, { today: TODAY }).problem, null);
});

test('loadRoot never overwrites an existing storage key with a set-aside copy', () => {
  const current = rootOf(L.createBudget({ name: 'Current', today: TODAY }));
  const copy = JSON.stringify(rootOf(L.createBudget({ name: 'Copy', today: TODAY })));
  const storage = memoryStorage([
    [L.STORAGE_KEY, JSON.stringify(current)],
    [copyKey(NOON_20_DEC), copy],
  ]);
  const { root, problem } = L.loadRoot(storage, { today: TODAY });
  assert.equal(problem, null, 'readable data: no offer');
  assert.deepEqual(root, current);
  assert.equal(storage.getItem(L.STORAGE_KEY), JSON.stringify(current), 'untouched');
  assert.equal(storage.getItem(copyKey(NOON_20_DEC)), copy);
  // Unreadable data under the key is set aside as before (it becomes the newest copy), never replaced.
  storage.setItem(L.STORAGE_KEY, '{broken');
  const next = L.loadRoot(storage, { today: TODAY });
  assert.equal(next.problem.kind, 'set-aside');
  assert.equal(storage.getItem(next.problem.key), '{broken');
  assert.equal(storage.getItem(copyKey(NOON_20_DEC)), copy, 'the older copy is kept');
});

test('stored dates must be real calendar dates', () => {
  const r = rootOf(L.createBudget({ name: 'Home', today: TODAY }));
  const b = r.budgets[0];
  b.transactions.push({ id: 'bad-date', date: '2026-02-30', type: 'expense', amount: 100, categoryId: b.categories[0].id, accountId: b.accounts[0].id, goalId: null, note: '' });
  assert.throws(() => L.validateRoot(clone(r)), /invalid transaction/);
  b.transactions[0].date = '2026-02-28';
  assert.equal(L.validateRoot(clone(r)).budgets[0].transactions.length, 1);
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
  const empty = { version: 4, activeBudgetId: null, budgets: [], lastBackup: null };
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
  assert.deepEqual(b.settings, { accent: 'ocean', startDay: 1, split: true, rule: { need: 50, want: 30, saving: 20, combined: false }, rings: null, periodStarts: {} });
  assert.deepEqual(b.accounts.map((a) => [a.name, a.share, a.extra, a.opening, a.credit]), [['Credit', 0, 0, null, null], ['Debit', 0, 0, null, null], ['Savings', 100, 0, null, null]]);
  const debit = b.accounts[1];
  assert.ok(L.categoriesOfKind(b, 'expense').every((c) => c.accountId === debit.id && c.emoji && c.tag && c.color));
  assert.ok(L.categoriesOfKind(b, 'income').every((c) => c.accountId === debit.id && c.tag === null && c.emoji), 'income is paid into the account that pays the expenses');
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
  delete b.accounts[1].opening;
  const fixed = L.validateRoot(raw, { today: TODAY });
  assert.equal(fixed.activeBudgetId, root.budgets[0].id);
  assert.deepEqual(fixed, root, 'defaults restore the same values');
});

test('validateRoot keeps valid settings and replaces invalid ones with defaults', () => {
  const root = L.upgrade(clone(V1), { today: TODAY });
  const raw = clone(root);
  raw.budgets[0].settings = { accent: 'teal', startDay: 25, split: false, rule: { need: 80, want: 0, saving: 20, combined: true }, rings: [{ kind: 'category', id: 'c1' }], periodStarts: { '2026-12': '2026-12-18' } };
  assert.deepEqual(L.validateRoot(clone(raw)).budgets[0].settings, raw.budgets[0].settings);
  raw.budgets[0].settings = { accent: 'neon', startDay: 40, split: 'yes', rule: { need: 50, want: 50, saving: 50, combined: false } };
  assert.deepEqual(L.validateRoot(clone(raw)).budgets[0].settings, { accent: 'ocean', startDay: 1, split: true, rule: { need: 50, want: 30, saving: 20, combined: false }, rings: null, periodStarts: {} });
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

// ---------- v3: account balances, moves, income accounts, rings, one-off period starts ----------

const OPENING = { balance: -1523456, date: '2026-12-01' };
const CREDIT = { limit: 2000000, rateBps: 2075, payment: 150000 };
const accId = (name) => V1.accounts.find((a) => a.name === name).id;
const catId = (name) => V1.categories.find((c) => c.name === name).id;

// The migrated fixture (v3) with the given change applied to its budget (on a copy).
function withBudget(change) {
  const r = clone(L.upgrade(clone(V1), { today: TODAY }));
  change(r.budgets[0]);
  return r;
}

// The v1 fixture as the v2 app saved it, with the given change applied to its budget.
function v2Root(change = () => {}) {
  const v1 = clone(V1);
  const budget = {
    id: 'household',
    name: 'Household',
    createdOn: '2026-10-01',
    settings: { accent: 'ocean', startDay: 1, split: true, rule: { need: 50, want: 30, saving: 20, combined: false } },
    dismissedUnspent: null,
    accounts: v1.accounts,
    categories: v1.categories,
    transactions: v1.transactions,
    recurring: v1.recurring,
    reminders: v1.reminders,
    goals: [],
    wishlist: [],
  };
  change(budget);
  return { version: 2, activeBudgetId: 'household', budgets: [budget], lastBackup: '2026-11-30' };
}

// What the v2 app showed as owed on a card (its formula), from a raw v2 budget.
function v2Owed(b, cardId, today) {
  const { openingBalance, openingDate } = b.accounts.find((a) => a.id === cardId).credit;
  let owed = openingBalance;
  for (const t of b.transactions) {
    if (t.accountId !== cardId || t.date <= openingDate || t.date > today) continue;
    if (t.type === 'expense' || t.type === 'draw') owed += t.amount;
    else if (t.type === 'pay') owed -= t.amount;
  }
  return owed;
}

test('accounts have no balance and are not credit accounts by default (v1 migration, new budgets)', () => {
  const migrated = L.upgrade(clone(V1), { today: TODAY }).budgets[0];
  assert.ok(migrated.accounts.every((a) => a.opening === null && a.credit === null));
  assert.equal(migrated.settings.rings, null);
  assert.deepEqual(migrated.settings.periodStarts, {});
  const fresh = L.createBudget({ name: 'New', today: TODAY });
  assert.ok(fresh.accounts.every((a) => a.opening === null && a.credit === null));
  assert.equal(fresh.settings.rings, null);
  assert.deepEqual(fresh.settings.periodStarts, {});
});

test('a v2 root without credit, card moves or rings migrates to the same v4 root as the v1 data', () => {
  const input = v2Root();
  const before = clone(input);
  const root = L.upgrade(input, { today: TODAY });
  assert.deepEqual(input, before, 'the v2 data is not mutated');
  assert.equal(root.version, 4);
  assert.deepEqual(root, L.upgrade(clone(V1), { today: TODAY }));
});

test('v2 -> v3: a credit setup becomes the opening balance (minus what was owed) and the card settings', () => {
  const r = v2Root((b) => {
    b.accounts[0].credit = { openingBalance: 1523456, openingDate: '2026-12-01', ...CREDIT };
    b.accounts[2].credit = { openingBalance: 0, openingDate: '2026-12-05', limit: 0, rateBps: 0, payment: 0 };
  });
  const [card, debit, zero] = L.upgrade(r, { today: TODAY }).budgets[0].accounts;
  assert.deepEqual([card.opening, card.credit], [OPENING, CREDIT]);
  assert.deepEqual([debit.opening, debit.credit], [null, null]);
  assert.deepEqual([zero.opening, zero.credit], [{ balance: 0, date: '2026-12-05' }, { limit: 0, rateBps: 0, payment: 0 }]);
  assert.ok(Object.is(zero.opening.balance, 0), 'nothing owed is 0, never -0');
});

test('v2 -> v3: each card payment and draw becomes one move with the same id, date, amount and note', () => {
  const card = accId('Credit');
  const debit = accId('Debit');
  const r = v2Root((b) => {
    b.accounts[0].credit = { openingBalance: 500000, openingDate: '2026-12-01', limit: 0, rateBps: 0, payment: 0 };
    b.transactions.push(
      { id: 'p1', date: '2026-12-10', type: 'pay', amount: 150000, accountId: card, transferAccountId: debit, categoryId: null, goalId: null, note: 'Debit order' },
      { id: 'p2', date: '2026-12-11', type: 'pay', amount: 5000, accountId: card, transferAccountId: null, categoryId: null, goalId: null, note: 'Cashback', recurringId: 'r9' },
      { id: 'd1', date: '2026-12-12', type: 'draw', amount: 80000, accountId: card, transferAccountId: debit, categoryId: null, goalId: null, note: 'ATM' },
      { id: 'd2', date: '2026-12-13', type: 'draw', amount: 1000, accountId: card, note: '' },
      { id: 'd3', date: '2026-12-14', type: 'draw', amount: 2000, accountId: card, transferAccountId: card, categoryId: 'x', goalId: 'g', note: '' },
    );
  });
  const raw = clone(r.budgets[0]);
  const b = L.upgrade(r, { today: TODAY }).budgets[0];
  const move = (id, date, amount, fromAccountId, toAccountId, note, extra = {}) => ({ id, date, type: 'move', amount, fromAccountId, toAccountId, categoryId: null, accountId: null, goalId: null, note, ...extra });
  assert.deepEqual(
    b.transactions.filter((t) => t.type === 'move'),
    [
      move('p1', '2026-12-10', 150000, debit, card, 'Debit order'),
      move('p2', '2026-12-11', 5000, null, card, 'Cashback', { recurringId: 'r9' }),
      move('d1', '2026-12-12', 80000, card, debit, 'ATM'),
      move('d2', '2026-12-13', 1000, card, null, ''),
      move('d3', '2026-12-14', 2000, card, null, '', {}), // the other side was the card itself: not tracked
    ],
  );
  assert.equal(b.transactions.length, raw.transactions.length, 'one move per payment or draw');
  assert.ok(b.transactions.every((t) => !('transferAccountId' in t) && t.type !== 'pay' && t.type !== 'draw'));
  for (const day of ['2026-12-01', '2026-12-10', '2026-12-12', TODAY]) {
    assert.equal(L.creditSummary(b, b.accounts[0], day).balance, v2Owed(raw, card, day), `owed on ${day} unchanged`);
  }
});

test('v2 -> v3: income without an account gets its category account, else the default (Debit for the fixture)', () => {
  const debit = accId('Debit');
  const savings = accId('Savings');
  const r = v2Root((b) => {
    b.categories.find((c) => c.name === 'Other Income').accountId = savings;
    b.recurring.push(
      { id: 'ri', type: 'income', amount: 2500000, categoryId: catId('Salary'), accountId: null, note: 'Salary', day: 25, startMonth: '2026-10', generated: [] },
      { id: 'ro', type: 'income', amount: 1000, categoryId: catId('Other Income'), note: 'Interest', day: 1, startMonth: '2026-10', generated: [] },
    );
    b.transactions.push({ id: 'ix', date: '2026-12-05', type: 'income', amount: 700, categoryId: catId('Salary'), accountId: savings, note: '' });
  });
  const b = L.upgrade(r, { today: TODAY }).budgets[0];
  const cat = (name) => b.categories.find((c) => c.name === name);
  assert.equal(cat('Salary').accountId, debit, 'income category without an account: the default');
  assert.equal(cat('Other Income').accountId, savings, 'an income category with an account keeps it');
  const tx = (id) => b.transactions.find((t) => t.id === id);
  assert.equal(tx('mxx9lz914j8k1w').accountId, debit, 'October salary: its category account');
  assert.equal(tx('mxx9lz91ggmwbx').accountId, savings, 'Sold bike (Other Income): its category account');
  assert.equal(tx('ix').accountId, savings, 'income with an account keeps it');
  const rec = (id) => b.recurring.find((x) => x.id === id);
  assert.equal(rec('ri').accountId, debit);
  assert.equal(rec('ro').accountId, savings);
  assert.equal(rec('mxx9lz91tjbi36').accountId, accId('Credit'), 'recurring expenses unchanged');
  assert.ok(b.transactions.filter((t) => t.type === 'expense').every((t) => t.accountId === raw(t.id).accountId), 'expenses unchanged');
  function raw(id) {
    return r.budgets[0].transactions.find((t) => t.id === id);
  }
});

test('v2 -> v3: the default income account skips credit accounts', () => {
  // Debit pays 6 expense categories but is a card here: Credit (4) is next.
  const r = v2Root((b) => (b.accounts[1].credit = { openingBalance: 0, openingDate: '2026-12-01', limit: 0, rateBps: 0, payment: 0 }));
  const b = L.upgrade(r, { today: TODAY }).budgets[0];
  assert.ok(L.categoriesOfKind(b, 'income').every((c) => c.accountId === accId('Credit')));
});

test('v2 -> v3: account Left to spend picks are dropped and there are no one-off period starts', () => {
  const r = v2Root((b) => (b.settings.rings = [{ kind: 'account', id: accId('Debit') }, { kind: 'category', id: catId('Fuel') }]));
  const s = L.upgrade(r, { today: TODAY }).budgets[0].settings;
  assert.deepEqual(s.rings, [{ kind: 'category', id: catId('Fuel') }]);
  assert.deepEqual(s.periodStarts, {});
});

test('budgetV2toV3 does not change its input', () => {
  const r = v2Root((b) => {
    b.accounts[0].credit = { openingBalance: 500000, openingDate: '2026-12-01', limit: 0, rateBps: 0, payment: 0 };
    b.transactions.push({ id: 'p1', date: '2026-12-10', type: 'pay', amount: 150000, accountId: accId('Credit'), transferAccountId: accId('Debit'), categoryId: null, goalId: null, note: '' });
  });
  const before = clone(r.budgets[0]);
  L.budgetV2toV3(r.budgets[0]);
  assert.deepEqual(r.budgets[0], before);
});

test('v2 roots are still read by the v2 rules', () => {
  const add = (t) => v2Root((b) => b.transactions.push({ id: 'n', date: '2026-12-10', amount: 100, categoryId: null, goalId: null, note: '', ...t }));
  assert.throws(() => L.upgrade(add({ type: 'pay', accountId: null })), /invalid transaction/, 'a v2 card payment needs its card');
  assert.throws(() => L.upgrade(add({ type: 'draw' })), /invalid transaction/);
  assert.throws(() => L.upgrade(add({ type: 'move', fromAccountId: accId('Debit'), toAccountId: null })), /invalid transaction/, 'v2 has no moves');
  const badCredit = v2Root((b) => (b.accounts[0].credit = { openingBalance: -1, openingDate: '2026-12-01', limit: 0, rateBps: 0, payment: 0 }));
  assert.throws(() => L.upgrade(badCredit), /invalid account/);
  assert.doesNotThrow(() => L.upgrade(add({ type: 'draw', accountId: accId('Credit'), transferAccountId: 7 })), 'a bad other side is not tracked');
});

test('a v3 balance and card setup are kept, with unknown keys dropped', () => {
  const r = withBudget((b) => {
    b.accounts[0].opening = { ...OPENING, note: 'x' };
    b.accounts[0].credit = { ...CREDIT, openingBalance: 99 };
    b.accounts[1].opening = { balance: 1234567, date: '2026-12-01' };
  });
  const [card, debit, savings] = L.validateRoot(r).budgets[0].accounts;
  assert.deepEqual([card.opening, card.credit], [OPENING, CREDIT]);
  assert.deepEqual([debit.opening, debit.credit], [{ balance: 1234567, date: '2026-12-01' }, null]);
  assert.deepEqual([savings.opening, savings.credit], [null, null]);
});

test('an invalid balance or card setup refuses a v3 backup', () => {
  const badOpening = ['yes', [], { balance: 1.5, date: '2026-12-01' }, { balance: '100', date: '2026-12-01' }, { balance: 100 }, { balance: 100, date: '1 Dec 2026' }];
  for (const opening of badOpening) {
    assert.throws(() => L.validateRoot(withBudget((b) => (b.accounts[0].opening = opening))), /invalid account/, JSON.stringify(opening));
  }
  const badCredit = ['yes', [], { ...CREDIT, limit: -100 }, { ...CREDIT, limit: undefined }, { ...CREDIT, rateBps: 10001 }, { ...CREDIT, rateBps: 20.75 }, { ...CREDIT, payment: '1500' }];
  for (const credit of badCredit) {
    assert.throws(() => L.validateRoot(withBudget((b) => (b.accounts[0].credit = credit))), /invalid account/, JSON.stringify(credit));
  }
  const edge = withBudget((b) => {
    b.accounts[0].opening = { balance: 0, date: '2026-12-01' };
    b.accounts[0].credit = { limit: 0, rateBps: 10000, payment: 0 };
    b.accounts[1].opening = { balance: -5, date: '2026-12-01' };
  });
  assert.doesNotThrow(() => L.validateRoot(edge));
});

test('v3 moves are checked strictly and never carry a category, account or goal', () => {
  const card = accId('Credit');
  const debit = accId('Debit');
  const withTx = (t) => withBudget((b) => b.transactions.push({ id: 'n', date: '2026-12-10', type: 'move', amount: 150000, categoryId: null, accountId: null, goalId: null, note: '', ...t }));
  const last = (r) => L.validateRoot(r).budgets[0].transactions.at(-1);
  assert.deepEqual(last(withTx({ fromAccountId: debit, toAccountId: card, categoryId: 'c', accountId: debit, goalId: 'g', transferAccountId: debit })), {
    id: 'n', date: '2026-12-10', type: 'move', amount: 150000, fromAccountId: debit, toAccountId: card, categoryId: null, accountId: null, goalId: null, note: '',
  });
  assert.deepEqual([last(withTx({ fromAccountId: null, toAccountId: card })).fromAccountId, last(withTx({ fromAccountId: debit, toAccountId: null })).toAccountId], [null, null], 'one side not tracked');
  assert.doesNotThrow(() => L.validateRoot(withTx({ fromAccountId: 'gone', toAccountId: card })), 'no referential check (like expenses)');
  const bad = [
    { fromAccountId: null, toAccountId: null },
    { fromAccountId: debit, toAccountId: debit },
    { toAccountId: card },
    { fromAccountId: '', toAccountId: card },
    { fromAccountId: 7, toAccountId: card },
  ];
  for (const sides of bad) assert.throws(() => L.validateRoot(withTx(sides)), /invalid transaction/, JSON.stringify(sides));
  const payment = withBudget((b) => b.transactions.push({ id: 'p', date: '2026-12-10', type: 'pay', amount: 100, accountId: card, transferAccountId: debit, categoryId: null, goalId: null, note: '' }));
  assert.throws(() => L.validateRoot(payment), /invalid transaction/, 'pay/draw exist only in v2 backups');
  const stray = withBudget((b) => (b.transactions[0].transferAccountId = debit));
  assert.equal('transferAccountId' in L.validateRoot(stray).budgets[0].transactions[0], false, 'no v3 entry carries transferAccountId');
  const save = L.validateRoot(withBudget((b) => b.transactions.push({ id: 's', date: '2026-12-12', type: 'save', amount: 100, categoryId: null, accountId: null, goalId: 'g1', note: '' })));
  assert.equal(save.budgets[0].transactions.at(-1).goalId, 'g1', 'goal money keeps its goal');
});

test('settings.rings is normalised leniently and keeps categories only', () => {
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
      { kind: 'category', id: 'c3' },
    ]),
    [
      { kind: 'category', id: 'c1' },
      { kind: 'category', id: 'c3' },
    ],
  );
  assert.deepEqual(rings([{ kind: 'account', id: 'a1' }]), [], 'only account picks: nothing picked');
});

test('settings.periodStarts is normalised leniently', () => {
  const starts = (value, startDay = 25) =>
    L.validateRoot(
      withBudget((b) => {
        b.settings.startDay = startDay;
        b.settings.periodStarts = value;
      }),
    ).budgets[0].settings.periodStarts;
  assert.deepEqual(starts(undefined), {});
  assert.deepEqual(starts('x'), {});
  const kept = starts({ '2027-01': '2027-01-20', '2026-12': '2026-12-18', bad: 'x', '2027-02': '2027-02-25' });
  assert.deepEqual(kept, { '2026-12': '2026-12-18', '2027-01': '2027-01-20' });
  assert.deepEqual(Object.keys(kept), ['2026-12', '2027-01']);
  assert.deepEqual(starts({ '2026-12': '2026-12-18' }, 1), {}, 'a start that does not fit the start day is dropped');
});

test('upgrade is idempotent and round-trips with balances, moves, income accounts, rings and one-off starts', () => {
  const r = withBudget((b) => {
    b.accounts[0].opening = { ...OPENING };
    b.accounts[0].credit = { ...CREDIT };
    b.accounts[1].opening = { balance: 1234567, date: '2026-12-01' };
    b.transactions.push(
      { id: 'm1', date: '2026-12-10', type: 'move', amount: 150000, fromAccountId: b.accounts[1].id, toAccountId: b.accounts[0].id, categoryId: null, accountId: null, goalId: null, note: '' },
      { id: 'm2', date: '2026-12-12', type: 'move', amount: 80000, fromAccountId: b.accounts[0].id, toAccountId: null, categoryId: null, accountId: null, goalId: null, note: 'ATM' },
    );
    b.settings.startDay = 25;
    b.settings.periodStarts = { '2026-12': '2026-12-18' };
    b.settings.rings = [{ kind: 'category', id: b.categories[0].id }];
  });
  const once = L.upgrade(JSON.parse(L.exportRoot(r)), { today: TODAY });
  assert.deepEqual(once, r);
  assert.deepEqual(L.upgrade(clone(once), { today: TODAY }), once);
  const storage = memoryStorage();
  L.saveRoot(storage, once);
  assert.deepEqual(L.loadRoot(storage, { today: TODAY }), { root: once, problem: null });
});

test('restoring a v2 backup migrates it to v4 and replaces everything', () => {
  const root = rootOf(L.createBudget({ name: 'Trip', today: TODAY }));
  const res = L.restoreBackup(root, v2Root(), { today: TODAY });
  assert.equal(res.kind, 'v2', 'v2 and v3 backups both replace everything');
  assert.equal(res.root.version, 4);
  assert.deepEqual(res.root, L.upgrade(v2Root(), { today: TODAY }));
});

test('loadRoot upgrades v2 data under the storage key in place; the next save writes v4', () => {
  const raw = JSON.stringify(v2Root());
  const storage = memoryStorage([[L.STORAGE_KEY, raw]]);
  const { root, problem } = L.loadRoot(storage, { today: TODAY });
  assert.equal(problem, null, 'not set aside');
  assert.deepEqual(root, L.upgrade(v2Root(), { today: TODAY }));
  assert.equal(storage.getItem(L.STORAGE_KEY), raw, 'nothing written on load');
  L.saveRoot(storage, root);
  assert.equal(JSON.parse(storage.getItem(L.STORAGE_KEY)).version, 4);
});

// ---------- v4: split expenses (v3 plus optional expense parts) ----------

// A split expense of R300 on the migrated fixture: Groceries R100 and Fuel R200, paid from Debit.
const splitTx = (extra = {}) => ({
  id: 'sp',
  date: '2026-12-10',
  type: 'expense',
  amount: 30000,
  categoryId: null,
  parts: [
    { categoryId: catId('Groceries'), amount: 10000 },
    { categoryId: catId('Fuel'), amount: 20000 },
  ],
  accountId: accId('Debit'),
  goalId: null,
  note: 'Checkers',
  ...extra,
});

test('a v3 root upgrades to v4 with the same budgets', () => {
  const v4 = withBudget(() => {});
  const v3 = { ...clone(v4), version: 3 };
  const root = L.upgrade(clone(v3), { today: TODAY });
  assert.equal(root.version, 4);
  assert.deepEqual(root.budgets, v3.budgets);
  assert.deepEqual(L.validateRoot(clone(v3), { today: TODAY }), root, 'validateRoot reads v3 and v4');
  assert.deepEqual(L.upgrade(clone(root), { today: TODAY }), root);
});

test('a split expense round-trips: parts kept as fresh { categoryId, amount }, upgrade idempotent, save and load', () => {
  const r = withBudget((b) => b.transactions.push(splitTx({ parts: [{ categoryId: catId('Groceries'), amount: 10000, extra: true }, { categoryId: catId('Fuel'), amount: 20000 }] })));
  const once = L.upgrade(JSON.parse(L.exportRoot(r)), { today: TODAY });
  assert.equal(once.version, 4);
  assert.deepEqual(once.budgets[0].transactions.at(-1), splitTx(), 'unknown part keys dropped');
  assert.deepEqual(L.upgrade(clone(once), { today: TODAY }), once);
  const storage = memoryStorage();
  L.saveRoot(storage, once);
  assert.deepEqual(L.loadRoot(storage, { today: TODAY }), { root: once, problem: null });
  const input = withBudget((b) => b.transactions.push(splitTx()));
  const out = L.validateRoot(input, { today: TODAY });
  assert.notEqual(out.budgets[0].transactions.at(-1).parts[0], input.budgets[0].transactions.at(-1).parts[0], 'new part objects');
});

test('transactions that are not split carry no parts key', () => {
  const r = withBudget((b) => {
    b.transactions[0].parts = null;
    b.transactions[1].parts = undefined;
  });
  const out = L.validateRoot(r, { today: TODAY }).budgets[0].transactions;
  assert.equal(out.some((t) => 'parts' in t), false);
});

test('an invalid split refuses the backup', () => {
  const p = (name, amount) => ({ categoryId: catId(name), amount });
  const bad = {
    'income with parts': { type: 'income', categoryId: null },
    'a move with parts': { type: 'move', fromAccountId: accId('Debit'), toAccountId: null, accountId: null },
    'goal money with parts': { type: 'save', goalId: 'g1' },
    'one part': { amount: 30000, parts: [p('Groceries', 30000)] },
    'no parts': { parts: [] },
    'sum 1 cent short': { amount: 30001 },
    'sum 1 cent over': { amount: 29999 },
    'a zero amount': { amount: 10000, parts: [p('Groceries', 10000), p('Fuel', 0)] },
    'a fractional amount': { parts: [p('Groceries', 10000.5), p('Fuel', 19999.5)] },
    'a duplicate category': { parts: [p('Groceries', 10000), p('Groceries', 20000)] },
    'a part without a category': { parts: [p('Groceries', 10000), { categoryId: '', amount: 20000 }] },
    'categoryId alongside parts': { categoryId: catId('Groceries') },
    'parts not an array': { parts: { categoryId: catId('Groceries'), amount: 30000 } },
    'a part that is not an object': { parts: [p('Groceries', 10000), null] },
  };
  for (const [label, extra] of Object.entries(bad)) {
    assert.throws(() => L.upgrade(withBudget((b) => b.transactions.push(splitTx(extra))), { today: TODAY }), /invalid transaction/, label);
  }
  assert.throws(() => L.upgrade({ ...withBudget((b) => b.transactions.push(splitTx({ amount: 1 }))), version: 3 }), /invalid transaction/, 'a v3 root is checked the same way');
  assert.doesNotThrow(() => L.upgrade(withBudget((b) => b.transactions.push(splitTx({ parts: [p('Groceries', 10000), { categoryId: 'gone', amount: 20000 }] })))), 'no referential check (like expenses)');
});

// No version before v4 writes parts, so a stray parts key in v1 or v2 data is dropped on the way to
// v4 (budgetV2toV3), never carried into a root that the next load would refuse.
const strayParts = [{ categoryId: 'x', amount: 1 }, { categoryId: 'y', amount: 99999 }];
const firstOf = (list, type) => list.find((t) => t.type === type);

test('a v2 root with stray parts on an expense, an income and a card payment upgrades to v4 without them', () => {
  const input = v2Root((b) => {
    firstOf(b.transactions, 'expense').parts = clone(strayParts);
    firstOf(b.transactions, 'income').parts = clone(strayParts);
    b.transactions.push({ id: 'p', date: '2026-12-10', type: 'pay', amount: 100, accountId: accId('Credit'), transferAccountId: accId('Debit'), categoryId: null, goalId: null, note: '', parts: clone(strayParts) });
  });
  const once = L.upgrade(clone(input), { today: TODAY });
  assert.equal(once.version, 4);
  assert.equal(once.budgets[0].transactions.some((t) => 'parts' in t), false);
  assert.equal(firstOf(once.budgets[0].transactions, 'expense').categoryId, firstOf(input.budgets[0].transactions, 'expense').categoryId, 'the expense keeps its category');
  assert.deepEqual(L.upgrade(clone(once), { today: TODAY }), once);
  assert.deepEqual(L.restoreBackup(L.freshRoot(), clone(input), { today: TODAY }).root, once);
});

test('a v1 file with stray parts on an expense and an income upgrades to v4 without them', () => {
  const input = clone(V1);
  firstOf(input.transactions, 'expense').parts = clone(strayParts);
  firstOf(input.transactions, 'income').parts = clone(strayParts);
  const once = L.upgrade(clone(input), { today: TODAY });
  assert.equal(once.version, 4);
  assert.equal(once.budgets[0].transactions.some((t) => 'parts' in t), false);
  assert.deepEqual(L.upgrade(clone(once), { today: TODAY }), once);
  assert.deepEqual(once, L.upgrade(clone(V1), { today: TODAY }), 'the same root as the v1 data without parts');
  const restored = L.restoreBackup(L.freshRoot(), clone(input), { today: TODAY });
  assert.equal(restored.budget.transactions.some((t) => 'parts' in t), false, 'restoring the file as a new budget drops them too');
});

test('the adjustment flag is kept only on a plain expense and dropped everywhere else', () => {
  const b = L.createBudget({ name: 'Adj', today: '2026-12-01' });
  const cat = (n) => b.categories.find((c) => c.name === n).id;
  const acc = b.accounts[0].id;
  const tx = (id, extra) => ({ id, date: '2026-12-05', type: 'expense', amount: 1000, categoryId: cat('Groceries'), accountId: acc, goalId: null, note: '', ...extra });
  b.transactions = [
    tx('keep', { adjustment: true }),
    tx('false', { adjustment: false }),
    tx('income', { type: 'income', categoryId: cat('Salary'), adjustment: true }),
    tx('split', { categoryId: null, parts: [{ categoryId: cat('Groceries'), amount: 400 }, { categoryId: cat('Fuel'), amount: 600 }], adjustment: true }),
  ];
  const root = L.upgrade({ version: 4, activeBudgetId: b.id, budgets: [b], lastBackup: null }, { today: '2026-12-10' });
  const byId = Object.fromEntries(root.budgets[0].transactions.map((t) => [t.id, t]));
  assert.equal(byId.keep.adjustment, true);
  for (const id of ['false', 'income', 'split']) assert.equal('adjustment' in byId[id], false, id);
  assert.deepEqual(L.upgrade(JSON.parse(JSON.stringify(root)), { today: '2026-12-10' }), root, 'idempotent');
});
