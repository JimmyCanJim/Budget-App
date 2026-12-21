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
