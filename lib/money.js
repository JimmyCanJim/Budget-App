// Money is stored as integer cents.

const moneyFmt = new Intl.NumberFormat('en-ZA', { style: 'currency', currency: 'ZAR' });

export function formatMoney(cents) {
  return moneyFmt.format(cents / 100);
}

// formatMoney split into [whole part, decimal sign and cents] (the hero sets the cents smaller),
// at the decimal sign the formatter really uses. No decimals: [everything, ''].
export function moneyParts(cents, fmt = moneyFmt) {
  const parts = fmt.formatToParts(cents / 100);
  const at = parts.findIndex((p) => p.type === 'decimal');
  const join = (list) => list.map((p) => p.value).join('');
  return at < 0 ? [join(parts), ''] : [join(parts.slice(0, at)), join(parts.slice(at))];
}

// "1234.56", "1234,56", "1 234,56", "R1,234.50" or 0 -> cents (never negative), else null.
function parseCents(input) {
  let s = String(input).replace(/[\sR ]/gi, '');
  if (s.includes(',') && s.includes('.')) s = s.replace(/,/g, '');
  else s = s.replace(',', '.');
  if (!/^\d+(\.\d{1,2})?$/.test(s)) return null;
  return Math.round(parseFloat(s) * 100);
}

// Accepts "1234.56", "1234,56", "1 234,56", "R1,234.50". Returns cents or null (also for 0).
export function parseAmount(input) {
  if (input == null) return null;
  const cents = parseCents(input);
  return cents > 0 ? cents : null;
}

// The same formats with an optional leading minus, and 0 allowed (an account balance): signed
// cents, or null when blank or invalid. "-0" is 0.
export function parseSignedAmount(input) {
  const s = String(input ?? '').trim();
  if (s === '') return null;
  const negative = s.startsWith('-');
  const cents = parseCents(negative ? s.slice(1) : s);
  if (cents === null) return null;
  return negative && cents > 0 ? -cents : cents;
}

// Value for an <input>, e.g. 123450 -> "1234.50"
export function centsToInput(cents) {
  return (cents / 100).toFixed(2);
}
