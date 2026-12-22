// Budget periods (plan D3). A period key is the month in which the period starts ('YYYY-MM').
// startDay d is clamped to the month length, so with d = 1 periods are calendar months.
import { pad2, monthKey, addMonths, daysInMonth, monthRange, addDays, daysBetween, monthLabel, isDate, isMonth } from './dates.js';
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

// Charge dates of recurring item r inside [range.start, range.end], one per calendar month at most
// (a period moved by a one-off start can touch three calendar months).
export function chargesInPeriod(r, range) {
  return monthRange(monthKey(range.start), monthKey(range.end))
    .filter((mk) => mk >= r.startMonth)
    .map((mk) => chargeDate(r, mk))
    .filter((date) => date >= range.start && date <= range.end);
}

// ---------- One-off period starts (plan D12) ----------
// settings.startDay stays the usual payday. settings.periodStarts = { 'YYYY-MM': 'YYYY-MM-DD' } moves
// the start of single periods: the period before ends the day before, and the period after still
// starts on the usual payday. A one-off start belongs to the period whose usual start is nearest
// (a tie goes to the later period), so it is always less than half a period from the payday.
// Every budget caller uses the budget-aware functions below; the (key, d) functions above stay the
// regular schedule (the start day preview in the wizard and settings).

const isObj = (x) => x !== null && typeof x === 'object' && !Array.isArray(x);
const startsOf = (b) => b.settings.periodStarts ?? {};

// The period whose regular start (start day d) is nearest to iso; a tie goes to the later one.
export function nearestPeriodKey(iso, d) {
  const month = monthKey(iso);
  let best = null;
  let bestDays = Infinity;
  for (const key of [addMonths(month, -1), month, addMonths(month, 1)]) {
    const days = Math.abs(daysBetween(startOf(key, d), iso));
    if (days <= bestDays) {
      best = key;
      bestDays = days;
    }
  }
  return best;
}

// The usual start of a period (on the payday), whatever one-off start it has.
export function budgetUsualStart(b, key) {
  return startOf(key, b.settings.startDay);
}

export function budgetPeriodStart(b, key) {
  return startsOf(b)[key] ?? budgetUsualStart(b, key);
}

export function budgetPeriodRange(b, key) {
  return { start: budgetPeriodStart(b, key), end: addDays(budgetPeriodStart(b, addMonths(key, 1)), -1) };
}

// The period a date falls in: the latest period that starts on or before it.
export function budgetPeriodOf(b, iso) {
  const k = periodOf(iso, b.settings.startDay);
  return [addMonths(k, 1), k].find((key) => budgetPeriodStart(b, key) <= iso) ?? addMonths(k, -1);
}

// A plain calendar month: start day 1 and neither this period nor the next one moved.
export function budgetIsCalendarPeriod(b, key) {
  const starts = startsOf(b);
  return b.settings.startDay === 1 && !(key in starts) && !(addMonths(key, 1) in starts);
}

const rangeLabel = ({ start, end }) => `${shortDay(start)} – ${shortDay(end)}`;

// "December 2026" for a plain calendar month, otherwise "18 Dec – 24 Jan".
export function budgetPeriodLabel(b, key) {
  return budgetIsCalendarPeriod(b, key) ? monthLabel(key) : rangeLabel(budgetPeriodRange(b, key));
}

// A copy of the one-off starts with key moved to date (removed when date is the usual start), keys sorted.
function withStart(starts, key, date, d) {
  const next = { ...starts };
  if (date === startOf(key, d)) delete next[key];
  else next[key] = date;
  return sortedKeys(next);
}

const sortedKeys = (map) => Object.fromEntries(Object.entries(map).sort(([a], [c]) => (a < c ? -1 : a > c ? 1 : 0)));

// What starting a period on `date` would do: the period it moves (key), an error, or the two
// periods it changes (before = the period before, after = the moved one) for a live preview.
export function checkPeriodStart(b, date) {
  if (!isDate(date)) return { key: null, error: 'Pick a date.', before: null, after: null };
  const d = b.settings.startDay;
  const key = nearestPeriodKey(date, d);
  const prev = addMonths(key, -1);
  const prevStart = budgetPeriodStart(b, prev);
  const nextStart = budgetPeriodStart(b, addMonths(key, 1));
  let error = null;
  if (date <= prevStart) error = `The period before starts on ${shortDay(prevStart)}. Pick a later date.`;
  else if (date >= nextStart) error = `The next period starts on ${shortDay(nextStart)}. Pick an earlier date.`;
  if (error) return { key, error, before: null, after: null };
  const trial = { settings: { ...b.settings, periodStarts: withStart(startsOf(b), key, date, d) } };
  return { key, error: null, before: budgetPeriodRange(trial, prev), after: budgetPeriodRange(trial, key) };
}

// Starts the period nearest to `date` on that date. Returns { ok, key, error }.
export function setPeriodStart(b, date) {
  const { key, error } = checkPeriodStart(b, date);
  if (error) return { ok: false, key, error };
  b.settings.periodStarts = withStart(startsOf(b), key, date, b.settings.startDay);
  return { ok: true, key, error: null };
}

// Back to the usual payday for one period.
export function resetPeriodStart(b, key) {
  const next = { ...startsOf(b) };
  delete next[key];
  b.settings.periodStarts = next;
}

// Lenient (a display setting): keeps a one-off start when its key is a month, its value a real
// date other than the usual start, it belongs to that period (nearest rule) and it is after the
// start of the period before; drops the rest. Keys sorted, so running it again changes nothing.
export function normalisePeriodStarts(map, d) {
  if (!isObj(map)) return {};
  const out = {};
  for (const key of Object.keys(map).filter(isMonth).sort()) {
    const date = map[key];
    if (!isDate(date) || date === startOf(key, d) || nearestPeriodKey(date, d) !== key) continue;
    const prev = addMonths(key, -1);
    if (date <= (out[prev] ?? startOf(prev, d))) continue;
    out[key] = date;
  }
  return out;
}
