// Activity (#transactions): the period's transactions grouped by day.
import * as L from '../../logic.js';
import { esc, money, emojiDot, shortDate, accountName, categoryName, showsAccount, periodName, plural } from '../dom.js';
import { budget, viewPeriod } from '../store.js';

// A move between accounts: neither income nor spending, so the amount has no sign. The title only
// describes the sides: to a card = a card payment, from a card = a draw.
function moveRow(b, t) {
  const side = (id) => (id ? accountName(b, id) : 'Not tracked');
  const title = L.isCredit(L.accountById(b, t.toAccountId)) ? 'Card payment' : L.isCredit(L.accountById(b, t.fromAccountId)) ? 'Card draw' : 'Move';
  return `<li><button class="tx" data-tx="${esc(t.id)}">
      ${emojiDot({ emoji: '🔁', color: 'blue' })}
      <span class="tx-main">
        <span class="tx-cat">${title}<span class="badge">${esc(side(t.fromAccountId))} &rarr; ${esc(side(t.toAccountId))}</span></span>
        ${t.note ? `<span class="tx-note">${esc(t.note)}</span>` : ''}
      </span>
      <span class="tx-amt transfer">${money(t.amount)}</span>
    </button></li>`;
}

export function renderActivity(view) {
  const b = budget();
  const txs = L.txInPeriod(b, viewPeriod);
  if (!txs.length) {
    view.innerHTML = `<p class="empty">No transactions in ${esc(periodName(b, viewPeriod))}.<br>Tap + to add one.</p>`;
    return;
  }
  const withAccount = showsAccount(b);
  let html = '';
  let currentDay = null;
  for (const t of txs) {
    if (t.date !== currentDay) {
      if (currentDay) html += '</ul></div>';
      currentDay = t.date;
      html += `<div class="day-head">${esc(shortDate(t.date))}</div><div class="card"><ul class="list">`;
    }
    if (t.type === 'move') {
      html += moveRow(b, t);
      continue;
    }
    const sign = t.type === 'income' ? '+' : '&minus;';
    // A split expense is one row with a neutral dot (like a move) and its number of categories;
    // the parts are in its edit form.
    const split = L.isSplit(t);
    const dot = split ? emojiDot({ emoji: '🧾', color: 'blue' }) : emojiDot(L.categoryById(b, t.categoryId));
    const title = split ? `Split · ${plural(t.parts.length, 'category', 'categories')}` : categoryName(b, t.categoryId);
    html += `<li><button class="tx" data-tx="${esc(t.id)}">
      ${dot}
      <span class="tx-main">
        <span class="tx-cat">${esc(title)}${withAccount && (t.type === 'income' || t.type === 'expense') ? `<span class="badge">${esc(accountName(b, t.accountId))}</span>` : ''}${t.recurringId ? '<span class="badge">Recurring</span>' : ''}</span>
        ${t.note ? `<span class="tx-note">${esc(t.note)}</span>` : ''}
      </span>
      <span class="tx-amt ${t.type}">${sign} ${money(t.amount)}</span>
    </button></li>`;
  }
  html += '</ul></div>';
  view.innerHTML = html;
}
