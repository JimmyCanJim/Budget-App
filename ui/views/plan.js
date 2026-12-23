// Plan (#plan): budget settings, accounts, categories, recurring items, reminders, backup.
import * as L from '../../logic.js';
import { $, esc, money, emojiDot, plural, shortDate, longDate, relDays, ordinal, toast, download, accountName, categoryName, showsAccount, periodName } from '../dom.js';
import { root, budget, save, refreshAuto, replaceRoot, showCurrentPeriod, rerender, dismissLoadProblem } from '../store.js';

function budgetSection(b) {
  const d = b.settings.startDay;
  const period = d === 1 ? 'Calendar months' : `From the ${ordinal(d)}`;
  return `
    <h2 id="plan-budget">Budget</h2>
    <div class="card">
      <ul class="list">
        <li><button class="set-row" data-budget="edit"><span>Name</span><span class="amt">${esc(b.name)}</span></button></li>
        <li><button class="set-row" data-budget="edit"><span>Colour</span><span class="amt budget-item"><span class="chip-dot" data-accent="${esc(b.settings.accent)}" aria-hidden="true"></span>${esc(L.ACCENTS[b.settings.accent].name)}</span></button></li>
        <li><button class="set-row" data-budget="edit"><span>Period</span><span class="amt">${esc(period)} &middot; ${esc(periodName(b, L.budgetPeriodOf(b, L.todayISO())))}</span></button></li>
        <li><button class="set-row" data-budget="edit"><span>Income split</span><span class="amt">${b.settings.split ? 'On' : 'Off'}</span></button></li>
        <li><button class="set-row" data-budget="edit"><span>Saving rule</span><span class="amt">${esc(L.ruleName(b.settings.rule))}</span></button></li>
      </ul>
      <div class="btn-row">
        <button class="btn" data-budget="edit">Edit budget</button>
        <button class="btn danger" data-budget="delete">Delete budget</button>
      </div>
    </div>`;
}

function accountsSection(b) {
  const split = b.settings.split;
  const shareTotal = b.accounts.reduce((s, a) => s + a.share, 0);
  const today = L.todayISO();
  const anyCredit = b.accounts.some(L.isCredit);
  const anyUnset = b.accounts.some((a) => !a.opening);
  // Second line: the balance today (a card: what is owed), or that it is not set yet.
  const balanceLine = (a) => {
    const balance = L.accountBalance(b, a, today);
    let text;
    if (L.isCredit(a)) text = `Credit &middot; ${balance === null ? 'balance not set' : balance > 0 ? `${money(balance)} in credit` : `${money(0 - balance)} owed`}`;
    else text = balance === null ? 'Balance not set' : `Balance ${money(balance)}`;
    return `<br><span class="small muted">${text}</span>`;
  };
  const hint = anyUnset ? 'Tap an account to set its balance on a date.' : anyCredit ? '' : 'Switch on Credit card or loan in an account to track what you owe.';
  const rows = b.accounts
    .map((a, i) => {
      const bits = [];
      if (a.extra) bits.push(`+${money(a.extra)}`);
      bits.push(`${a.share}% of rest`);
      return `<li class="acc-row">
        <button class="set-row" data-acc="${esc(a.id)}"><span>${split ? `${i + 1}. ` : ''}${esc(a.name)}${balanceLine(a)}</span><span class="amt">${split ? bits.join(' &middot; ') : ''}</span></button>
        ${
          split
            ? `<span class="move">
          <button class="icon-btn sm" data-up="${esc(a.id)}" aria-label="Move ${esc(a.name)} up" ${i === 0 ? 'disabled' : ''}>&#8593;</button>
          <button class="icon-btn sm" data-down="${esc(a.id)}" aria-label="Move ${esc(a.name)} down" ${i === b.accounts.length - 1 ? 'disabled' : ''}>&#8595;</button>
        </span>`
            : ''
        }
      </li>`;
    })
    .join('');
  return `
    <h2>Accounts</h2>
    <div class="card">
      ${split ? `<p class="small muted" style="margin-top:0">Income is split in this order: each account's planned expenses (top to bottom), then each extra fixed amount, then the rest by %.</p>` : ''}
      <ul class="list">${rows}</ul>
      ${split ? `<p class="small ${shareTotal === 100 ? 'muted' : 'warn-text'}">${shareTotal === 100 ? 'Shares of the rest total 100%.' : `&#9888; Shares of the rest total ${shareTotal}%, they need to add up to 100%.`}</p>` : ''}
      ${hint ? `<p class="small muted">${hint}</p>` : ''}
      <div class="btn-row"><button class="btn" data-add="account">Add account</button></div>
    </div>`;
}

export function renderPlan(view) {
  const b = budget();
  const withAccount = showsAccount(b);

  const catRows = (kind) =>
    L.categoriesOfKind(b, kind)
      .map(
        (c) => {
          // Spending: the limit and the account it is paid from; income: the account it is paid into.
          const parts = kind === 'expense' ? [c.budget ? money(c.budget) : 'No limit'] : [];
          if (withAccount) parts.push(esc(accountName(b, c.accountId)));
          return `<li><button class="set-row" data-cat="${esc(c.id)}"><span class="budget-item">${emojiDot(c)}${esc(c.name)}</span><span class="amt">${parts.join(' &middot; ')}</span></button></li>`;
        },
      )
      .join('');

  const recurring = b.recurring.length
    ? `<ul class="list">${b.recurring
        .map((r) => {
          const pending = b.reminders.find((m) => m.recurringId === r.id && !m.applied && m.newAmount);
          const where = r.type === 'expense' ? (withAccount ? ` &middot; ${esc(accountName(b, r.accountId))}` : '') : ' &middot; income';
          return `<li><button class="set-row" data-rec="${esc(r.id)}">
            <span>${esc(r.note)}<br><span class="small muted">${esc(categoryName(b, r.categoryId))}${where} &middot; ${ordinal(r.day)}${pending ? ` &middot; ${money(pending.newAmount)} from ${esc(shortDate(pending.date))}` : ''}</span></span>
            <span class="amt">${money(r.amount)}</span></button></li>`;
        })
        .join('')}</ul>`
    : `<p class="small muted">None yet. Add your salary, debit orders and subscriptions.</p>`;

  const reminders = b.reminders.length
    ? `<ul class="list">${[...b.reminders]
        .sort((a, c) => (a.date < c.date ? -1 : 1))
        .map(
          (m) => `<li><button class="set-row" data-rem="${esc(m.id)}">
            <span>${esc(m.title)}<br><span class="small muted">${esc(shortDate(m.date))} &middot; ${esc(relDays(m.date))}${m.applied ? ' &middot; applied' : ''}</span></span>
            <span class="amt">${m.newAmount ? money(m.newAmount) : m.amount ? money(m.amount) : ''}</span></button></li>`,
        )
        .join('')}</ul>`
    : `<p class="small muted">None yet. E.g. a student discount that ends, a licence renewal or an annual fee.</p>`;

  view.innerHTML = `
    ${budgetSection(b)}
    ${accountsSection(b)}

    <h2>Expense categories</h2>
    <div class="card"><ul class="list">${catRows('expense')}</ul>
      <div class="btn-row"><button class="btn" data-add="category-expense">Add category</button><button class="btn" data-add="already-spent">Add already spent</button></div></div>

    <h2>Income categories</h2>
    <div class="card"><ul class="list">${catRows('income')}</ul>
      <div class="btn-row"><button class="btn" data-add="category-income">Add category</button></div></div>

    <h2>Recurring</h2>
    <div class="card">${recurring}
      <div class="btn-row"><button class="btn" data-add="recurring">Add recurring item</button></div></div>

    <h2>Reminders</h2>
    <div class="card">${reminders}
      <div class="btn-row"><button class="btn" data-add="reminder">Add reminder</button></div></div>

    <h2>Backup</h2>
    <div class="card">
      <p class="small muted" style="margin-top:0">Your data is stored only on this phone. If the app or browser data is deleted, it is gone. Export a backup now and then: it holds all your budgets. Export CSV gives this budget's transactions.<br>Last backup: ${root.lastBackup ? esc(longDate(root.lastBackup)) : 'never'}.</p>
      <div class="btn-row">
        <button class="btn primary" data-backup="json">Export backup</button>
        <button class="btn" data-backup="csv">Export CSV</button>
        <button class="btn" data-backup="import">Restore backup</button>
        <button class="btn danger" data-backup="erase">Erase all</button>
      </div>
    </div>`;
}

export function deleteActiveBudget() {
  const b = budget();
  if (root.budgets.length === 1) {
    toast('You need at least one budget.');
    return;
  }
  if (!confirm(`Delete '${b.name}' and its ${plural(b.transactions.length, 'transaction')}? Export a backup first if you might want it.`)) return;
  L.deleteBudget(root, b.id);
  showCurrentPeriod();
  save();
  toast(`Deleted '${b.name}'.`);
  rerender();
}

export function backupAction(kind) {
  const today = L.todayISO();
  if (kind === 'json') {
    root.lastBackup = today;
    save();
    download(`budget-backup-${today}.json`, 'application/json', L.exportRoot(root));
    rerender();
  } else if (kind === 'csv') {
    const b = budget();
    download(`budget-${L.budgetSlug(b.name)}-transactions-${today}.csv`, 'text/csv', L.toCSV(b));
  } else if (kind === 'import') {
    $('#import-file').click();
  } else if (kind === 'erase') {
    if (!confirm('Erase ALL budget data on this phone? Export a backup first if you might want it back.')) return;
    if (!confirm('Really erase everything? This cannot be undone.')) return;
    L.eraseAllKeys(localStorage);
    dismissLoadProblem(); // any unreadable data went with the other keys
    replaceRoot(L.freshRoot());
    save();
    toast('All data erased.');
    rerender();
  }
}

// v2 or v3 backup: replaces everything. v1 backup: added as a new budget, nothing is wiped.
// With no budgets yet (the setup wizard's "Restore a backup") nothing can be lost, so no confirm.
export async function importFile(file) {
  try {
    // res.kind is 'v1' (one budget to add) or 'v2' for any whole-root backup, v3 included: the name
    // means "replaces the root" (kept from the v2 app), and res.root is always upgraded to v3.
    const res = L.restoreBackup(root, JSON.parse(await file.text()));
    const hasBudgets = root.budgets.length > 0;
    if (hasBudgets && res.kind === 'v1' && !confirm(`Add this backup as a new budget '${res.budget.name}'? Your other budgets stay.`)) return;
    if (hasBudgets && res.kind === 'v2') {
      const n = res.root.budgets.length;
      const txCount = res.root.budgets.reduce((s, x) => s + x.transactions.length, 0);
      if (!confirm(`Restore this backup? It replaces everything on this phone (${plural(n, 'budget')}, ${plural(txCount, 'transaction')}).`)) return;
    }
    const before = root;
    replaceRoot(res.root);
    refreshAuto();
    if (!save()) {
      // Not saved (save() has said why): keep what was there, so the app never runs on data
      // that exists only in memory.
      replaceRoot(before);
      rerender();
      return;
    }
    toast(res.kind === 'v1' ? `Added '${res.budget.name}'.` : 'Backup restored.');
    rerender();
  } catch (err) {
    toast(err instanceof SyntaxError ? 'That file is not valid JSON.' : err.message);
  }
}
