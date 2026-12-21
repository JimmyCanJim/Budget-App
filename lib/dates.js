// Dates as local-time ISO strings ('YYYY-MM-DD') and month keys ('YYYY-MM').

export const pad2 = (n) => String(n).padStart(2, '0');

export function todayISO(now = new Date()) {
  return `${now.getFullYear()}-${pad2(now.getMonth() + 1)}-${pad2(now.getDate())}`;
}

export function monthKey(dateISO) {
  return dateISO.slice(0, 7);
}

export function addMonths(key, n) {
  const [y, m] = key.split('-').map(Number);
  const total = y * 12 + (m - 1) + n;
  return `${Math.floor(total / 12)}-${pad2((total % 12) + 1)}`;
}

export function daysInMonth(key) {
  const [y, m] = key.split('-').map(Number);
  return new Date(y, m, 0).getDate();
}

export function monthRange(startKey, endKey) {
  const out = [];
  for (let k = startKey; k <= endKey; k = addMonths(k, 1)) out.push(k);
  return out;
}

export function monthLabel(key, opts = { month: 'long', year: 'numeric' }) {
  const [y, m] = key.split('-').map(Number);
  return new Date(y, m - 1, 1).toLocaleDateString('en-ZA', opts);
}

export function addDays(dateISO, n) {
  const [y, m, d] = dateISO.split('-').map(Number);
  return todayISO(new Date(y, m - 1, d + n));
}

export function daysBetween(fromISO, toISO) {
  const toUTC = (s) => {
    const [y, m, d] = s.split('-').map(Number);
    return Date.UTC(y, m - 1, d);
  };
  return Math.round((toUTC(toISO) - toUTC(fromISO)) / 86400000);
}
