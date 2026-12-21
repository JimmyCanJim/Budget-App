// Money is stored as integer cents.

const moneyFmt = new Intl.NumberFormat('en-ZA', { style: 'currency', currency: 'ZAR' });

export function formatMoney(cents) {
  return moneyFmt.format(cents / 100);
}

// Accepts "1234.56", "1234,56", "1 234,56", "R1,234.50". Returns cents or null.
export function parseAmount(input) {
  if (input == null) return null;
  let s = String(input).replace(/[\sR ]/gi, '');
  if (s.includes(',') && s.includes('.')) s = s.replace(/,/g, '');
  else s = s.replace(',', '.');
  if (!/^\d+(\.\d{1,2})?$/.test(s)) return null;
  const cents = Math.round(parseFloat(s) * 100);
  return cents > 0 ? cents : null;
}

// Value for an <input>, e.g. 123450 -> "1234.50"
export function centsToInput(cents) {
  return (cents / 100).toFixed(2);
}
