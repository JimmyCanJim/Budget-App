// Activity (#transactions): the period's transactions grouped by day.
import * as L from '../../logic.js';
import { esc, money, emojiDot, shortDate, accountName, categoryName, showsAccount, periodName } from '../dom.js';
import { budget, viewPeriod } from '../store.js';

// A card payment or draw: neither income nor spending, so the amount has no sign.
function cardMoveRow(b, t) {
  const other = t.transferAccountId ? L.accountById(b, t.transferAccountId) : null;
  const pay = t.type === 'pay';
  return `<li><button class="tx" data-tx="${esc(t.id)}">
      ${emojiDot({ emoji: '💳', color: 'blue' })}
      <span class="tx-main">
        <span class="tx-cat">${pay ? 'Card payment' : 'Card draw'}<span class="badge">${esc(accountName(b, t.accountId))}</span>${other ? `<span class="badge">${pay ? 'from' : 'to'} ${esc(other.name)}</span>` : ''}</span>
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
    if (t.type === 'pay' || t.type === 'draw') {
      html += cardMoveRow(b, t);
      continue;
    }
    const sign = t.type === 'income' ? '+' : '&minus;';
    html += `<li><button class="tx" data-tx="${esc(t.id)}">
      ${emojiDot(L.categoryById(b, t.categoryId))}
      <span class="tx-main">
        <span class="tx-cat">${esc(categoryName(b, t.categoryId))}${t.type === 'expense' && withAccount ? `<span class="badge">${esc(accountName(b, t.accountId))}</span>` : ''}${t.recurringId ? '<span class="badge">Recurring</span>' : ''}</span>
        ${t.note ? `<span class="tx-note">${esc(t.note)}</span>` : ''}
      </span>
      <span class="tx-amt ${t.type}">${sign} ${money(t.amount)}</span>
    </button></li>`;
  }
  html += '</ul></div>';
  view.innerHTML = html;
}
