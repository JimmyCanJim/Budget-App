// Budget periods (plan D3). A period key is the month in which the period starts ('YYYY-MM').
// startDay d is clamped to the month length, so with d = 1 periods are calendar months.
import { pad2, monthKey, addMonths, daysInMonth, addDays, daysBetween, monthLabel } from './dates.js';
import { chargeDate } from './recurring.js';

export function startOf(key, d) {
  return `${key}-${pad2(Math.min(d, daysInMonth(key)))}`;
}

export function periodRange(key, d) {
  return { start: startOf(key, d), end: addDays(startOf(addMonths(key, 1), d), -1) };
}

export function periodOf(iso, d) {
  const key = monthKey(iso);
  return iso >= startOf(key, d) ? key : addMonths(key, -1);
}

export function periodIndex(key) {
  const [y, m] = key.split('-').map(Number);
  return y * 12 + (m - 1);
}

export function periodsBetween(a, b) {
  return periodIndex(b) - periodIndex(a);
}

// Days from today to the end of the range, today included.
export function daysLeft(today, range) {
  return daysBetween(today, range.end) + 1;
}

const shortDay = (iso) => {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(y, m - 1, d).toLocaleDateString('en-ZA', { day: 'numeric', month: 'short' });
};

// "December 2026" for calendar months, otherwise "25 Dec – 24 Jan".
export function periodLabel(key, d) {
  if (d === 1) return monthLabel(key);
  const { start, end } = periodRange(key, d);
  return `${shortDay(start)} – ${shortDay(end)}`;
}

// Charge dates of recurring item r inside [range.start, range.end]: 0, 1 or 2 dates.
export function chargesInPeriod(r, range) {
  const months = [...new Set([monthKey(range.start), monthKey(range.end)])];
  return months
    .filter((mk) => mk >= r.startMonth)
    .map((mk) => chargeDate(r, mk))
    .filter((date) => date >= range.start && date <= range.end);
}
