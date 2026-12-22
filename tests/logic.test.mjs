import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as L from '../logic.js';

// The v1 tests, ported to one budget (Household template, start day 1, split on).
// With start day 1 every period is a calendar month, so the v1 expectations hold.
function stateWith() {
  const s = L.createBudget({ name: 'Test', today: '2026-12-01' });
  const cat = (name) => s.categories.find((c) => c.name === name);
  const acc = (name) => s.accounts.find((a) => a.name === name);
  return { s, cat, acc };
}

test('parseAmount accepts common ZA and US formats', () => {
  assert.equal(L.parseAmount('1234.56'), 123456);
  assert.equal(L.parseAmount('1234,56'), 123456);
  assert.equal(L.parseAmount('1 234,56'), 123456);
  assert.equal(L.parseAmount('R1,234.50'), 123450);
  assert.equal(L.parseAmount('50'), 5000);
  assert.equal(L.parseAmount('0.1'), 10);
});

test('parseAmount rejects invalid, zero and negative input', () => {
  for (const bad of ['', 'abc', '0', '-5', '1.234', '1,2,3', null]) {
    assert.equal(L.parseAmount(bad), null, `expected null for ${bad}`);
  }
});

test('parseSignedAmount reads an optional leading minus and allows 0', () => {
  assert.equal(L.parseSignedAmount(''), null);
  assert.equal(L.parseSignedAmount('   '), null);
  assert.equal(L.parseSignedAmount(null), null);
  assert.ok(Object.is(L.parseSignedAmount('0'), 0));
  assert.ok(Object.is(L.parseSignedAmount('-0'), 0), '-0 is 0, never -0');
  assert.ok(Object.is(L.parseSignedAmount('-0,00'), 0));
  assert.equal(L.parseSignedAmount('-150,50'), -15050);
  assert.equal(L.parseSignedAmount('1 234,56'), 123456);
  assert.equal(L.parseSignedAmount(' -1 234.56 '), -123456);
  assert.equal(L.parseSignedAmount('R1,234.50'), 123450);
  assert.equal(L.parseSignedAmount('-R26 05'), -260500);
  for (const bad of ['--1', '1-', 'abc', '1.234', '-', '+5', '1,2,3']) assert.equal(L.parseSignedAmount(bad), null, `expected null for ${bad}`);
});

test('formatMoney formats rand', () => {
  assert.match(L.formatMoney(123456), /^R\s?1\s?234,56$/);
});

test('month helpers', () => {
  assert.equal(L.addMonths('2026-12', 1), '2027-01');
  assert.equal(L.addMonths('2026-01', -1), '2025-12');
  assert.equal(L.daysInMonth('2028-02'), 29);
  assert.deepEqual(L.monthRange('2026-11', '2027-01'), ['2026-11', '2026-12', '2027-01']);
  assert.equal(L.todayISO(new Date(2026, 0, 5, 23, 59)), '2026-01-05');
});

test('periodSummary totals income, expense and per-category budgets', () => {
  const { s, cat } = stateWith();
  cat('Groceries').budget = 300000;
  s.transactions.push(
    { id: '1', date: '2026-12-01', type: 'income', amount: 2500000, categoryId: cat('Salary').id },
    { id: '2', date: '2026-12-03', type: 'expense', amount: 120000, categoryId: cat('Groceries').id },
    { id: '3', date: '2026-12-10', type: 'expense', amount: 200000, categoryId: cat('Groceries').id },
    { id: '4', date: '2026-11-30', type: 'expense', amount: 99999, categoryId: cat('Fuel').id },
  );
  const sum = L.periodSummary(s, '2026-12');
  assert.equal(sum.income, 2500000);
  assert.equal(sum.expense, 320000);
  assert.equal(sum.balance, 2180000);
  const groceries = sum.byCategory.find((r) => r.category.name === 'Groceries');
  assert.equal(groceries.spent, 320000);
  assert.equal(groceries.remaining, -20000);
  assert.equal(L.budgetStatus(groceries), 'over');
  assert.equal(sum.totalBudget, 300000);
});

test('budgetStatus thresholds', () => {
  assert.equal(L.budgetStatus({ budget: 0, spent: 10 }), 'none');
  assert.equal(L.budgetStatus({ budget: 100, spent: 89 }), 'ok');
  assert.equal(L.budgetStatus({ budget: 100, spent: 90 }), 'near');
  assert.equal(L.budgetStatus({ budget: 100, spent: 100 }), 'near');
  assert.equal(L.budgetStatus({ budget: 100, spent: 101 }), 'over');
});

test('history returns n periods ending at the given period', () => {
  const { s, cat } = stateWith();
  s.transactions.push({ id: '1', date: '2026-10-15', type: 'expense', amount: 500, categoryId: cat('Fuel').id });
  const h = L.history(s, '2026-12', 6);
  assert.deepEqual(h.map((m) => m.key), ['2026-07', '2026-08', '2026-09', '2026-10', '2026-11', '2026-12']);
  assert.equal(h[3].expense, 500);
});

test('applyRecurring backfills months once, respects the day, and clamps short months', () => {
  const { s, cat } = stateWith();
  s.recurring.push({
    id: 'r1', type: 'expense', amount: 10000, categoryId: cat('Insurance').id,
    note: 'Car insurance', day: 31, startMonth: '2027-01', generated: [],
  });
  // Feb 27: January's (31st) is due, February's (clamped to 28th) is not yet.
  assert.equal(L.applyRecurring(s, '2027-02-27'), 1);
  assert.deepEqual(s.transactions.map((t) => t.date), ['2027-01-31']);
  // Feb 28: February's is now due.
  assert.equal(L.applyRecurring(s, '2027-02-28'), 1);
  assert.equal(s.transactions[1].date, '2027-02-28');
  // Running again adds nothing.
  assert.equal(L.applyRecurring(s, '2027-02-28'), 0);
  // A deleted generated transaction does not come back.
  s.transactions = s.transactions.filter((t) => t.date !== '2027-01-31');
  assert.equal(L.applyRecurring(s, '2027-02-28'), 0);
  assert.equal(s.transactions[0].recurringId, 'r1');
});

test('deleteCategory moves transactions to Other and refuses the last of a kind', () => {
  const { s, cat } = stateWith();
  const fuel = cat('Fuel');
  s.transactions.push({ id: '1', date: '2026-12-01', type: 'expense', amount: 100, categoryId: fuel.id });
  const res = L.deleteCategory(s, fuel.id);
  assert.equal(res.ok, true);
  assert.equal(res.movedTo.name, 'Other');
  assert.equal(s.transactions[0].categoryId, cat('Other').id);

  L.deleteCategory(s, cat('Salary').id);
  const last = L.deleteCategory(s, cat('Other Income').id);
  assert.equal(last.ok, false);
});

test('toCSV escapes quotes, commas and newlines', () => {
  const { s, cat } = stateWith();
  s.transactions.push({ id: '1', date: '2026-12-01', type: 'expense', amount: 12345, categoryId: cat('Groceries').id, note: 'Milk, "bread"\nand eggs' });
  const csv = L.toCSV(s);
  assert.equal(csv, 'Date,Type,Category,Account,Amount,Note,Goal,To account\r\n2026-12-01,expense,Groceries,,123.45,"Milk, ""bread""\nand eggs",,\r\n');
});

test('validateV1 round-trips a saved v1 state and rejects bad files', () => {
  const v1 = JSON.parse(readFileSync(new URL('./fixtures/v1-state.json', import.meta.url), 'utf8'));
  const copy = L.validateV1(JSON.parse(JSON.stringify(v1)));
  assert.equal(copy.categories.length, v1.categories.length);
  assert.throws(() => L.validateV1({}), /version/);
  assert.throws(() => L.validateV1({ ...v1, transactions: [{ id: 'x', date: 'nope', type: 'expense', amount: 1 }] }), /transaction/);
});

test('loadRoot keeps corrupt data aside and starts fresh', () => {
  const store = new Map([[L.STORAGE_KEY, '{not json']]);
  const storage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v), removeItem: (k) => store.delete(k) };
  const { root } = L.loadRoot(storage);
  assert.deepEqual(root.budgets, [], 'fresh = no budgets; the setup wizard runs');
  assert.ok([...store.keys()].some((k) => k.startsWith(`${L.STORAGE_KEY}-corrupt-`)));
});

test('default budget has Credit, Debit, Savings with Savings taking the remainder', () => {
  const { s, cat, acc } = stateWith();
  assert.deepEqual(s.accounts.map((a) => [a.name, a.share]), [['Credit', 0], ['Debit', 0], ['Savings', 100]]);
  assert.equal(cat('Groceries').accountId, acc('Debit').id);
  assert.equal(cat('Savings'), undefined);
});

test('plannedForCategory uses the higher of budget and recurring bills', () => {
  const { s, cat } = stateWith();
  const ins = cat('Insurance');
  ins.budget = 50000;
  assert.equal(L.plannedForCategory(s, ins, '2026-12'), 50000);
  s.recurring.push({ id: 'r', type: 'expense', amount: 80000, categoryId: ins.id, day: 1, startMonth: '2026-12', generated: [] });
  assert.equal(L.plannedForCategory(s, ins, '2026-12'), 80000);
});

function splitFixture() {
  const { s, cat, acc } = stateWith();
  const credit = acc('Credit'), debit = acc('Debit'), savings = acc('Savings');
  cat('Rent / Bond').budget = 800000; // Debit
  cat('Groceries').budget = 400000;
  cat('Groceries').accountId = credit.id;
  savings.extra = 200000;
  savings.share = 70;
  debit.share = 30;
  const salary = (amount) => s.transactions.push({ id: L.uid(), date: '2026-12-25', type: 'income', amount, categoryId: cat('Salary').id });
  return { s, cat, credit, debit, savings, salary };
}

test('allocate: expenses, then extras, then remainder by %', () => {
  const { s, cat, credit, salary } = splitFixture();
  salary(2500000);
  s.transactions.push({ id: 'g', date: '2026-12-26', type: 'expense', amount: 150000, categoryId: cat('Groceries').id, accountId: credit.id });
  const a = L.allocate(s, '2026-12');
  const row = (n) => a.rows.find((r) => r.account.name === n);
  // remainder = 25000 - 8000 - 4000 - 2000 = 11000 rand
  assert.equal(a.remainder, 1100000);
  assert.equal(row('Credit').allocated, 400000);
  assert.equal(row('Credit').spent, 150000);
  assert.equal(row('Credit').left, 250000);
  assert.equal(row('Debit').allocated, 800000 + 330000);
  assert.equal(row('Savings').allocated, 200000 + 770000);
  assert.equal(a.shortfall, 0);
  assert.equal(a.rows.reduce((sum, r) => sum + r.allocated, 0), a.income);
});

test('allocate: shortfall covers expenses in account order before any extras', () => {
  const { s, salary } = splitFixture();
  salary(1000000); // R10 000 vs R12 000 expenses + R2 000 extra
  const a = L.allocate(s, '2026-12');
  const row = (n) => a.rows.find((r) => r.account.name === n);
  assert.equal(row('Credit').coveredNeed, 400000);
  assert.equal(row('Debit').coveredNeed, 600000);
  assert.equal(row('Debit').short, 200000);
  assert.equal(row('Savings').coveredExtra, 0);
  assert.equal(row('Savings').short, 200000);
  assert.equal(a.shortfall, 400000);
  assert.equal(a.remainder, 0);
});

test('allocate: rounding cents go to the last account with a share', () => {
  const { s, salary, debit, savings } = splitFixture();
  s.categories.forEach((c) => { c.budget = 0; });
  savings.extra = 0;
  debit.share = 33;
  savings.share = 67;
  salary(101); // R1.01
  const a = L.allocate(s, '2026-12');
  assert.equal(a.rows.reduce((sum, r) => sum + r.allocated, 0), 101);
  assert.equal(a.rows.find((r) => r.account.name === 'Debit').fromRemainder, 33);
  assert.equal(a.rows.find((r) => r.account.name === 'Savings').fromRemainder, 68);
});

test('allocate: shares not totalling 100% leave the remainder unallocated', () => {
  const { s, salary, savings } = splitFixture();
  savings.share = 50; // debit 30 + savings 50 = 80
  salary(2500000);
  const a = L.allocate(s, '2026-12');
  assert.equal(a.sharesValid, false);
  assert.equal(a.shareTotal, 80);
  assert.equal(a.unallocated, 1100000);
});

test('deleteAccount moves everything to the first remaining account; moveAccount reorders', () => {
  const { s, cat, credit, debit } = splitFixture();
  s.transactions.push({ id: 't', date: '2026-12-01', type: 'expense', amount: 1, categoryId: cat('Groceries').id, accountId: credit.id });
  assert.equal(L.deleteAccount(s, credit.id).movedTo.id, debit.id);
  assert.equal(cat('Groceries').accountId, debit.id);
  assert.equal(s.transactions[0].accountId, debit.id);
  L.moveAccount(s, debit.id, 1);
  assert.deepEqual(s.accounts.map((a) => a.name), ['Savings', 'Debit']);
  L.deleteAccount(s, debit.id);
  assert.equal(L.deleteAccount(s, s.accounts[0].id).ok, false);
});

test('recurring expense transactions carry the recurring account', () => {
  const { s, cat, acc } = stateWith();
  s.recurring.push({ id: 'r', type: 'expense', amount: 100, categoryId: cat('Insurance').id, accountId: acc('Credit').id, note: '', day: 1, startMonth: '2026-12', generated: [] });
  L.applyRecurring(s, '2026-12-02');
  assert.equal(s.transactions[0].accountId, acc('Credit').id);
});

function ytFixture() {
  const { s, cat, acc } = stateWith();
  const yt = { id: 'yt', type: 'expense', amount: 3900, categoryId: cat('Entertainment').id, accountId: acc('Credit').id, note: 'YouTube Premium Student', day: 5, startMonth: '2027-04', generated: [] };
  s.recurring.push(yt);
  const rem = { id: 'm1', title: 'YT student ends', date: '2027-06-01', leadDays: 14, amount: null, recurringId: 'yt', newAmount: 8900, newNote: 'YouTube Music', applied: false, dismissed: false };
  s.reminders.push(rem);
  return { s, cat, yt, rem };
}

test('price change: catch-up uses the amount in effect on each charge date, then bakes in', () => {
  const { s, yt, rem } = ytFixture();
  // App not opened since March; opened 20 July.
  L.applyRecurring(s, '2027-07-20');
  assert.deepEqual(s.transactions.map((t) => [t.date, t.amount, t.note]), [
    ['2027-04-05', 3900, 'YouTube Premium Student'],
    ['2027-05-05', 3900, 'YouTube Premium Student'],
    ['2027-06-05', 8900, 'YouTube Music'],
    ['2027-07-05', 8900, 'YouTube Music'],
  ]);
  const applied = L.applyReminders(s, '2027-07-20');
  assert.equal(applied.length, 1);
  assert.equal(yt.amount, 8900);
  assert.equal(yt.note, 'YouTube Music');
  assert.equal(rem.applied, true);
  assert.equal(L.applyReminders(s, '2027-07-20').length, 0);
});

test('price change: future months plan with the new amount, earlier months with the old', () => {
  const { s, cat } = ytFixture();
  const ent = cat('Entertainment');
  assert.equal(L.plannedForCategory(s, ent, '2027-05'), 3900);
  assert.equal(L.plannedForCategory(s, ent, '2027-06'), 8900);
});

test('price change: not applied before its date', () => {
  const { s, yt } = ytFixture();
  assert.equal(L.applyReminders(s, '2027-05-31').length, 0);
  assert.equal(yt.amount, 3900);
});

test('visibleReminders respects lead days and dismissal', () => {
  const { s, rem } = ytFixture();
  assert.equal(L.visibleReminders(s, '2027-05-17').length, 0);
  assert.equal(L.visibleReminders(s, '2027-05-18').length, 1);
  assert.equal(L.visibleReminders(s, '2027-06-10').length, 1); // stays until dismissed
  rem.dismissed = true;
  assert.equal(L.visibleReminders(s, '2027-06-10').length, 0);
});

test('deleteRecurring keeps history and turns linked reminders into plain ones', () => {
  const { s, rem } = ytFixture();
  L.applyRecurring(s, '2027-04-10');
  L.deleteRecurring(s, 'yt');
  assert.equal(s.recurring.length, 0);
  assert.equal(s.transactions.length, 1);
  assert.equal(rem.recurringId, null);
  assert.equal(rem.newAmount, null);
});

test('reminderDescription summarises the change', () => {
  const { s } = ytFixture();
  assert.match(L.reminderDescription(s, s.reminders[0]), /^YouTube Premium Student → YouTube Music: R\s?39,00 → R\s?89,00$/);
  assert.match(L.reminderDescription(s, { amount: 70000 }), /^About R\s?700,00$/);
});

test('toICS builds an all-day event with alarms and escaped text', () => {
  const { s } = ytFixture();
  s.reminders[0].title = 'YT; student, ends';
  const ics = L.toICS(s, s.reminders[0], new Date(Date.UTC(2027, 0, 1, 8, 0, 0)));
  const lines = ics.split('\r\n');
  assert.ok(lines.includes('DTSTART;VALUE=DATE:20270601'));
  assert.ok(lines.includes('DTEND;VALUE=DATE:20270602'));
  assert.ok(lines.includes('DTSTAMP:20270101T080000Z'));
  assert.ok(lines.includes(String.raw`SUMMARY:YT\; student\, ends`));
  assert.ok(lines.includes('TRIGGER:-PT327H')); // 14 days before, 09:00
  assert.ok(lines.includes('TRIGGER:PT9H'));
  assert.ok(ics.endsWith('END:VCALENDAR\r\n'));
  assert.ok(lines.includes(`UID:m1-${s.id}@budget-app`), 'UID carries the budget id');
});

test('toICS gives the same reminder in two budgets different calendar UIDs', () => {
  const a = ytFixture().s;
  const b = ytFixture().s; // e.g. a restored v1 budget keeps the record ids
  const uid = (s) => L.toICS(s, s.reminders[0]).split('\r\n').find((l) => l.startsWith('UID:'));
  assert.equal(a.reminders[0].id, b.reminders[0].id);
  assert.notEqual(uid(a), uid(b));
  assert.equal(uid(a), uid(a), 'stable for re-exports');
});

test('addDays and daysBetween', () => {
  assert.equal(L.addDays('2027-03-01', -1), '2027-02-28');
  assert.equal(L.daysBetween('2027-05-18', '2027-06-01'), 14);
});

test('isDate and isMonth accept only real calendar dates and months', () => {
  for (const s of ['2026-12-22', '2028-02-29', '2027-01-01', '2026-12-31']) assert.equal(L.isDate(s), true, s);
  for (const s of ['2026-02-29', '2026-02-30', '2026-13-01', '2026-00-10', '2026-12-32', '2026-12-00', '2026-1-01', '2026-12-1', '20261222', '', null, undefined, 20261222]) {
    assert.equal(L.isDate(s), false, String(s));
  }
  for (const s of ['2026-12', '2027-01']) assert.equal(L.isMonth(s), true, s);
  for (const s of ['2026-13', '2026-00', '2026-1', '2026-12-01', '', null, 202612]) assert.equal(L.isMonth(s), false, String(s));
});
