// Pure text helpers in ui/dom.js (the module touches the DOM only when its functions are called).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as L from '../logic.js';
import { plural, moneyParts } from '../ui/dom.js';

test('plural uses the singular only for exactly one', () => {
  assert.equal(plural(1, 'transaction'), '1 transaction');
  assert.equal(plural(0, 'transaction'), '0 transactions');
  assert.equal(plural(2, 'transaction'), '2 transactions');
  assert.equal(plural(24, 'budget'), '24 budgets');
  assert.equal(plural(1, 'category', 'categories'), '1 category');
  assert.equal(plural(3, 'category', 'categories'), '3 categories');
});

test('moneyParts splits an amount into rands and cents for the hero figure', () => {
  for (const cents of [0, 5, 1273200, -1134900, 123456789]) {
    const [rands, rest] = moneyParts(cents);
    assert.equal(rands + rest, L.formatMoney(cents), `${cents} joins back to the formatted amount`);
    assert.match(rest, /^,\d\d$/);
  }
  assert.equal(moneyParts(1273250)[1], ',50');
});

test('moneyParts splits at the decimal sign the formatter actually uses', () => {
  // A formatter with "." decimals and "," thousands: the cents start at the ".", not the ",".
  const dot = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'ZAR' });
  const s = dot.format(1234.56);
  assert.deepEqual(L.moneyParts(123456, dot), [s.slice(0, s.lastIndexOf('.')), '.56']);
  // No decimals at all: the whole amount, no cents part.
  const whole = new Intl.NumberFormat('en-ZA', { style: 'currency', currency: 'ZAR', maximumFractionDigits: 0 });
  assert.deepEqual(L.moneyParts(123456, whole), [whole.format(1234.56), '']);
  assert.equal(moneyParts, L.moneyParts, 'ui/dom.js uses the logic version');
});
