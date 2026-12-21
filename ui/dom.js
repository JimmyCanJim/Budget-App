// DOM and formatting helpers shared by the views and forms. No app state here.
import * as L from '../logic.js';

export const $ = (sel, root = document) => root.querySelector(sel);

export const esc = (s) =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

export const money = L.formatMoney;

// Optional amount fields: empty or zero -> 0, invalid -> null.
export function amountOrZero(str) {
  const s = String(str ?? '').trim();
  if (s === '' || /^0+([.,]0+)?$/.test(s)) return 0;
  return L.parseAmount(s);
}

export function shortDate(iso) {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(y, m - 1, d).toLocaleDateString('en-ZA', { weekday: 'short', day: 'numeric', month: 'short' });
}

export function longDate(iso) {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(y, m - 1, d).toLocaleDateString('en-ZA', { day: 'numeric', month: 'long', year: 'numeric' });
}

export function dayMonth(iso) {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(y, m - 1, d).toLocaleDateString('en-ZA', { day: 'numeric', month: 'short' });
}

export function relDays(iso) {
  const n = L.daysBetween(L.todayISO(), iso);
  if (n === 0) return 'Today';
  if (n === 1) return 'Tomorrow';
  if (n === -1) return 'Yesterday';
  return n > 0 ? `In ${n} days` : `${-n} days ago`;
}

export function ordinal(n) {
  const s = ['th', 'st', 'nd', 'rd'];
  const v = n % 100;
  return n + (s[(v - 20) % 10] || s[v] || s[0]);
}

let toastTimer;
export function toast(msg) {
  const el = $('#toast');
  el.textContent = msg;
  el.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (el.hidden = true), 3200);
}

export function download(filename, mime, text) {
  const url = URL.createObjectURL(new Blob([text], { type: mime }));
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}

export function options(list, selectedId, labelFn = (x) => x.name) {
  return list.map((x) => `<option value="${esc(x.id)}"${x.id === selectedId ? ' selected' : ''}>${esc(labelFn(x))}</option>`).join('');
}

export function seg(name, value, choices) {
  return `<div class="seg" role="radiogroup">${choices
    .map(
      ([v, label]) =>
        `<input type="radio" id="${name}-${v}" name="${name}" value="${v}"${v === value ? ' checked' : ''}><label for="${name}-${v}">${label}</label>`,
    )
    .join('')}</div>`;
}

export function field(label, inner, name) {
  return `<label class="field"><span>${label}</span>${inner}<span class="err" data-err="${name || ''}"></span></label>`;
}

export const accountName = (b, id) => L.accountById(b, id)?.name ?? 'No account';
export const categoryName = (b, id) => L.categoryById(b, id)?.name ?? 'Uncategorised';

// "Paid from" only matters with the income split on, or when there is more than one account.
export const showsAccount = (b) => b.settings.split || b.accounts.length > 1;

// Period label for the open budget, e.g. "December 2026" or "25 Dec – 24 Jan".
export const periodName = (b, key) => L.periodLabel(key, b.settings.startDay);
