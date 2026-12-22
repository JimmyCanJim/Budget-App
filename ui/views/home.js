// Home (#overview): the period hero, Left to spend rings, account balances, what you owe,
// reminders, income split, category budgets.
import * as L from '../../logic.js';
import { esc, money, moneyParts, emojiDot, relDays, shortDate, dayMonth, periodName } from '../dom.js';
import { budget, viewPeriod } from '../store.js';

// Rands only ("R 1 234"), for the ring centres and limits.
const rands = (cents) => moneyParts(cents)[0];

// One ring: fills as the limit is spent (accent, amber from 90 %, red when over), what is left (or
// over) in the centre, and the name and limit underneath. The numbers are printed, so the colour
// never carries the status on its own.
function ringTile(r) {
  const over = r.status === 'over';
  const warn = over || r.status === 'near';
  const aria = over ? `${r.name}: ${money(-r.left)} over the ${money(r.limit)} limit` : `${r.name}: ${money(r.left)} left of ${money(r.limit)}`;
  const amount = rands(over ? -r.left : r.left);
  const dash = Math.round(r.pct * 1000) / 10;
  const fill = dash > 0 ? `<circle class="ring-fill" cx="50" cy="50" r="42" pathLength="100" stroke-dasharray="${dash} 100" transform="rotate(-90 50 50)"/>` : '';
  return `<li class="ring-tile" data-status="${r.status}" aria-label="${esc(aria)}">
      <div class="ring">
        <svg viewBox="0 0 100 100" aria-hidden="true"><circle class="ring-track" cx="50" cy="50" r="42"/>${fill}</svg>
        <div class="ring-centre"><span class="ring-amt" style="--len:${amount.length}">${esc(amount)}</span><span class="ring-sub">${over ? 'over' : 'left'}</span></div>
      </div>
      <div class="ring-name">${emojiDot(r, 'sm')}<span>${esc(r.name)}</span></div>
      <div class="ring-limit">${warn ? '&#9888; ' : ''}of ${esc(rands(r.limit))}</div>
    </li>`;
}

// Left to spend for the period on screen. Always shown: it is where Customise lives.
function ringsSection(b, key) {
  const items = L.ringItems(b, key);
  let body;
  if (items.length) body = `<ul class="rings">${items.map(ringTile).join('')}</ul>`;
  else {
    const canPick = L.ringChoices(b).some((c) => !c.disabled);
    const msg = canPick ? 'Nothing tracked here yet. Tap Customise to pick categories.' : 'Set limits in Plan to track them here.';
    body = `<div class="card"><p class="small muted rings-empty">${msg}</p></div>`;
  }
  return `<div class="section-head"><h2>Left to spend</h2><button class="btn link" data-customise="rings">Customise</button></div>${body}`;
}

function payoffLine(s) {
  const e = s.estimate;
  const p = money(s.payment);
  if (e.state === 'clear') return '<p class="debt-line">Nothing owed.</p>';
  if (e.state === 'no-payment') return `<p class="debt-line muted">Set a monthly payment in Plan &rarr; Accounts to see when it's paid off.</p>`;
  if (e.state === 'never') return `<p class="debt-line warn-text">&#9888; ${p} a month doesn't cover the interest (about ${money(e.interest)} a month). The balance won't go down.</p>`;
  if (e.state === 'too-long') return `<p class="debt-line">More than 50 years at ${p} a month.</p>`;
  const when = L.monthLabel(e.payoffMonth, { month: 'short', year: 'numeric' });
  const assume = s.rateBps ? `At ${p} a month and ${L.formatRate(s.rateBps)} a year, with no new spending.` : `At ${p} a month, with no new spending.`;
  return `<p class="debt-line"><strong>Debt-free by ${esc(when)}</strong> &middot; ${s.rateBps ? `${money(e.totalInterest)} interest` : 'no interest'}</p>
      <p class="debt-line small muted">${esc(assume)}</p>`;
}

// One credit account today: what is owed, the limit, what has been paid off since its balance
// date, and when it is paid off at the planned payment.
function debtCard(b, acc, today) {
  const s = L.creditSummary(b, acc, today);
  const top = `<div class="debt-top"><strong class="debt-name">${esc(acc.name)}</strong><span class="badge">Today</span></div>`;
  // Only reachable with hand-edited data: the account dialog requires a balance for a card.
  if (!s) return `<div class="card debt-card" data-debt="${esc(acc.id)}">${top}<p class="debt-line muted">Set the balance owed in Plan &rarr; Accounts.</p></div>`;
  const inCredit = s.balance < 0;
  const [whole, cents] = moneyParts(Math.abs(s.balance));
  let limit = '';
  if (s.limit > 0) {
    if (s.status === 'over') limit = `<p class="debt-line warn-text">&#9888; Over the limit by ${money(s.balance - s.limit)}</p>`;
    else if (s.status === 'near') limit = `<p class="debt-line debt-near">&#9888; ${money(s.available)} available of ${money(s.limit)} limit, nearly used</p>`;
    else limit = `<p class="debt-line muted">${money(s.available)} available of ${money(s.limit)} limit</p>`;
  }
  let paid = '';
  const since = dayMonth(s.openingDate);
  if (s.paidOff < 0) paid = `<p class="debt-line muted">${money(-s.paidOff)} more owed than on ${esc(since)}</p>`;
  else if (s.progress !== null) {
    const pct = Math.floor(s.progress * 100);
    paid = `<div class="debt-paid">
        <div class="row-top"><span>Paid off since ${esc(since)}</span><span class="amt">${money(s.paidOff)} &middot; ${pct}%</span></div>
        <div class="track" role="img" aria-label="Paid off ${pct}% of ${esc(money(s.openingOwed))} since ${esc(since)}"><div class="fill" style="width:${pct}%"></div></div>
      </div>`;
  }
  return `<div class="card debt-card" data-debt="${esc(acc.id)}">
      ${top}
      <div class="debt-figure"><p class="debt-amount">${whole}<span class="debt-cents">${cents}</span></p>${inCredit ? '<span class="debt-incredit">in credit</span>' : ''}</div>
      ${limit}
      ${paid}
      ${payoffLine(s)}
    </div>`;
}

// One account's balance today: a card shows what is owed (or in credit); no balance set shows "Not set".
function accountAmount({ balance, isCredit }) {
  if (balance === null) return '<span class="amt acc-unset">Not set</span>';
  if (isCredit) return balance > 0 ? `<span class="amt acc-good">${money(balance)} in credit</span>` : `<span class="amt">${money(0 - balance)} owed</span>`;
  return `<span class="amt${balance < 0 ? ' acc-neg' : ''}">${money(balance)}</span>`;
}

// Every account's real balance today (whatever period is on screen), and what is available: money in
// the accounts that are not cards, with the cards shown as owed. Always shown: Move money starts here.
function accountsSection(b, today) {
  const o = L.accountsOverview(b, today);
  const rows = o.rows
    .map(
      (r) => `<li><button class="set-row acc-bal" data-acc="${esc(r.account.id)}">
        <span class="acc-name"><span class="acc-title">${esc(r.account.name)}</span>${r.isCredit ? '<span class="small muted">Credit card</span>' : ''}</span>
        ${accountAmount(r)}
      </button></li>`,
    )
    .join('');
  const totals = [];
  // Totals only once an account that is not a card has a balance: before that nothing is known to
  // be available, so the card shows what is owed and the hint.
  if (o.anyNonCreditSet) {
    totals.push(`<div class="row-top acc-total-row"><span>Available today</span><span class="amt${o.available < 0 ? ' acc-neg' : ''}">${money(o.available)}</span></div>`);
    if (o.anyCreditSet) totals.push(`<div class="row-top acc-total-row acc-net"><span>After cards</span><span class="amt">${money(o.net)}</span></div>`);
  }
  if (o.unset > 0) totals.push(`<p class="small muted acc-hint">Tap an account to set its balance. Accounts without one aren't counted.</p>`);
  return `<div class="section-head"><h2>Accounts</h2><button class="btn link" data-move="new">Move money</button></div>
    <div class="card" data-card="accounts"><ul class="list">${rows}</ul><div class="acc-total">${totals.join('')}</div></div>`;
}

// What you owe on every credit account, today (whatever period is on screen).
function debtSection(b, today) {
  const cards = L.creditAccounts(b);
  if (!cards.length) return '';
  return `<h2>What you owe</h2><div class="debts">${cards.map((acc) => debtCard(b, acc, today)).join('')}</div>`;
}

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
  const range = L.budgetPeriodRange(b, viewPeriod);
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

  const today = L.todayISO();
  view.innerHTML = `
    ${hero(b, sum)}
    ${ringsSection(b, viewPeriod)}
    ${accountsSection(b, today)}
    ${debtSection(b, today)}
    ${reminderBanners(b)}
    ${splitCard(b, viewPeriod)}
    <h2>Category limits</h2>
    <div class="card">${limits}</div>`;
}
