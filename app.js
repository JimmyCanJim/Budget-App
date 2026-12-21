import * as L from './logic.js';

// ---------- State ----------

let state = L.loadState(localStorage);
let viewMonth = L.monthKey(L.todayISO());
let tab = 'overview';

const $ = (sel, root = document) => root.querySelector(sel);
const view = $('#view');
const dlg = $('#dlg');
const dlgForm = $('#dlg-form');

function save() {
  try {
    L.saveState(localStorage, state);
  } catch {
    toast('Could not save. Your phone storage may be full.');
  }
}

// Generates due recurring transactions, then bakes in due price changes (order matters).
function refreshAuto() {
  const today = L.todayISO();
  const added = L.applyRecurring(state, today);
  const applied = L.applyReminders(state, today);
  if (added || applied.length) save();
}

// ---------- Helpers ----------

const esc = (s) =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

const money = L.formatMoney;

function amountOrZero(str) {
  const s = String(str ?? '').trim();
  if (s === '' || /^0+([.,]0+)?$/.test(s)) return 0;
  return L.parseAmount(s);
}

function shortDate(iso) {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(y, m - 1, d).toLocaleDateString('en-ZA', { weekday: 'short', day: 'numeric', month: 'short' });
}

function longDate(iso) {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(y, m - 1, d).toLocaleDateString('en-ZA', { day: 'numeric', month: 'long', year: 'numeric' });
}

function relDays(iso) {
  const n = L.daysBetween(L.todayISO(), iso);
  if (n === 0) return 'Today';
  if (n === 1) return 'Tomorrow';
  if (n === -1) return 'Yesterday';
  return n > 0 ? `In ${n} days` : `${-n} days ago`;
}

function ordinal(n) {
  const s = ['th', 'st', 'nd', 'rd'];
  const v = n % 100;
  return n + (s[(v - 20) % 10] || s[v] || s[0]);
}

let toastTimer;
function toast(msg) {
  const el = $('#toast');
  el.textContent = msg;
  el.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (el.hidden = true), 3200);
}

function download(filename, mime, text) {
  const url = URL.createObjectURL(new Blob([text], { type: mime }));
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}

const accountName = (id) => L.accountById(state, id)?.name ?? 'No account';
const categoryName = (id) => L.categoryById(state, id)?.name ?? 'Uncategorised';

function options(list, selectedId, labelFn = (x) => x.name) {
  return list.map((x) => `<option value="${esc(x.id)}"${x.id === selectedId ? ' selected' : ''}>${esc(labelFn(x))}</option>`).join('');
}

function seg(name, value, choices) {
  return `<div class="seg" role="radiogroup">${choices
    .map(
      ([v, label]) =>
        `<input type="radio" id="${name}-${v}" name="${name}" value="${v}"${v === value ? ' checked' : ''}><label for="${name}-${v}">${label}</label>`,
    )
    .join('')}</div>`;
}

function field(label, inner, name) {
  return `<label class="field"><span>${label}</span>${inner}<span class="err" data-err="${name || ''}"></span></label>`;
}

// ---------- Dialog ----------

// opts: { title, body, saveLabel, onSave(form) -> string|{field,msg}|void, onDelete?, deleteLabel?, onReady?(form) }
function openDialog(opts) {
  dlgForm.innerHTML = `
    <h3>${esc(opts.title)}</h3>
    ${opts.body}
    <div class="dlg-actions">
      ${opts.onDelete ? `<button type="button" class="btn danger" data-act="delete">${opts.deleteLabel || 'Delete'}</button><span class="spacer"></span>` : ''}
      <button type="button" class="btn" data-act="cancel">Cancel</button>
      <button type="submit" class="btn primary">${opts.saveLabel || 'Save'}</button>
    </div>`;
  dlgForm.onsubmit = (e) => {
    e.preventDefault();
    dlgForm.querySelectorAll('.err').forEach((el) => (el.textContent = ''));
    const err = opts.onSave(dlgForm);
    if (err) {
      const fieldName = typeof err === 'object' ? err.field : '';
      const msg = typeof err === 'object' ? err.msg : err;
      const slot = dlgForm.querySelector(`[data-err="${fieldName}"]`) || dlgForm.querySelector('.err');
      if (slot) slot.textContent = msg;
      else toast(msg);
      return;
    }
    dlg.close();
    save();
    render();
  };
  dlgForm.querySelector('[data-act="cancel"]').onclick = () => dlg.close();
  const del = dlgForm.querySelector('[data-act="delete"]');
  if (del) {
    del.onclick = () => {
      if (opts.onDelete() === false) return;
      dlg.close();
      save();
      render();
    };
  }
  opts.onReady?.(dlgForm);
  dlg.showModal();
  const first = dlgForm.querySelector('input:not([type="radio"]), select');
  if (first && !('ontouchstart' in window)) first.focus();
}

// ---------- Transaction form ----------

function openTransaction(tx) {
  const isEdit = Boolean(tx);
  const today = L.todayISO();
  const defaultDate = L.monthKey(today) === viewMonth ? today : `${viewMonth}-01`;
  const t = tx || { type: 'expense', amount: 0, categoryId: null, accountId: null, date: defaultDate, note: '' };

  openDialog({
    title: isEdit ? 'Edit transaction' : 'Add transaction',
    body: `
      ${seg('type', t.type, [['expense', 'Expense'], ['income', 'Income']])}
      ${field('Amount (R)', `<input name="amount" inputmode="decimal" autocomplete="off" placeholder="0.00" value="${t.amount ? L.centsToInput(t.amount) : ''}">`, 'amount')}
      ${field('Category', `<select name="categoryId"></select>`, 'categoryId')}
      <div data-only="expense">${field('Paid from account', `<select name="accountId">${options(state.accounts, t.accountId)}</select>`)}</div>
      ${field('Date', `<input name="date" type="date" value="${esc(t.date)}">`, 'date')}
      ${field('Note (optional)', `<input name="note" maxlength="80" value="${esc(t.note)}">`)}
      ${tx?.recurringId ? '<p class="small muted">Added automatically from a recurring item.</p>' : ''}`,
    onReady(form) {
      const fillCategories = (keepId) => {
        const type = form.type.value;
        const cats = L.categoriesOfKind(state, type);
        form.categoryId.innerHTML = options(cats, keepId);
        form.querySelector('[data-only="expense"]').hidden = type !== 'expense';
        if (!isEdit || type !== t.type) syncAccount();
      };
      const syncAccount = () => {
        const cat = L.categoryById(state, form.categoryId.value);
        if (cat?.accountId) form.accountId.value = cat.accountId;
      };
      form.querySelectorAll('input[name="type"]').forEach((r) => (r.onchange = () => fillCategories(null)));
      form.categoryId.onchange = syncAccount;
      fillCategories(t.categoryId);
      if (!isEdit) syncAccount();
    },
    onSave(form) {
      const amount = L.parseAmount(form.amount.value);
      if (!amount) return { field: 'amount', msg: 'Enter an amount, e.g. 150 or 150,50.' };
      if (!form.date.value) return { field: 'date', msg: 'Pick a date.' };
      if (!form.categoryId.value) return { field: 'categoryId', msg: 'Pick a category.' };
      const type = form.type.value;
      const data = {
        type,
        amount,
        categoryId: form.categoryId.value,
        accountId: type === 'expense' ? form.accountId.value : null,
        date: form.date.value,
        note: form.note.value.trim(),
      };
      if (isEdit) Object.assign(tx, data);
      else state.transactions.push({ id: L.uid(), ...data });
      viewMonth = L.monthKey(data.date);
    },
    onDelete: isEdit
      ? () => {
          if (!confirm('Delete this transaction?')) return false;
          state.transactions = state.transactions.filter((x) => x.id !== tx.id);
        }
      : null,
  });
}

// ---------- Account form ----------

function openAccount(acc) {
  const isEdit = Boolean(acc);
  const a = acc || { name: '', extra: 0, share: 0 };
  const othersShare = state.accounts.filter((x) => x.id !== a.id).reduce((s, x) => s + x.share, 0);
  openDialog({
    title: isEdit ? 'Edit account' : 'Add account',
    body: `
      ${field('Name', `<input name="name" maxlength="40" value="${esc(a.name)}" placeholder="e.g. Credit card">`, 'name')}
      ${field('Extra fixed amount each month (R, optional)', `<input name="extra" inputmode="decimal" placeholder="0" value="${a.extra ? L.centsToInput(a.extra) : ''}">`, 'extra')}
      ${field('Share of what is left (%)', `<input name="share" inputmode="numeric" placeholder="0" value="${a.share || ''}">`, 'share')}
      <p class="small muted">Order of the split: planned expenses for this account's categories, then the extra fixed amount, then this % of whatever income is left. Other accounts already take ${othersShare}% of the remainder.</p>`,
    onSave(form) {
      const name = form.name.value.trim();
      if (!name) return { field: 'name', msg: 'Give the account a name.' };
      const extra = amountOrZero(form.extra.value);
      if (extra == null) return { field: 'extra', msg: 'Enter an amount, or leave it empty.' };
      const shareStr = form.share.value.trim();
      const share = shareStr === '' ? 0 : Number(shareStr);
      if (!Number.isInteger(share) || share < 0 || share > 100) return { field: 'share', msg: 'Use a whole number from 0 to 100.' };
      if (isEdit) Object.assign(acc, { name, extra, share });
      else state.accounts.push({ id: L.uid(), name, extra, share });
    },
    onDelete: isEdit
      ? () => {
          if (state.accounts.length === 1) {
            toast('You need at least one account.');
            return false;
          }
          const fallback = state.accounts.find((x) => x.id !== acc.id);
          if (!confirm(`Delete "${acc.name}"? Its categories and expenses move to "${fallback.name}".`)) return false;
          L.deleteAccount(state, acc.id);
        }
      : null,
  });
}

// ---------- Category form ----------

function openCategory(cat, kindForNew = 'expense') {
  const isEdit = Boolean(cat);
  const c = cat || { name: '', kind: kindForNew, budget: 0, accountId: state.accounts[0]?.id };
  openDialog({
    title: isEdit ? 'Edit category' : 'Add category',
    body: `
      ${isEdit ? '' : seg('kind', c.kind, [['expense', 'Expense'], ['income', 'Income']])}
      ${field('Name', `<input name="name" maxlength="40" value="${esc(c.name)}">`, 'name')}
      <div data-only="expense">
        ${field('Monthly budget (R, optional)', `<input name="budget" inputmode="decimal" placeholder="0" value="${c.budget ? L.centsToInput(c.budget) : ''}">`, 'budget')}
        ${field('Paid from account', `<select name="accountId">${options(state.accounts, c.accountId)}</select>`)}
        <p class="small muted">The budget (or this category's recurring bills, if higher) is reserved from this account's share of your income.</p>
      </div>`,
    onReady(form) {
      const sync = () => {
        const kind = isEdit ? c.kind : form.kind.value;
        form.querySelector('[data-only="expense"]').hidden = kind !== 'expense';
      };
      form.querySelectorAll('input[name="kind"]').forEach((r) => (r.onchange = sync));
      sync();
    },
    onSave(form) {
      const name = form.name.value.trim();
      if (!name) return { field: 'name', msg: 'Give the category a name.' };
      const kind = isEdit ? c.kind : form.kind.value;
      const budget = kind === 'expense' ? amountOrZero(form.budget.value) : 0;
      if (budget == null) return { field: 'budget', msg: 'Enter an amount, or leave it empty.' };
      const accountId = kind === 'expense' ? form.accountId.value : null;
      if (isEdit) Object.assign(cat, { name, budget, accountId });
      else state.categories.push({ id: L.uid(), name, kind, budget, accountId });
    },
    onDelete: isEdit
      ? () => {
          const res = L.deleteCategory(structuredClone(state), cat.id);
          if (!res.ok) {
            toast(res.error);
            return false;
          }
          if (!confirm(`Delete "${cat.name}"? Its transactions move to "${res.movedTo.name}".`)) return false;
          L.deleteCategory(state, cat.id);
        }
      : null,
  });
}

// ---------- Recurring form ----------

function openRecurring(rec) {
  const isEdit = Boolean(rec);
  const r = rec || { type: 'expense', amount: 0, categoryId: null, accountId: null, note: '', day: 1 };
  openDialog({
    title: isEdit ? 'Edit recurring item' : 'Add recurring item',
    body: `
      ${seg('type', r.type, [['expense', 'Bill / debit order'], ['income', 'Income']])}
      ${field('Name', `<input name="note" maxlength="60" value="${esc(r.note)}" placeholder="e.g. Netflix, Salary">`, 'note')}
      ${field('Amount (R)', `<input name="amount" inputmode="decimal" placeholder="0.00" value="${r.amount ? L.centsToInput(r.amount) : ''}">`, 'amount')}
      ${field('Category', `<select name="categoryId"></select>`, 'categoryId')}
      <div data-only="expense">${field('Paid from account', `<select name="accountId">${options(state.accounts, r.accountId)}</select>`)}</div>
      ${field('Day of the month', `<input name="day" inputmode="numeric" value="${r.day}">`, 'day')}
      <p class="small muted">Added automatically on this day every month${isEdit ? '' : ', starting this month'}. For days past the end of a short month, it is added on the last day.</p>`,
    onReady(form) {
      const fill = (keepId) => {
        const type = form.type.value;
        form.categoryId.innerHTML = options(L.categoriesOfKind(state, type), keepId);
        form.querySelector('[data-only="expense"]').hidden = type !== 'expense';
        sync();
      };
      const sync = () => {
        const cat = L.categoryById(state, form.categoryId.value);
        if (cat?.accountId && !isEdit) form.accountId.value = cat.accountId;
      };
      form.querySelectorAll('input[name="type"]').forEach((x) => (x.onchange = () => fill(null)));
      form.categoryId.onchange = sync;
      fill(r.categoryId);
    },
    onSave(form) {
      const note = form.note.value.trim();
      if (!note) return { field: 'note', msg: 'Give it a name.' };
      const amount = L.parseAmount(form.amount.value);
      if (!amount) return { field: 'amount', msg: 'Enter an amount.' };
      const day = Number(form.day.value);
      if (!Number.isInteger(day) || day < 1 || day > 31) return { field: 'day', msg: 'Use a day from 1 to 31.' };
      const type = form.type.value;
      const data = {
        type,
        note,
        amount,
        day,
        categoryId: form.categoryId.value,
        accountId: type === 'expense' ? form.accountId.value : null,
      };
      if (isEdit) Object.assign(rec, data);
      else state.recurring.push({ id: L.uid(), ...data, startMonth: L.monthKey(L.todayISO()), generated: [] });
      refreshAuto();
    },
    onDelete: isEdit
      ? () => {
          if (!confirm(`Stop "${rec.note}"? Transactions already added stay.`)) return false;
          L.deleteRecurring(state, rec.id);
        }
      : null,
  });
}

// ---------- Reminder form ----------

function openReminder(rem) {
  const isEdit = Boolean(rem);
  const m = rem || { title: '', date: '', leadDays: 14, amount: null, recurringId: null, newAmount: null, newNote: null, applied: false, dismissed: false };
  const bills = state.recurring;
  openDialog({
    title: isEdit ? 'Edit reminder' : 'Add reminder',
    body: `
      ${field('What to remember', `<input name="title" maxlength="80" value="${esc(m.title)}" placeholder="e.g. YouTube student discount ends">`, 'title')}
      ${field('Date', `<input name="date" type="date" value="${esc(m.date)}">`, 'date')}
      ${field('Warn me this many days before', `<input name="leadDays" inputmode="numeric" value="${m.leadDays}">`, 'leadDays')}
      ${field(
        'Change a recurring item on this date?',
        `<select name="recurringId" ${m.applied ? 'disabled' : ''}><option value="">No, just remind me</option>${options(bills, m.recurringId, (r) => `${r.note} (${money(r.amount)})`)}</select>`,
      )}
      <div data-linked="yes">
        ${field('New amount from this date (R)', `<input name="newAmount" inputmode="decimal" ${m.applied ? 'disabled' : ''} value="${m.newAmount ? L.centsToInput(m.newAmount) : ''}">`, 'newAmount')}
        ${field('New name (optional)', `<input name="newNote" maxlength="60" ${m.applied ? 'disabled' : ''} value="${esc(m.newNote)}" placeholder="e.g. YouTube Music">`)}
        ${m.applied ? `<p class="small muted">Already applied on ${esc(longDate(m.date))}.</p>` : '<p class="small muted">On this date the recurring item switches to the new amount automatically. Months from then on are planned with the new amount.</p>'}
      </div>
      <div data-linked="no">
        ${field('Amount to expect (R, optional)', `<input name="amount" inputmode="decimal" value="${m.amount ? L.centsToInput(m.amount) : ''}">`, 'amount')}
      </div>`,
    onReady(form) {
      const sync = () => {
        const linked = Boolean(form.recurringId.value);
        form.querySelector('[data-linked="yes"]').hidden = !linked;
        form.querySelector('[data-linked="no"]').hidden = linked;
      };
      form.recurringId.onchange = sync;
      sync();
    },
    onSave(form) {
      const title = form.title.value.trim();
      if (!title) return { field: 'title', msg: 'Describe the reminder.' };
      if (!form.date.value) return { field: 'date', msg: 'Pick a date.' };
      const leadDays = Number(form.leadDays.value || 0);
      if (!Number.isInteger(leadDays) || leadDays < 0 || leadDays > 365) return { field: 'leadDays', msg: 'Use a whole number of days (0-365).' };
      const data = { title, date: form.date.value, leadDays };
      if (!m.applied) {
        const recurringId = form.recurringId.value || null;
        if (recurringId) {
          const newAmount = L.parseAmount(form.newAmount.value);
          if (!newAmount) return { field: 'newAmount', msg: 'Enter the new amount.' };
          Object.assign(data, { recurringId, newAmount, newNote: form.newNote.value.trim() || null, amount: null });
        } else {
          const amount = amountOrZero(form.amount.value);
          if (amount == null) return { field: 'amount', msg: 'Enter an amount, or leave it empty.' };
          Object.assign(data, { recurringId: null, newAmount: null, newNote: null, amount: amount || null });
        }
      }
      if (isEdit) {
        Object.assign(rem, data);
        if (L.addDays(rem.date, -rem.leadDays) > L.todayISO()) rem.dismissed = false;
      } else state.reminders.push({ id: L.uid(), applied: false, dismissed: false, ...data });
      refreshAuto();
    },
    onDelete: isEdit
      ? () => {
          if (!confirm('Delete this reminder?' + (m.recurringId && !m.applied ? ' The scheduled price change is cancelled.' : ''))) return false;
          state.reminders = state.reminders.filter((x) => x.id !== rem.id);
        }
      : null,
  });
}

function reminderCalendar(m) {
  const safe = m.title.replace(/[^\w-]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'reminder';
  download(`${safe}.ics`, 'text/calendar', L.toICS(state, m));
}

// ---------- Views ----------

function renderReminderBanners() {
  const list = L.visibleReminders(state, L.todayISO());
  if (!list.length) return '';
  return `<div class="reminders">${list
    .map((m) => {
      const desc = L.reminderDescription(state, m);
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

function renderSplit(sum) {
  const a = L.allocate(state, viewMonth);
  const totalNeed = a.rows.reduce((s, r) => s + r.need + r.extra, 0);
  if (!state.accounts.length) return '';

  const warnings = [];
  if (a.income === 0) {
    warnings.push(`<p class="note">No income logged for ${esc(L.monthLabel(viewMonth, { month: 'long' }))} yet. Planned: ${money(totalNeed)} for expenses and extras.</p>`);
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

  return `<h2>Income split</h2><div class="card">${warnings.join('')}<ul class="list">${rows}</ul></div>`;
}

function renderOverview() {
  const sum = L.monthSummary(state, viewMonth);
  const left = sum.income - sum.expense;
  const budgetRows = sum.byCategory.filter((r) => r.budget > 0 || r.spent > 0);

  const budgets = budgetRows.length
    ? `<ul class="list">${budgetRows
        .map((r) => {
          const status = L.budgetStatus(r);
          const pct = r.budget ? Math.min(100, (r.spent / r.budget) * 100) : 0;
          let sub;
          if (status === 'none') sub = `<div class="row-sub">No budget set</div>`;
          else if (status === 'over') sub = `<div class="row-sub over">&#9888; Over by ${money(-r.remaining)}</div>`;
          else sub = `<div class="row-sub">${money(r.remaining)} left${status === 'near' ? ' &middot; nearly used up' : ''}</div>`;
          return `<li class="budget-row">
            <div class="row-top"><span>${esc(r.category.name)}</span><span class="amt">${money(r.spent)}${r.budget ? ` <span class="muted">/ ${money(r.budget)}</span>` : ''}</span></div>
            ${r.budget ? `<div class="track"><div class="fill ${status}" style="width:${pct}%"></div></div>` : ''}
            ${sub}
          </li>`;
        })
        .join('')}</ul>`
    : `<p class="empty">No budgets yet. Set monthly limits in Plan &rarr; Categories.</p>`;

  view.innerHTML = `
    ${renderReminderBanners()}
    <div class="tiles">
      <div class="card tile wide"><span class="label">Left this month</span><span class="value ${left < 0 ? 'neg' : ''}">${money(left)}</span></div>
      <div class="card tile"><span class="label">Income</span><span class="value">${money(sum.income)}</span></div>
      <div class="card tile"><span class="label">Spent</span><span class="value">${money(sum.expense)}</span></div>
    </div>
    ${renderSplit(sum)}
    <h2>Budgets</h2>
    <div class="card">${budgets}</div>`;
}

function renderTransactions() {
  const txs = L.transactionsInMonth(state, viewMonth);
  if (!txs.length) {
    view.innerHTML = `<p class="empty">No transactions in ${esc(L.monthLabel(viewMonth))}.<br>Tap + to add one.</p>`;
    return;
  }
  let html = '';
  let currentDay = null;
  for (const t of txs) {
    if (t.date !== currentDay) {
      if (currentDay) html += '</ul></div>';
      currentDay = t.date;
      html += `<div class="day-head">${esc(shortDate(t.date))}</div><div class="card"><ul class="list">`;
    }
    const sign = t.type === 'income' ? '+' : '&minus;';
    html += `<li><button class="tx" data-tx="${esc(t.id)}">
      <span class="tx-main">
        <span class="tx-cat">${esc(categoryName(t.categoryId))}${t.type === 'expense' ? `<span class="badge">${esc(accountName(t.accountId))}</span>` : ''}${t.recurringId ? '<span class="badge">Recurring</span>' : ''}</span>
        ${t.note ? `<span class="tx-note">${esc(t.note)}</span>` : ''}
      </span>
      <span class="tx-amt ${t.type}">${sign} ${money(t.amount)}</span>
    </button></li>`;
  }
  html += '</ul></div>';
  view.innerHTML = html;
}

// ----- Charts -----

function niceScale(maxCents) {
  const maxR = Math.max(maxCents / 100, 1);
  const raw = maxR / 4;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((f) => f * mag).find((s) => s >= raw);
  return { step: step * 100, max: step * 4 * 100 };
}

function axisLabel(cents, compact) {
  const r = cents / 100;
  if (!compact) return 'R' + r.toLocaleString('en-ZA', { maximumFractionDigits: 0 });
  if (r >= 1e6) return `R${+(r / 1e6).toFixed(1)}m`;
  return `R${+(r / 1e3).toFixed(1)}k`;
}

function columnChartSVG(hist, width) {
  const h = 220;
  const padL = 48, padR = 4, padT = 10, padB = 26;
  const plotW = width - padL - padR;
  const plotH = h - padT - padB;
  const { step, max } = niceScale(Math.max(...hist.flatMap((m) => [m.income, m.expense])));
  const compact = max >= 1000000; // R10 000+
  const y = (v) => padT + plotH * (1 - v / max);
  const band = plotW / hist.length;
  const barW = Math.max(4, Math.min(24, (band - 14) / 2));
  const base = padT + plotH;

  const col = (x, v, cls) => {
    if (v <= 0) return '';
    const top = y(v);
    const hgt = base - top;
    const r = Math.min(4, barW / 2, hgt);
    return `<path class="${cls}" d="M${x},${base}V${top + r}Q${x},${top} ${x + r},${top}H${x + barW - r}Q${x + barW},${top} ${x + barW},${top + r}V${base}Z"/>`;
  };

  let grid = '';
  for (let v = 0; v <= max; v += step) {
    grid += `<line class="${v === 0 ? 'baseline' : 'gridline'}" x1="${padL}" x2="${width - padR}" y1="${y(v)}" y2="${y(v)}"/>`;
    grid += `<text x="${padL - 6}" y="${y(v) + 4}" text-anchor="end">${axisLabel(v, compact)}</text>`;
  }

  let hits = '';
  let bars = '';
  let labels = '';
  hist.forEach((m, i) => {
    const gx = padL + i * band + (band - (barW * 2 + 2)) / 2;
    const name = L.monthLabel(m.key, { month: 'short' });
    const full = L.monthLabel(m.key);
    hits += `<rect class="hit" x="${gx - 4}" y="${padT}" width="${barW + 5}" height="${plotH}" rx="4" data-tip="${esc(`${full} · Income ${money(m.income)}`)}"/>`;
    hits += `<rect class="hit" x="${gx + barW + 1}" y="${padT}" width="${barW + 5}" height="${plotH}" rx="4" data-tip="${esc(`${full} · Expenses ${money(m.expense)}`)}"/>`;
    bars += col(gx, m.income, 's1') + col(gx + barW + 2, m.expense, 's2');
    labels += `<text x="${gx + barW + 1}" y="${h - 8}" text-anchor="middle">${esc(name)}</text>`;
  });

  return `<svg viewBox="0 0 ${width} ${h}" height="${h}" role="img" aria-label="Income and expenses for the last six months">${grid}${hits}${bars}${labels}</svg>`;
}

function renderCharts() {
  const sum = L.monthSummary(state, viewMonth);
  const spend = sum.byCategory.filter((r) => r.spent > 0).sort((a, b) => b.spent - a.spent);
  const maxSpend = spend[0]?.spent || 1;
  const hist = L.history(state, viewMonth, 6);
  const hasHist = hist.some((m) => m.income || m.expense);

  const spendChart = spend.length
    ? `<div class="hbars">${spend
        .map((r) => {
          const share = Math.round((r.spent / sum.expense) * 100);
          return `<div class="hbar" data-tip="${esc(`${r.category.name} · ${money(r.spent)} · ${share}% of spending`)}">
            <span class="hbar-label">${esc(r.category.name)}</span>
            <span class="hbar-track"><span class="hbar-fill" style="width:calc((100% - 7.5rem) * ${r.spent / maxSpend})"></span><span class="hbar-val">${money(r.spent)}</span></span>
          </div>`;
        })
        .join('')}</div>
      <details class="table-view"><summary>Show as table</summary><table>
        <thead><tr><th>Category</th><th class="num">Spent</th><th class="num">Share</th></tr></thead>
        <tbody>${spend.map((r) => `<tr><td>${esc(r.category.name)}</td><td class="num">${money(r.spent)}</td><td class="num">${Math.round((r.spent / sum.expense) * 100)}%</td></tr>`).join('')}</tbody>
      </table></details>`
    : `<p class="empty">No spending in this month yet.</p>`;

  const histChart = hasHist
    ? `<div class="legend"><span><i style="background:var(--series-1)"></i>Income</span><span><i style="background:var(--series-2)"></i>Expenses</span></div>
      <div class="colchart" id="colchart"></div>
      <details class="table-view"><summary>Show as table</summary><table>
        <thead><tr><th>Month</th><th class="num">Income</th><th class="num">Expenses</th></tr></thead>
        <tbody>${hist.map((m) => `<tr><td>${esc(L.monthLabel(m.key, { month: 'short', year: 'numeric' }))}</td><td class="num">${money(m.income)}</td><td class="num">${money(m.expense)}</td></tr>`).join('')}</tbody>
      </table></details>`
    : `<p class="empty">Nothing logged in the last six months yet.</p>`;

  view.innerHTML = `
    <div class="card chart-card">
      <p class="chart-title">Spending by category</p>
      <p class="chart-sub">${esc(L.monthLabel(viewMonth))} &middot; ${money(sum.expense)} total</p>
      ${spendChart}
    </div>
    <div class="card chart-card" style="margin-top:12px">
      <p class="chart-title">Income vs expenses</p>
      <p class="chart-sub">Six months to ${esc(L.monthLabel(viewMonth))}</p>
      ${histChart}
    </div>`;

  const holder = $('#colchart');
  if (holder) holder.innerHTML = columnChartSVG(hist, Math.max(260, holder.clientWidth));
}

// ----- Plan -----

function renderPlan() {
  const shareTotal = state.accounts.reduce((s, a) => s + a.share, 0);
  const accounts = state.accounts
    .map((a, i) => {
      const bits = [];
      if (a.extra) bits.push(`+${money(a.extra)}`);
      bits.push(`${a.share}% of rest`);
      return `<li class="acc-row">
        <button class="set-row" data-acc="${esc(a.id)}"><span>${i + 1}. ${esc(a.name)}</span><span class="amt">${bits.join(' &middot; ')}</span></button>
        <span class="move">
          <button class="icon-btn sm" data-up="${esc(a.id)}" aria-label="Move ${esc(a.name)} up" ${i === 0 ? 'disabled' : ''}>&#8593;</button>
          <button class="icon-btn sm" data-down="${esc(a.id)}" aria-label="Move ${esc(a.name)} down" ${i === state.accounts.length - 1 ? 'disabled' : ''}>&#8595;</button>
        </span>
      </li>`;
    })
    .join('');

  const catRows = (kind) =>
    L.categoriesOfKind(state, kind)
      .map(
        (c) => `<li><button class="set-row" data-cat="${esc(c.id)}"><span>${esc(c.name)}</span><span class="amt">${
          kind === 'expense' ? `${c.budget ? money(c.budget) : 'No budget'} &middot; ${esc(accountName(c.accountId))}` : ''
        }</span></button></li>`,
      )
      .join('');

  const recurring = state.recurring.length
    ? `<ul class="list">${state.recurring
        .map((r) => {
          const pending = state.reminders.find((m) => m.recurringId === r.id && !m.applied && m.newAmount);
          return `<li><button class="set-row" data-rec="${esc(r.id)}">
            <span>${esc(r.note)}<br><span class="small muted">${esc(categoryName(r.categoryId))}${r.type === 'expense' ? ` &middot; ${esc(accountName(r.accountId))}` : ' &middot; income'} &middot; ${ordinal(r.day)}${pending ? ` &middot; ${money(pending.newAmount)} from ${esc(shortDate(pending.date))}` : ''}</span></span>
            <span class="amt">${money(r.amount)}</span></button></li>`;
        })
        .join('')}</ul>`
    : `<p class="small muted">None yet. Add your salary, debit orders and subscriptions.</p>`;

  const reminders = state.reminders.length
    ? `<ul class="list">${[...state.reminders]
        .sort((a, b) => (a.date < b.date ? -1 : 1))
        .map(
          (m) => `<li><button class="set-row" data-rem="${esc(m.id)}">
            <span>${esc(m.title)}<br><span class="small muted">${esc(shortDate(m.date))} &middot; ${esc(relDays(m.date))}${m.applied ? ' &middot; applied' : ''}</span></span>
            <span class="amt">${m.newAmount ? money(m.newAmount) : m.amount ? money(m.amount) : ''}</span></button></li>`,
        )
        .join('')}</ul>`
    : `<p class="small muted">None yet. E.g. a student discount that ends, a licence renewal or an annual fee.</p>`;

  view.innerHTML = `
    <h2>Accounts</h2>
    <div class="card">
      <p class="small muted" style="margin-top:0">Income is split in this order: each account's planned expenses (top to bottom), then each extra fixed amount, then the rest by %.</p>
      <ul class="list">${accounts}</ul>
      <p class="small ${shareTotal === 100 ? 'muted' : 'warn-text'}">${shareTotal === 100 ? 'Shares of the rest total 100%.' : `&#9888; Shares of the rest total ${shareTotal}%, they need to add up to 100%.`}</p>
      <div class="btn-row"><button class="btn" data-add="account">Add account</button></div>
    </div>

    <h2>Expense categories</h2>
    <div class="card"><ul class="list">${catRows('expense')}</ul>
      <div class="btn-row"><button class="btn" data-add="category-expense">Add category</button></div></div>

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
      <p class="small muted" style="margin-top:0">Your data is stored only on this phone. If the app or browser data is deleted, it is gone. Export a backup now and then.<br>Last backup: ${state.lastBackup ? esc(longDate(state.lastBackup)) : 'never'}.</p>
      <div class="btn-row">
        <button class="btn primary" data-backup="json">Export backup</button>
        <button class="btn" data-backup="csv">Export CSV</button>
        <button class="btn" data-backup="import">Restore backup</button>
        <button class="btn danger" data-backup="erase">Erase all</button>
      </div>
    </div>`;
}

// ---------- Render & routing ----------

const TABS = ['overview', 'transactions', 'charts', 'plan'];

function render() {
  hideTip();
  const monthTabs = tab !== 'plan';
  $('#month-label').textContent = monthTabs ? L.monthLabel(viewMonth) : 'Plan';
  $('#prev-month').style.visibility = monthTabs ? 'visible' : 'hidden';
  $('#next-month').style.visibility = monthTabs ? 'visible' : 'hidden';
  $('#add-tx').hidden = !(tab === 'overview' || tab === 'transactions');
  document.querySelectorAll('.tabbar a').forEach((a) => {
    if (a.dataset.tab === tab) a.setAttribute('aria-current', 'page');
    else a.removeAttribute('aria-current');
  });
  ({ overview: renderOverview, transactions: renderTransactions, charts: renderCharts, plan: renderPlan })[tab]();
}

function route() {
  const h = location.hash.slice(1);
  tab = TABS.includes(h) ? h : 'overview';
  render();
  window.scrollTo(0, 0);
}

// ---------- Tooltip (charts) ----------

const tip = $('#tip');
function showTip(el, x, y) {
  tip.textContent = el.dataset.tip;
  tip.hidden = false;
  const w = tip.offsetWidth;
  const left = Math.min(Math.max(8, x - w / 2), window.innerWidth - w - 8);
  tip.style.left = `${left}px`;
  tip.style.top = `${Math.max(8, y - tip.offsetHeight - 12)}px`;
  document.querySelectorAll('.hit.on').forEach((n) => n.classList.remove('on'));
  if (el.classList.contains('hit')) el.classList.add('on');
}
function hideTip() {
  tip.hidden = true;
  document.querySelectorAll('.hit.on').forEach((n) => n.classList.remove('on'));
}

// ---------- Events ----------

view.addEventListener('click', (e) => {
  const t = e.target.closest('button, [data-tip]');
  if (!t) {
    hideTip();
    return;
  }
  const d = t.dataset;
  if (d.tip) {
    const r = t.getBoundingClientRect();
    showTip(t, r.left + r.width / 2, r.top);
    return;
  }
  if (d.tx) return openTransaction(state.transactions.find((x) => x.id === d.tx));
  if (d.acc) return openAccount(L.accountById(state, d.acc));
  if (d.cat) return openCategory(L.categoryById(state, d.cat));
  if (d.rec) return openRecurring(L.recurringById(state, d.rec));
  if (d.rem) return openReminder(state.reminders.find((x) => x.id === d.rem));
  if (d.up || d.down) {
    L.moveAccount(state, d.up || d.down, d.up ? -1 : 1);
    save();
    return render();
  }
  if (d.cal) return reminderCalendar(state.reminders.find((x) => x.id === d.cal));
  if (d.dismiss) {
    const m = state.reminders.find((x) => x.id === d.dismiss);
    m.dismissed = true;
    save();
    return render();
  }
  if (d.add === 'account') return openAccount(null);
  if (d.add === 'category-expense') return openCategory(null, 'expense');
  if (d.add === 'category-income') return openCategory(null, 'income');
  if (d.add === 'recurring') return openRecurring(null);
  if (d.add === 'reminder') return openReminder(null);
  if (d.backup) return backupAction(d.backup);
});

view.addEventListener('pointerover', (e) => {
  if (e.pointerType !== 'mouse') return;
  const t = e.target.closest('[data-tip]');
  if (t) showTip(t, e.clientX, e.clientY);
});
view.addEventListener('pointerout', (e) => {
  if (e.pointerType === 'mouse' && e.target.closest('[data-tip]')) hideTip();
});
window.addEventListener('scroll', hideTip, { passive: true });

function backupAction(kind) {
  const today = L.todayISO();
  if (kind === 'json') {
    state.lastBackup = today;
    save();
    download(`budget-backup-${today}.json`, 'application/json', JSON.stringify(state, null, 2));
    render();
  } else if (kind === 'csv') {
    download(`budget-transactions-${today}.csv`, 'text/csv', L.toCSV(state));
  } else if (kind === 'import') {
    $('#import-file').click();
  } else if (kind === 'erase') {
    if (!confirm('Erase ALL budget data on this phone? Export a backup first if you might want it back.')) return;
    if (!confirm('Really erase everything? This cannot be undone.')) return;
    state = L.defaultState();
    save();
    toast('All data erased.');
    render();
  }
}

$('#import-file').addEventListener('change', async (e) => {
  const file = e.target.files[0];
  e.target.value = '';
  if (!file) return;
  try {
    const next = L.validateImport(JSON.parse(await file.text()));
    if (!confirm(`Restore this backup? It replaces everything on this phone (${next.transactions.length} transactions).`)) return;
    state = next;
    refreshAuto();
    save();
    toast('Backup restored.');
    render();
  } catch (err) {
    toast(err instanceof SyntaxError ? 'That file is not valid JSON.' : err.message);
  }
});

$('#prev-month').onclick = () => {
  viewMonth = L.addMonths(viewMonth, -1);
  render();
};
$('#next-month').onclick = () => {
  viewMonth = L.addMonths(viewMonth, 1);
  render();
};
$('#add-tx').onclick = () => openTransaction(null);
dlg.addEventListener('click', (e) => {
  if (e.target === dlg) dlg.close(); // tap on backdrop
});

let resizeTimer;
window.addEventListener('resize', () => {
  clearTimeout(resizeTimer);
  resizeTimer = setTimeout(() => tab === 'charts' && render(), 150);
});

document.addEventListener('visibilitychange', () => {
  if (document.visibilityState !== 'visible') return;
  refreshAuto();
  if (!dlg.open) render();
});

window.addEventListener('hashchange', route);

// ---------- Boot ----------

refreshAuto();
route();

if ('serviceWorker' in navigator && location.protocol !== 'file:') {
  navigator.serviceWorker.register('./sw.js').catch(() => {});
}
navigator.storage?.persist?.().catch(() => {});
