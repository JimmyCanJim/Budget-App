import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as L from '../logic.js';

test('start day 25: periods run from the 25th to the 24th', () => {
  assert.equal(L.periodOf('2026-12-24', 25), '2026-11');
  assert.equal(L.periodOf('2026-12-25', 25), '2026-12');
  assert.deepEqual(L.periodRange('2026-12', 25), { start: '2026-12-25', end: '2027-01-24' });
  assert.match(L.periodLabel('2026-12', 25), /^25 Dec – 24 Jan$/);
});

test('start day 31 clamps to short months', () => {
  assert.deepEqual(L.periodRange('2027-01', 31), { start: '2027-01-31', end: '2027-02-27' });
  assert.deepEqual(L.periodRange('2027-02', 31), { start: '2027-02-28', end: '2027-03-30' });
  assert.equal(L.periodOf('2027-03-31', 31), '2027-03');
  assert.equal(L.periodOf('2027-03-30', 31), '2027-02');
});

test('start day 29 in leap and common years', () => {
  assert.deepEqual(L.periodRange('2028-02', 29), { start: '2028-02-29', end: '2028-03-28' });
  assert.deepEqual(L.periodRange('2027-02', 29), { start: '2027-02-28', end: '2027-03-28' });
});

test('start day 1: periods are calendar months', () => {
  for (const key of L.monthRange('2026-01', '2026-12')) {
    assert.deepEqual(L.periodRange(key, 1), { start: `${key}-01`, end: `${key}-${String(L.daysInMonth(key)).padStart(2, '0')}` });
    assert.equal(L.periodOf(`${key}-01`, 1), key);
    assert.equal(L.periodOf(`${key}-${L.daysInMonth(key)}`, 1), key);
  }
  assert.equal(L.periodLabel('2026-12', 1), 'December 2026');
});

test('periods are contiguous and never empty for every start day', () => {
  for (let d = 1; d <= 31; d++) {
    let key = '2026-01';
    for (let i = 0; i < 24; i++) {
      const r = L.periodRange(key, d);
      const next = L.periodRange(L.addMonths(key, 1), d);
      assert.ok(r.start <= r.end, `start <= end for d=${d} ${key}`);
      assert.equal(L.addDays(r.end, 1), next.start, `contiguous for d=${d} ${key}`);
      assert.equal(L.periodOf(r.start, d), key);
      assert.equal(L.periodOf(r.end, d), key);
      key = L.addMonths(key, 1);
    }
  }
});

test('period index, distance and days left', () => {
  assert.equal(L.periodsBetween('2026-12', '2027-03'), 3);
  assert.equal(L.periodsBetween('2027-03', '2026-12'), -3);
  assert.equal(L.periodIndex('2027-01') - L.periodIndex('2026-12'), 1);
  assert.equal(L.daysLeft('2026-12-28', L.periodRange('2026-12', 25)), 28);
  assert.equal(L.daysLeft('2027-01-24', L.periodRange('2026-12', 25)), 1);
});

test('chargesInPeriod finds 0 or 2 charges of a clamped recurring item', () => {
  const r = { day: 30, startMonth: '2026-01' };
  assert.deepEqual(L.chargesInPeriod(r, L.periodRange('2027-02', 31)), ['2027-02-28', '2027-03-30']);
  assert.deepEqual(L.chargesInPeriod(r, L.periodRange('2027-01', 31)), []);
});

test('chargesInPeriod: one charge per calendar month for start day 1, none before the start month', () => {
  const r = { day: 31, startMonth: '2027-02' };
  assert.deepEqual(L.chargesInPeriod(r, L.periodRange('2027-02', 1)), ['2027-02-28']);
  assert.deepEqual(L.chargesInPeriod(r, L.periodRange('2027-01', 1)), []);
  // Start day 25: the charge on the 1st of the next month falls in this period.
  const rent = { day: 1, startMonth: '2026-01' };
  assert.deepEqual(L.chargesInPeriod(rent, L.periodRange('2026-12', 25)), ['2027-01-01']);
});

// ---------- One-off period starts (settings.periodStarts) ----------

const budgetWith = (startDay, periodStarts = {}) => ({ settings: { startDay, periodStarts } });

test('without one-off starts every budget-aware function equals the regular schedule', () => {
  for (const d of [1, 25, 31]) {
    const b = budgetWith(d);
    for (const key of L.monthRange('2026-01', '2027-12')) {
      assert.equal(L.budgetPeriodStart(b, key), L.startOf(key, d));
      assert.deepEqual(L.budgetPeriodRange(b, key), L.periodRange(key, d), `range d=${d} ${key}`);
      assert.equal(L.budgetPeriodLabel(b, key), L.periodLabel(key, d), `label d=${d} ${key}`);
      const { start, end } = L.periodRange(key, d);
      for (const iso of [start, end, L.addDays(start, 9)]) assert.equal(L.budgetPeriodOf(b, iso), L.periodOf(iso, d), `of d=${d} ${iso}`);
    }
  }
});

test('his scenario: payday 25, this period starts on 18 Dec', () => {
  const b = budgetWith(25);
  assert.deepEqual(L.setPeriodStart(b, '2026-12-18'), { ok: true, key: '2026-12', error: null });
  assert.deepEqual(b.settings.periodStarts, { '2026-12': '2026-12-18' });
  assert.equal(L.budgetPeriodOf(b, '2026-12-17'), '2026-11');
  assert.equal(L.budgetPeriodOf(b, '2026-12-18'), '2026-12');
  assert.equal(L.budgetPeriodOf(b, '2026-12-22'), '2026-12');
  assert.equal(L.budgetPeriodOf(b, '2027-01-24'), '2026-12');
  assert.equal(L.budgetPeriodOf(b, '2027-01-25'), '2027-01');
  assert.deepEqual(L.budgetPeriodRange(b, '2026-11'), { start: '2026-11-25', end: '2026-12-17' });
  assert.deepEqual(L.budgetPeriodRange(b, '2026-12'), { start: '2026-12-18', end: '2027-01-24' });
  assert.deepEqual(L.budgetPeriodRange(b, '2027-01'), { start: '2027-01-25', end: '2027-02-24' }, 'the next period starts on the usual payday');
  assert.match(L.budgetPeriodLabel(b, '2026-12'), /^18 Dec – 24 Jan$/);
  assert.match(L.budgetPeriodLabel(b, '2026-11'), /^25 Nov – 17 Dec$/);
  L.resetPeriodStart(b, '2026-12');
  assert.deepEqual(b.settings.periodStarts, {});
  assert.deepEqual(L.budgetPeriodRange(b, '2026-11'), { start: '2026-11-25', end: '2026-12-24' });
});

test('a one-off start belongs to the period whose usual payday is nearest (a tie goes to the later one)', () => {
  assert.equal(L.nearestPeriodKey('2026-12-18', 25), '2026-12', '7 days before 25 Dec, 23 after 25 Nov');
  assert.equal(L.nearestPeriodKey('2026-11-28', 25), '2026-11');
  assert.equal(L.nearestPeriodKey('2026-12-10', 25), '2026-12', '15 days from 25 Nov and from 25 Dec');
  assert.equal(L.nearestPeriodKey('2026-12-09', 25), '2026-11');
  assert.equal(L.nearestPeriodKey('2026-11-29', 1), '2026-12');
  assert.equal(L.nearestPeriodKey('2027-03-02', 31), '2027-02', '28 Feb is the clamped payday');
});

test('a late payday: the days before it stay in the period before', () => {
  const b = budgetWith(25);
  assert.equal(L.setPeriodStart(b, '2026-12-28').key, '2026-12');
  assert.equal(L.budgetPeriodOf(b, '2026-12-27'), '2026-11');
  assert.equal(L.budgetPeriodOf(b, '2026-12-25'), '2026-11');
  assert.deepEqual(L.budgetPeriodRange(b, '2026-11'), { start: '2026-11-25', end: '2026-12-27' });
  assert.deepEqual(L.budgetPeriodRange(b, '2026-12'), { start: '2026-12-28', end: '2027-01-24' });
});

test('checkPeriodStart previews the two periods it changes; a start on the usual payday removes the one-off', () => {
  const b = budgetWith(25);
  const c = L.checkPeriodStart(b, '2026-12-18');
  assert.deepEqual(c, { key: '2026-12', error: null, before: { start: '2026-11-25', end: '2026-12-17' }, after: { start: '2026-12-18', end: '2027-01-24' } });
  assert.deepEqual(b.settings.periodStarts, {}, 'checking changes nothing');
  L.setPeriodStart(b, '2026-12-18');
  assert.deepEqual(L.setPeriodStart(b, '2026-12-25'), { ok: true, key: '2026-12', error: null });
  assert.deepEqual(b.settings.periodStarts, {}, 'back on the usual payday: no one-off start');
  assert.equal(L.checkPeriodStart(b, '').error, 'Pick a date.');
  assert.equal(L.checkPeriodStart(b, '2026-02-30').error, 'Pick a date.');
});

test('a one-off start never crosses the start of a neighbouring period', () => {
  // Unnormalised data (a start kept under the wrong period) must not make periods overlap.
  const b = budgetWith(25, { '2027-01': '2026-12-20' });
  const res = L.setPeriodStart(b, '2026-12-22');
  assert.equal(res.ok, false);
  assert.match(res.error, /^The next period starts on 20 Dec\. Pick an earlier date\.$/);
  assert.deepEqual(b.settings.periodStarts, { '2027-01': '2026-12-20' }, 'unchanged');
  const before = budgetWith(25, { '2026-11': '2026-12-20' });
  assert.match(L.setPeriodStart(before, '2026-12-18').error, /^The period before starts on 20 Dec\. Pick a later date\.$/);
});

test('effective periods tile the timeline with one-off starts', () => {
  const b = budgetWith(25, { '2026-12': '2026-12-18', '2027-02': '2027-02-27', '2027-03': '2027-03-20' });
  let key = '2026-10';
  for (let i = 0; i < 8; i++) {
    const r = L.budgetPeriodRange(b, key);
    assert.ok(r.start <= r.end, `${key} not empty`);
    assert.equal(L.addDays(r.end, 1), L.budgetPeriodStart(b, L.addMonths(key, 1)), `${key} contiguous`);
    for (let iso = r.start; iso <= r.end; iso = L.addDays(iso, 1)) assert.equal(L.budgetPeriodOf(b, iso), key, iso);
    key = L.addMonths(key, 1);
  }
});

test('start day 1: untouched periods keep the month name; changed ones show their dates', () => {
  const b = budgetWith(1, { '2026-12': '2026-11-29' });
  assert.equal(L.budgetPeriodLabel(b, '2026-10'), 'October 2026');
  assert.match(L.budgetPeriodLabel(b, '2026-11'), /^0?1 Nov – 28 Nov$/);
  assert.match(L.budgetPeriodLabel(b, '2026-12'), /^29 Nov – 31 Dec$/);
  assert.equal(L.budgetPeriodLabel(b, '2027-01'), 'January 2027');
  assert.equal(L.budgetIsCalendarPeriod(b, '2026-10'), true);
  assert.equal(L.budgetIsCalendarPeriod(b, '2026-11'), false);
  assert.equal(L.budgetIsCalendarPeriod(budgetWith(25), '2026-10'), false);
});

test('chargesInPeriod looks at every month of a range spanning three calendar months', () => {
  const r = { day: 15, startMonth: '2026-01' };
  assert.deepEqual(L.chargesInPeriod(r, { start: '2026-11-29', end: '2027-01-02' }), ['2026-12-15']);
  const first = { day: 1, startMonth: '2026-01' };
  assert.deepEqual(L.chargesInPeriod(first, { start: '2026-11-29', end: '2027-01-02' }), ['2026-12-01', '2027-01-01']);
});

test('normalisePeriodStarts keeps valid one-off starts, sorted, and drops the rest', () => {
  assert.deepEqual(L.normalisePeriodStarts(undefined, 25), {});
  assert.deepEqual(L.normalisePeriodStarts('x', 25), {});
  assert.deepEqual(L.normalisePeriodStarts([], 25), {});
  const raw = {
    '2027-03': '2027-03-20',
    '2026-12': '2026-12-18',
    nope: '2026-12-18',
    '2026-13': '2026-12-18',
    '2027-01': '2027-01-25', // the usual payday: no one-off start
    '2027-02': '2027-02-31', // not a date
    '2027-04': '2027-03-01', // nearest to February's payday, not April's
    '2027-05': 20270518,
  };
  const out = L.normalisePeriodStarts(raw, 25);
  assert.deepEqual(out, { '2026-12': '2026-12-18', '2027-03': '2027-03-20' });
  assert.deepEqual(Object.keys(out), ['2026-12', '2027-03'], 'keys sorted');
  assert.deepEqual(L.normalisePeriodStarts(out, 25), out, 'idempotent');
  // A start that belongs to another period (it would overlap its neighbour) is dropped.
  assert.deepEqual(L.normalisePeriodStarts({ '2027-01': '2026-12-20', '2026-12': '2026-12-18' }, 25), { '2026-12': '2026-12-18' });
  // A start day change drops one-off starts that no longer fit.
  assert.deepEqual(L.normalisePeriodStarts({ '2026-12': '2026-12-18' }, 1), {});
  assert.deepEqual(L.normalisePeriodStarts({ '2026-12': '2026-12-03' }, 1), { '2026-12': '2026-12-03' });
});
