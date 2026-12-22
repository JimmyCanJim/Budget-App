// DOM and formatting helpers shared by the views and forms. No app state here.
import * as L from '../logic.js';

export const $ = (sel, root = document) => root.querySelector(sel);

export const esc = (s) =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

export const money = L.formatMoney;

// "R 12 732" and ",00": the hero sets the cents smaller.
export const moneyParts = L.moneyParts;

// "1 transaction", "2 transactions".
export const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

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

// The toast is a manual popover so it shows in the top layer, above an open dialog or the
// setup wizard (re-showing it moves it above whatever opened since). An open modal dialog makes
// the rest of the page inert, which would also hide the toast from screen readers, so the toast
// lives in the topmost modal dialog while one is open and moves back out when that dialog
// closes. Without popover support it falls back to the hidden attribute.
let toastTimer;

function placeToast() {
  const el = $('#toast');
  const host = [...document.querySelectorAll('dialog:modal')].at(-1) || document.body;
  if (el.parentElement === host) return;
  const showing = el.matches(':popover-open');
  if (showing) el.hidePopover();
  el.parentElement.removeEventListener('close', placeToast);
  host.append(el);
  if (showing) el.showPopover();
  // While the toast lives in a dialog it moves on when that dialog closes (a required wizard that
  // reopens itself keeps it).
  if (host !== document.body) host.addEventListener('close', placeToast);
}

export function toast(msg) {
  const el = $('#toast');
  el.textContent = msg;
  el.hidden = false;
  if (el.showPopover) {
    if (el.matches(':popover-open')) el.hidePopover();
    placeToast();
    el.showPopover();
  }
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    if (el.showPopover && el.matches(':popover-open')) el.hidePopover();
    el.hidden = true;
  }, 3200);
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

// A category's emoji in a circle tinted with its colour (decorative: the name is always next to it).
export const emojiDot = (c, extra = '') =>
  `<span class="emoji-dot${extra ? ` ${extra}` : ''}" data-color="${esc(c?.color ?? 'blue')}" aria-hidden="true">${esc(c?.emoji ?? '🏷️')}</span>`;

export const accountName = (b, id) => L.accountById(b, id)?.name ?? 'No account';
export const categoryName = (b, id) => L.categoryById(b, id)?.name ?? 'Uncategorised';

// "Paid from" / "Paid into" only matter with the income split on, or when there is more than one account.
export const showsAccount = (b) => b.settings.split || b.accounts.length > 1;

// Period label for the open budget (one-off starts included), e.g. "December 2026" or "25 Dec – 24 Jan".
export const periodName = (b, key) => L.budgetPeriodLabel(b, key);
