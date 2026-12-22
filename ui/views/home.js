// Home (#overview): the period hero, reminders, income split, category budgets.
import * as L from '../../logic.js';
import { esc, money, moneyParts, emojiDot, relDays, shortDate, periodName } from '../dom.js';
import { budget, viewPeriod } from '../store.js';

function reminderBanners(b) {
  const list = L.visibleReminders(b, L.todayISO());
  if (!list.length) return '';
  return `<div class="reminders">${list
    .map((m) => {
      const desc = L.reminderDescription(b, m);
      return `<div class="card reminder">
        <div class="rem-top"><span class="rem-icon" aria-hidden="true">&#128276;</span>
          <div><strong>${esc(m.title)}</strong>
          <div class="small muted">${esc(relDays(m.date))} &middot; ${esc(shortDate(m.date))}${m.applied ? ' &middot; <span class="badge">Applied</span>' : ''}</div>
          ${desc ? `<div class="small">${esc(desc)}</div>` : ''}</div></div>
        <div class="btn-row"><button class="btn" data-cal="${esc(m.id)}">Add to calendar</button><button class="btn" data-dismiss="${esc(m.id)}">Dismiss</button></div>
      </div>`;
    })
    .join('')}</div>`;
}

function splitCard(b, key) {
  if (!b.settings.split || !b.accounts.length) return '';
  const a = L.allocate(b, key);
  const totalNeed = a.rows.reduce((s, r) => s + r.need + r.extra, 0);

  const warnings = [];
  if (a.income === 0) {
    warnings.push(`<p class="note">No income logged for ${esc(periodName(b, key))} yet. Planned: ${money(totalNeed)} for expenses and extras.</p>`);
  } else if (a.shortfall > 0) {
    warnings.push(`<p class="note bad">&#9888; Income is ${money(a.shortfall)} short of your planned expenses and extras.</p>`);
  }
  if (!a.sharesValid && a.income > 0 && a.remainder > 0) {
    warnings.push(`<p class="note bad">&#9888; Account shares add up to ${a.shareTotal}%, not 100%, so ${money(a.unallocated)} isn't assigned. Fix it in Plan &rarr; Accounts.</p>`);
  }
  if (a.unassignedSpent > 0) {
    warnings.push(`<p class="note">${money(a.unassignedSpent)} of spending has no account.</p>`);
  }

  const rows = a.rows
    .map((r) => {
      const parts = [];
      if (r.need) parts.push(`Expenses ${money(r.coveredNeed)}`);
      if (r.extra) parts.push(`Extra ${money(r.coveredExtra)}`);
      if (r.account.share) parts.push(`${r.account.share}% of rest ${money(r.fromRemainder)}`);
      const pct = r.allocated > 0 ? Math.min(100, (r.spent / r.allocated) * 100) : r.spent > 0 ? 100 : 0;
      const over = r.left < 0;
      const status = over ? 'over' : r.allocated > 0 && r.spent >= r.allocated * 0.9 ? 'near' : '';
      return `<li class="budget-row">
        <div class="row-top"><span><strong>${esc(r.account.name)}</strong></span><span class="amt"><strong>${money(r.allocated)}</strong></span></div>
        ${parts.length ? `<div class="row-sub">${parts.join(' &middot; ')}</div>` : ''}
        ${r.short > 0 ? `<div class="row-sub over">&#9888; Short ${money(r.short)}</div>` : ''}
        <div class="track" role="img" aria-label="${esc(r.account.name)}: spent ${esc(money(r.spent))} of ${esc(money(r.allocated))}"><div class="fill ${status}" style="width:${pct}%"></div></div>
        <div class="row-sub ${over ? 'over' : ''}">Spent ${money(r.spent)} &middot; ${over ? `&#9888; Over by ${money(-r.left)}` : `Left ${money(r.left)}`}</div>
      </li>`;
    })
    .join('');

  return `<h2>Income split</h2><div class="card" data-card="split">${warnings.join('')}<ul class="list">${rows}</ul></div>`;
}

// The gradient summary card in the budget's accent: what is left of this period's income.
// Before W3 (goals) "left" is income minus spending.
function hero(b, sum) {
  const left = sum.income - sum.expense;
  const [rands, cents] = moneyParts(left);
  const today = L.todayISO();
  const range = L.periodRange(viewPeriod, b.settings.startDay);
  const current = today >= range.start && today <= range.end;
  const days = current ? L.daysLeft(today, range) : 0;
  const when = current ? (days === 1 ? 'Last day of this period' : `${days} days left`) : '';
  return `<section class="hero" aria-label="This period">
      <div class="hero-top"><span class="hero-label">Left this period</span>${when ? `<span class="hero-when">${when}</span>` : ''}</div>
      <p class="hero-amount${left < 0 ? ' neg' : ''}">${rands}<span class="hero-cents">${cents}</span></p>
      <div class="hero-tiles">
        <div class="hero-tile"><span class="hero-tile-label">Income</span><span class="hero-tile-value">${money(sum.income)}</span></div>
        <div class="hero-tile"><span class="hero-tile-label">Spent</span><span class="hero-tile-value">${money(sum.expense)}</span></div>
      </div>
    </section>`;
}

// Name and spent on top, the bar, then what is left and the limit underneath.
function categoryRow(r) {
  const status = L.budgetStatus(r);
  const pct = r.budget ? Math.min(100, (r.spent / r.budget) * 100) : 0;
  let left;
  if (status === 'none') left = 'No limit set';
  else if (status === 'over') left = `&#9888; Over by ${money(-r.remaining)}`;
  else left = `${money(r.remaining)} left${status === 'near' ? ', nearly used up' : ''}`;
  return `<li class="budget-row cat-row">
      ${emojiDot(r.category)}
      <div class="cat-main">
        <div class="row-top"><span class="cat-name">${esc(r.category.name)}</span><span class="amt">${money(r.spent)}</span></div>
        ${r.budget ? `<div class="track"><div class="fill ${status}" style="width:${pct}%"></div></div>` : ''}
        <div class="row-sub cat-sub${status === 'over' ? ' over' : ''}"><span>${left}</span>${r.budget ? `<span class="cat-limit">of ${money(r.budget)}</span>` : ''}</div>
      </div>
    </li>`;
}

export function renderHome(view) {
  const b = budget();
  const sum = L.periodSummary(b, viewPeriod);
  const limitRows = sum.byCategory.filter((r) => r.budget > 0 || r.spent > 0);
  const limits = limitRows.length
    ? `<ul class="list">${limitRows.map(categoryRow).join('')}</ul>`
    : `<p class="empty">No limits set yet. Set them in Plan &rarr; Expense categories.</p>`;

  view.innerHTML = `
    ${hero(b, sum)}
    ${reminderBanners(b)}
    ${splitCard(b, viewPeriod)}
    <h2>Category limits</h2>
    <div class="card">${limits}</div>`;
}
