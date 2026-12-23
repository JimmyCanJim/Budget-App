// Dialogs for the open budget: transaction, account, move money, period start, Left to spend,
// category, recurring item, reminder, budget settings.
import * as L from '../logic.js';
import { esc, money, amountOrZero, longDate, dayMonth, ordinal, plural, field, seg, options, toast, download, showsAccount, emojiDot } from './dom.js';
import { budget, viewPeriod, setViewPeriod, showCurrentPeriod, refreshAuto } from './store.js';
import { openDialog } from './dialog.js';
import { accentPicker, colorPicker, emojiPicker, wireEmojiPicker, startDayPreview, rulePicker, readRule, wireRulePicker } from './pickers.js';

// "Paid from" for spending, "Paid into" for income: category.accountId means either (plan D5).
const accountLabel = (kind) => (kind === 'income' ? 'Paid into account' : 'Paid from account');

// The account a new entry in this category goes through, for both kinds: the account an expense is
// paid from or income is paid into (category.accountId), else the budget's default income account
// (lib/accounts.js; it is also the usual spending account, as it pays the most expense categories).
function categoryAccount(b, categoryId) {
  const id = L.categoryById(b, categoryId)?.accountId;
  return L.accountById(b, id) ? id : L.defaultIncomeAccountId(b);
}

// A new entry's date: today when the current period is on screen, else the start of the period on screen.
function newEntryDate(b) {
  const today = L.todayISO();
  return L.budgetPeriodOf(b, today) === viewPeriod ? today : L.budgetPeriodRange(b, viewPeriod).start;
}

// ---------- Transaction ----------

// One line of a split expense: an expense category (after a "Pick a category" option), its amount
// and a remove button, which is hidden while only two lines are left. part: { categoryId, text }.
function partRow(categories, part, i, removable) {
  const n = i + 1;
  return `<li class="part-row" data-part>
      <select data-part-cat aria-label="Category ${n}"><option value="">Pick a category</option>${options(categories, part.categoryId)}</select>
      <input data-part-amt inputmode="decimal" autocomplete="off" placeholder="0.00" aria-label="Amount ${n} (R)" value="${esc(part.text)}">
      <button type="button" class="icon-btn sm part-remove" data-part-remove aria-label="Remove line ${n}"${removable ? '' : ' hidden'}>&times;</button>
    </li>`;
}

// An expense can be split across categories: one total, account, date and note, with category
// parts that must add up to the total before it saves (lib/budget.js partsProblem). Income is never
// split. The account does not follow the part lines: it keeps its value from when Split was tapped.
export function openTransaction(tx) {
  const b = budget();
  const isEdit = Boolean(tx);
  const t = tx || { type: 'expense', amount: 0, categoryId: null, accountId: null, date: newEntryDate(b), note: '' };
  const withAccount = showsAccount(b);
  const expenseCategories = L.categoriesOfKind(b, 'expense');
  let splitOn = false; // the parts block is shown instead of the Category field
  // The split lines as typed ({ categoryId, text }), and as parts for lib/budget.js (an amount that
  // does not read is null).
  const readRows = (form) =>
    [...form.querySelectorAll('[data-part]')].map((r) => ({ categoryId: r.querySelector('[data-part-cat]').value, text: r.querySelector('[data-part-amt]').value }));
  const readParts = (form) => readRows(form).map((r) => ({ categoryId: r.categoryId, amount: L.parseAmount(r.text) }));

  openDialog({
    title: isEdit ? 'Edit transaction' : 'Add transaction',
    body: `
      ${seg('type', t.type, [['expense', 'Expense'], ['income', 'Income']])}
      ${field('Amount (R)', `<input name="amount" inputmode="decimal" autocomplete="off" placeholder="0.00" value="${t.amount ? L.centsToInput(t.amount) : ''}">`, 'amount')}
      <div class="parts-single" data-single>
        ${field('Category', `<select name="categoryId"></select>`, 'categoryId')}
        <button type="button" class="btn link parts-toggle" data-split>Split</button>
      </div>
      <div class="parts" data-parts role="group" aria-labelledby="parts-head" hidden>
        <p class="parts-head" id="parts-head">Split across categories</p>
        <ul class="parts-list" data-part-list></ul>
        <button type="button" class="btn parts-add" data-part-add>Add category</button>
        <p class="small muted parts-left" data-left aria-live="polite"></p>
        <span class="err" data-err="parts"></span>
        <button type="button" class="btn link parts-toggle" data-unsplit>Don't split</button>
      </div>
      <div data-account${withAccount ? '' : ' hidden'}>${field(accountLabel(t.type), `<select name="accountId">${options(b.accounts, t.accountId)}</select>`)}</div>
      ${field('Date', `<input name="date" type="date" value="${esc(t.date)}">`, 'date')}
      ${field('Note (optional)', `<input name="note" maxlength="80" value="${esc(t.note)}">`)}
      ${tx?.recurringId ? '<p class="small muted">Added automatically from a recurring item.</p>' : ''}`,
    onReady(form) {
      const splitBtn = form.querySelector('[data-split]');
      const list = form.querySelector('[data-part-list]');
      const leftLine = form.querySelector('[data-left]');
      const focus = (el) => el && !('ontouchstart' in window) && el.focus();
      const fillCategories = (keepId) => {
        const type = form.type.value;
        form.categoryId.innerHTML = options(L.categoriesOfKind(b, type), keepId);
        form.querySelector('[data-account] .field > span').textContent = accountLabel(type);
        splitBtn.hidden = type !== 'expense';
        if (!isEdit || type !== t.type) syncAccount();
      };
      // Follows the category (and so carries the default even while the select is hidden).
      const syncAccount = () => (form.accountId.value = categoryAccount(b, form.categoryId.value) ?? '');

      // What is left to assign, for the total as typed.
      const updateLeft = () => {
        const total = L.parseAmount(form.amount.value);
        const left = total ? L.partsLeft(total, readParts(form)) : null;
        if (left === null) leftLine.textContent = 'Enter the total first.';
        else if (left > 0) leftLine.textContent = `${money(left)} left to assign`;
        else if (left < 0) leftLine.textContent = `${money(-left)} more than the total`;
        else leftLine.textContent = 'All assigned';
        leftLine.dataset.state = left > 0 ? 'left' : left < 0 ? 'over' : '';
      };
      const renderParts = (rows) => {
        list.innerHTML = rows.map((p, i) => partRow(expenseCategories, p, i, rows.length > 2)).join('');
        updateLeft();
      };
      const showSplit = (on, rows = []) => {
        splitOn = on;
        form.querySelector('[data-single]').hidden = on;
        form.querySelector('[data-parts]').hidden = !on;
        form.querySelector('[data-err="parts"]').textContent = '';
        renderParts(rows);
      };

      splitBtn.onclick = () => {
        const amountErr = form.querySelector('[data-err="amount"]');
        if (!L.parseAmount(form.amount.value)) {
          amountErr.textContent = 'Enter the total first, e.g. 150 or 150,50.';
          return;
        }
        amountErr.textContent = '';
        showSplit(true, [
          { categoryId: form.categoryId.value, text: '' },
          { categoryId: '', text: '' },
        ]);
        focus(list.querySelector('[data-part-amt]'));
      };
      // Back to one category: line 1's category when it has one (the account stays as it is).
      form.querySelector('[data-unsplit]').onclick = () => {
        const first = readRows(form)[0]?.categoryId;
        showSplit(false);
        if (first) form.categoryId.value = first;
        focus(form.categoryId);
      };
      form.querySelector('[data-part-add]').onclick = () => {
        renderParts([...readRows(form), { categoryId: '', text: '' }]);
        focus([...list.querySelectorAll('[data-part-cat]')].at(-1));
      };
      list.addEventListener('click', (e) => {
        const btn = e.target.closest('[data-part-remove]');
        if (!btn) return;
        const i = [...list.querySelectorAll('[data-part-remove]')].indexOf(btn);
        const rows = readRows(form).filter((_, j) => j !== i);
        renderParts(rows);
        focus(list.querySelectorAll('[data-part-cat]')[Math.min(i, rows.length - 1)]);
      });
      list.addEventListener('input', updateLeft);
      list.addEventListener('change', updateLeft);
      form.amount.addEventListener('input', () => splitOn && updateLeft());

      // Income can't be split: switching a split to Income asks first, and No keeps it an expense.
      const onType = () => {
        if (splitOn && form.type.value === 'income') {
          if (!confirm("Income can't be split. Remove the parts?")) {
            form.querySelector('input[name="type"][value="expense"]').checked = true;
            return;
          }
          showSplit(false);
        }
        fillCategories(null);
      };
      form.querySelectorAll('input[name="type"]').forEach((r) => (r.onchange = onType));
      form.categoryId.onchange = syncAccount;
      fillCategories(t.categoryId);
      if (!isEdit) syncAccount();
      if (L.isSplit(t)) showSplit(true, t.parts.map((p) => ({ categoryId: p.categoryId, text: L.centsToInput(p.amount) })));
    },
    onSave(form) {
      const amount = L.parseAmount(form.amount.value);
      if (!amount) return { field: 'amount', msg: 'Enter an amount, e.g. 150 or 150,50.' };
      if (!form.date.value) return { field: 'date', msg: 'Pick a date.' };
      const rest = { accountId: form.accountId.value || null, date: form.date.value, note: form.note.value.trim() };
      let data;
      if (splitOn) {
        const parts = readParts(form);
        const problem = L.partsProblem(amount, parts);
        if (problem) return { field: 'parts', msg: problem };
        data = { type: form.type.value, amount, categoryId: null, parts, ...rest };
      } else {
        if (!form.categoryId.value) return { field: 'categoryId', msg: 'Pick a category.' };
        data = { type: form.type.value, amount, categoryId: form.categoryId.value, ...rest };
      }
      if (isEdit) {
        Object.assign(tx, data);
        // Object.assign never removes a key: a split saved with one category drops its parts.
        if (!splitOn) delete tx.parts;
      } else b.transactions.push({ id: L.uid(), ...data, goalId: null });
      setViewPeriod(L.budgetPeriodOf(b, data.date));
    },
    onDelete: isEdit
      ? () => {
          if (!confirm('Delete this transaction?')) return false;
          b.transactions = b.transactions.filter((x) => x.id !== tx.id);
        }
      : null,
  });
}

// ---------- Already spent ----------

// Spending from before the budget was started, as one amount per expense category (lib/budget.js
// alreadySpentEntries). Each filled amount becomes a normal expense on the chosen date, paid from the
// category's account; the date may not be after that account's balance date.
export function openAlreadySpent() {
  const b = budget();
  const cats = L.categoriesOfKind(b, 'expense');
  const rows = cats
    .map(
      (c) => `<label class="spent-row"><span class="budget-item">${emojiDot(c, 'sm')}<span class="spent-name">${esc(c.name)}</span></span>
        <input data-spent="${esc(c.id)}" inputmode="decimal" autocomplete="off" placeholder="0.00" aria-label="${esc(c.name)} (R)"></label>`,
    )
    .join('');
  openDialog({
    title: 'Already spent',
    body: `
      <p class="small muted" style="margin:0">For spending you don't want to enter one by one: what you already spent in each category. Each amount becomes one expense on this date.</p>
      ${field('Date', `<input name="date" type="date" value="${esc(newEntryDate(b))}">`, 'date')}
      ${field('Note (optional)', `<input name="note" maxlength="80" value="Already spent">`)}
      <div class="parts-list spent-list">${rows}</div>
      <p class="small muted spent-total" data-spent-total>Total ${money(0)}</p>
      <span class="err" data-err="amounts"></span>`,
    saveLabel: 'Add',
    onReady(form) {
      const inputs = [...form.querySelectorAll('[data-spent]')];
      const total = form.querySelector('[data-spent-total]');
      const update = () => (total.textContent = `Total ${money(inputs.reduce((s, i) => s + (L.parseAmount(i.value) ?? 0), 0))}`);
      inputs.forEach((i) => (i.oninput = update));
    },
    onSave(form) {
      const rows = [];
      for (const input of form.querySelectorAll('[data-spent]')) {
        const raw = input.value.trim();
        if (raw === '') continue;
        const amount = L.parseAmount(raw);
        if (!amount) return { field: 'amounts', msg: `Check the amount for ${L.categoryById(b, input.dataset.spent).name}, e.g. 150 or 150,50.` };
        rows.push({ categoryId: input.dataset.spent, amount });
      }
      const date = form.date.value;
      const r = L.alreadySpentEntries(b, { rows, date, note: form.note.value.trim() });
      if (r.error === 'no-date') return { field: 'date', msg: 'Pick a date.' };
      if (r.error === 'empty') return { field: 'amounts', msg: 'Enter at least one amount.' };
      if (r.error === 'after-balance') {
        return { field: 'date', msg: `${r.account.name}'s balance was set on ${longDate(r.balanceDate)}. Use that day or earlier, so this spending isn't taken off the balance twice.` };
      }
      for (const e of r.entries) b.transactions.push({ id: L.uid(), ...e });
      setViewPeriod(L.budgetPeriodOf(b, date));
      toast(`Added ${plural(r.entries.length, 'expense')}.`);
    },
  });
}

// ---------- Account ----------

// The card settings block of the account dialog: the optional limit, rate and planned payment.
function creditFields(c) {
  return `
      ${field('Credit limit (R, optional)', `<input name="limit" inputmode="decimal" placeholder="0" value="${c?.limit ? L.centsToInput(c.limit) : ''}">`, 'limit')}
      ${field('Interest rate (% a year, optional)', `<input name="rate" inputmode="decimal" placeholder="0" value="${c?.rateBps ? L.rateToInput(c.rateBps) : ''}">`, 'rate')}
      ${field('Monthly payment (R, optional)', `<input name="payment" inputmode="decimal" placeholder="0" value="${c?.payment ? L.centsToInput(c.payment) : ''}">`, 'payment')}`;
}

// Reads the card settings block: { credit }, or { field, msg }.
function readCredit(form) {
  const limit = amountOrZero(form.limit.value);
  if (limit == null) return { field: 'limit', msg: 'Enter an amount, or leave it empty.' };
  const rateStr = form.rate.value.trim();
  const rateBps = rateStr === '' ? 0 : L.parseRate(rateStr.replace(/%$/, ''));
  if (rateBps == null) return { field: 'rate', msg: 'Use a % from 0 to 100, e.g. 20.75.' };
  const payment = amountOrZero(form.payment.value);
  if (payment == null) return { field: 'payment', msg: 'Enter an amount, or leave it empty.' };
  return { credit: { limit, rateBps, payment } };
}

// Reads the balance block: { opening } (null = not tracked), or { field, msg }. A card's input is
// what is owed, so it is stored with the sign turned (owed R2 605 = balance -R2 605, plan D2).
function readOpening(form, creditOn, today) {
  const raw = form.balance.value.trim();
  const owedMsg = 'Enter what you owe, e.g. 15 000 or 0.';
  if (raw === '') return creditOn ? { field: 'balance', msg: owedMsg } : { opening: null };
  const value = L.parseSignedAmount(raw);
  if (value === null) return { field: 'balance', msg: creditOn ? owedMsg : 'Enter the balance, e.g. 15 000 or -250, or leave it empty.' };
  const date = form.openingDate.value;
  if (!date) return { field: 'openingDate', msg: 'Pick the date of this balance.' };
  if (date > today) return { field: 'openingDate', msg: 'Use today or an earlier date.' };
  return { opening: { balance: creditOn ? 0 - value : value, date } };
}

// What the balance input shows for a stored opening balance: a card shows what is owed.
const balanceInput = (opening, credit) => (opening ? L.centsToInput(credit ? 0 - opening.balance : opening.balance) : '');

export function openAccount(acc) {
  const b = budget();
  const split = b.settings.split;
  const isEdit = Boolean(acc);
  const today = L.todayISO();
  const a = acc || { name: '', extra: 0, share: 0, opening: null, credit: null };
  const othersShare = b.accounts.filter((x) => x.id !== a.id).reduce((s, x) => s + x.share, 0);
  const balanceLabel = (creditOn) => (creditOn ? 'Balance owed (R)' : 'Balance (R)');
  openDialog({
    title: isEdit ? 'Edit account' : 'Add account',
    body: `
      ${field('Name', `<input name="name" maxlength="40" value="${esc(a.name)}" placeholder="e.g. Credit card">`, 'name')}
      <div class="dlg-group" data-balance>
        ${field(balanceLabel(Boolean(a.credit)), `<input name="balance" inputmode="decimal" autocomplete="off" placeholder="0.00" value="${balanceInput(a.opening, a.credit)}">`, 'balance')}
        ${field('On', `<input name="openingDate" type="date" max="${today}" value="${esc(a.opening?.date ?? today)}">`, 'openingDate')}
        <p class="small muted">Income, spending and moves dated after this day change the balance. Use the balance at the end of that day.</p>
        <p class="small muted" data-only="credit">Log interest and fees as expenses paid from this account.</p>
        ${isEdit ? '<p class="small muted" data-only="credit">To match a statement, enter its balance and date. Paid off then counts from that date.</p>' : ''}
      </div>
      <div class="field"><span>Credit card or loan</span>${seg('credit', a.credit ? 'on' : 'off', [['off', 'No'], ['on', 'Yes']])}<span class="err" data-err="credit"></span></div>
      <div class="dlg-group" data-only="credit">${creditFields(a.credit)}</div>
      ${
        split
          ? `${field('Extra fixed amount each month (R, optional)', `<input name="extra" inputmode="decimal" placeholder="0" value="${a.extra ? L.centsToInput(a.extra) : ''}">`, 'extra')}
      ${field('Share of what is left (%)', `<input name="share" inputmode="numeric" placeholder="0" value="${a.share || ''}">`, 'share')}
      <p class="small muted">Order of the split: planned expenses for this account's categories, then the extra fixed amount, then this % of whatever income is left. Other accounts already take ${othersShare}% of the remainder.</p>`
          : ''
      }`,
    onReady(form) {
      let creditOn = Boolean(a.credit);
      const sync = () => {
        const on = form.credit.value === 'on';
        form.querySelectorAll('[data-only="credit"]').forEach((el) => (el.hidden = !on));
        form.balance.closest('.field').firstElementChild.textContent = balanceLabel(on);
        // The same balance either way: a card shows what is owed, so the sign turns with the switch.
        if (on !== creditOn) {
          const value = L.parseSignedAmount(form.balance.value);
          if (value) form.balance.value = L.centsToInput(0 - value);
          creditOn = on;
        }
      };
      form.querySelectorAll('input[name="credit"]').forEach((r) => (r.onchange = sync));
      sync();
    },
    onSave(form) {
      const name = form.name.value.trim();
      if (!name) return { field: 'name', msg: 'Give the account a name.' };
      const creditOn = form.credit.value === 'on';
      const read = readOpening(form, creditOn, today);
      if (!('opening' in read)) return read;
      let credit = null;
      if (creditOn) {
        const settings = readCredit(form);
        if (!settings.credit) return settings;
        credit = settings.credit;
      } else if (a.credit && !confirm(`Stop tracking "${a.name}" as a credit card? Its balance stays as a normal account balance.`)) {
        return { field: 'credit', msg: '' }; // keeps the dialog open as it is
      }
      let { extra, share } = a;
      if (split) {
        extra = amountOrZero(form.extra.value);
        if (extra == null) return { field: 'extra', msg: 'Enter an amount, or leave it empty.' };
        const shareStr = form.share.value.trim();
        share = shareStr === '' ? 0 : Number(shareStr);
        if (!Number.isInteger(share) || share < 0 || share > 100) return { field: 'share', msg: 'Use a whole number from 0 to 100.' };
      }
      const data = { name, extra, share, opening: read.opening, credit };
      if (isEdit) Object.assign(acc, data);
      else b.accounts.push({ id: L.uid(), ...data });
    },
    onDelete: isEdit
      ? () => {
          // A dry run on a copy names where things go (L.accountFallback) and what changes.
          const copy = structuredClone(b);
          const res = L.deleteAccount(copy, acc.id);
          if (!res.ok) {
            toast(res.error);
            return false;
          }
          const to = res.movedTo;
          const before = L.accountBalance(b, L.accountById(b, to.id), today);
          const after = L.accountBalance(copy, L.accountById(copy, to.id), today);
          let msg = `Delete "${acc.name}"? Its categories, income and expenses move to "${to.name}".`;
          // A credit account (the fallback only when every other account is one) is worded as owed.
          if (before !== after) {
            msg += L.isCredit(to)
              ? ` What you owe on "${to.name}" changes from ${money(0 - before)} to ${money(0 - after)}.`
              : ` "${to.name}"'s balance changes from ${money(before)} to ${money(after)}.`;
          }
          const n = res.nulledMoves;
          const m = res.removedMoves;
          if (n) msg += n === 1 ? ' 1 move to or from it becomes "Not tracked".' : ` ${n} moves to or from it become "Not tracked".`;
          if (m) msg += m === 1 ? ' 1 move with no other account is deleted.' : ` ${m} moves with no other account are deleted.`;
          if (!confirm(msg)) return false;
          L.deleteAccount(b, acc.id);
        }
      : null,
  });
}

// ---------- Move money ----------

// Where a new move goes by default: the first credit account other than `from`, else the account
// after `from`, else not tracked (null).
function defaultMoveTo(b, from) {
  const card = L.creditAccounts(b).find((a) => a.id !== from);
  if (card) return card.id;
  const i = b.accounts.findIndex((a) => a.id === from);
  return b.accounts[i + 1]?.id ?? null;
}

// Money from one account to another (paying a card, a draw, a transfer to savings). Not income or
// spending. Either side may be "Not tracked" (cash, refunds, accounts not kept here), not both.
// tx: an existing move, or null for a new one.
export function openMove(tx) {
  const b = budget();
  const isEdit = Boolean(tx);
  const list = [...b.accounts];
  // An edited move whose account no longer exists keeps that id: it is listed as "(deleted account)".
  const keep = (id) => {
    if (id && !list.some((x) => x.id === id)) list.push({ id, name: '(deleted account)' });
  };
  let from;
  let to;
  if (isEdit) {
    ({ fromAccountId: from, toAccountId: to } = tx);
    keep(from);
    keep(to);
  } else {
    from = (b.accounts.find((a) => !L.isCredit(a)) ?? b.accounts[0]).id;
    to = defaultMoveTo(b, from);
  }
  const t = tx || { amount: 0, date: newEntryDate(b), note: '' };
  const sideSelect = (name, selected) => `<select name="${name}">${options(list, selected)}<option value=""${selected ? '' : ' selected'}>Not tracked</option></select>`;
  openDialog({
    title: isEdit ? 'Edit move' : 'Move money',
    body: `
      ${field('From', sideSelect('fromAccountId', from), 'fromAccountId')}
      ${field('To', sideSelect('toAccountId', to), 'toAccountId')}
      ${field('Amount (R)', `<input name="amount" inputmode="decimal" autocomplete="off" placeholder="0.00" value="${t.amount ? L.centsToInput(t.amount) : ''}">`, 'amount')}
      ${field('Date', `<input name="date" type="date" value="${esc(t.date)}">`, 'date')}
      <p class="small muted" data-hint hidden></p>
      ${field('Note (optional)', `<input name="note" maxlength="80" value="${esc(t.note)}">`)}
      <p class="small muted">Moving money isn't income or spending. Use Not tracked for cash, refunds or an account you don't track here.</p>`,
    onReady(form) {
      // Entries on or before an account's opening date never change its balance: say so.
      const sync = () => {
        const date = form.date.value;
        const sides = [form.fromAccountId.value, form.toAccountId.value]
          .map((id) => L.accountById(b, id))
          .filter((a, i, all) => a?.opening && date && date <= a.opening.date && all.indexOf(a) === i);
        const hint = form.querySelector('[data-hint]');
        hint.hidden = sides.length === 0;
        const sentence = (accs) =>
          accs.length === 1
            ? `Dated on or before ${longDate(accs[0].opening.date)}, when ${accs[0].name}'s balance starts, so it doesn't change that balance.`
            : `Dated on or before ${longDate(accs[0].opening.date)}, when the balances of ${accs[0].name} and ${accs[1].name} start, so it doesn't change those balances.`;
        const sameDay = sides.length === 2 && sides[0].opening.date === sides[1].opening.date;
        hint.textContent = sides.length === 0 ? '' : sameDay || sides.length === 1 ? sentence(sides) : sides.map((a) => sentence([a])).join(' ');
      };
      form.fromAccountId.onchange = sync;
      form.toAccountId.onchange = sync;
      form.date.addEventListener('input', sync);
      form.date.addEventListener('change', sync);
      sync();
    },
    onSave(form) {
      const fromAccountId = form.fromAccountId.value || null;
      const toAccountId = form.toAccountId.value || null;
      if (!fromAccountId && !toAccountId) return { field: 'fromAccountId', msg: 'Pick at least one of your accounts.' };
      if (fromAccountId === toAccountId) return { field: 'toAccountId', msg: 'Pick two different accounts.' };
      const amount = L.parseAmount(form.amount.value);
      if (!amount) return { field: 'amount', msg: 'Enter an amount, e.g. 1500 or 1500,50.' };
      if (!form.date.value) return { field: 'date', msg: 'Pick a date.' };
      const data = { type: 'move', amount, fromAccountId, toAccountId, date: form.date.value, note: form.note.value.trim() };
      if (isEdit) Object.assign(tx, data);
      else b.transactions.push({ id: L.uid(), ...data, categoryId: null, accountId: null, goalId: null });
      setViewPeriod(L.budgetPeriodOf(b, data.date));
    },
    onDelete: isEdit
      ? () => {
          if (!confirm('Delete this move?')) return false;
          b.transactions = b.transactions.filter((x) => x.id !== tx.id);
        }
      : null,
  });
}

// ---------- Period start ----------

const rangeText = (r) => `${dayMonth(r.start)} – ${dayMonth(r.end)}`;

// Moves the start of one period (payday early or late). The usual payday stays settings.startDay;
// the date belongs to the period whose usual payday is nearest (lib/period.js), and the preview
// shows the two periods it changes before saving.
export function openPeriodStart() {
  const b = budget();
  const key = viewPeriod;
  const start = L.budgetPeriodStart(b, key);
  const usual = L.budgetUsualStart(b, key);
  const moved = start !== usual;
  openDialog({
    title: 'Period start',
    body: `
      ${field('This period starts on', `<input name="start" type="date" value="${esc(start)}">`, 'start')}
      <p class="small muted period-preview" data-preview aria-live="polite"></p>
      <p class="small muted">Payday early or late? Pick the day this period's pay came in. Later periods still start on the ${ordinal(b.settings.startDay)}.</p>`,
    onReady(form) {
      const preview = form.querySelector('[data-preview]');
      const update = () => {
        const c = L.checkPeriodStart(b, form.start.value);
        preview.textContent = c.error ?? `${rangeText(c.before)}, then ${rangeText(c.after)}`;
      };
      form.start.addEventListener('input', update);
      form.start.addEventListener('change', update);
      update();
    },
    onSave(form) {
      const date = form.start.value;
      const res = L.setPeriodStart(b, date);
      if (!res.ok) return { field: 'start', msg: res.error };
      setViewPeriod(L.budgetPeriodOf(b, date));
    },
    // Back on the usual payday, the days that were on screen stay on screen.
    onDelete: moved
      ? () => {
          L.resetPeriodStart(b, key);
          setViewPeriod(L.budgetPeriodOf(b, start));
        }
      : null,
    deleteLabel: `Reset to usual payday (${dayMonth(usual)})`,
    deleteClass: 'btn',
  });
}

// ---------- Left to spend: customise ----------

function pickRow(c) {
  const sub = c.disabled ? c.reason : `${money(c.limit)} limit`;
  return `<li class="pick-row"${c.disabled ? '' : ' data-pick'}>
      <label class="check pick-check">
        <input type="checkbox" name="pick" value="${esc(`${c.kind}:${c.id}`)}"${c.picked ? ' checked' : ''}${c.disabled ? ' disabled' : ''}>
        ${emojiDot(c, 'sm')}
        <span class="pick-text"><span class="pick-name">${esc(c.name)}</span><span class="small muted">${esc(sub)}</span></span>
      </label>
      ${
        c.disabled
          ? ''
          : `<span class="move">
        <button type="button" class="icon-btn sm" data-pick-move="-1" aria-label="Move ${esc(c.name)} up">&#8593;</button>
        <button type="button" class="icon-btn sm" data-pick-move="1" aria-label="Move ${esc(c.name)} down">&#8595;</button>
      </span>`
      }
    </li>`;
}

// Which categories show under Left to spend on Home, and in what order (saved per budget).
export function openRingsCustomise() {
  const b = budget();
  const choices = L.ringChoices(b);
  openDialog({
    title: 'Customise Left to spend',
    body: `
      <p class="small muted pick-intro">Pick the categories to show under Left to spend. Use the arrows to change the order.</p>
      <ul class="list pick-list">${choices.map(pickRow).join('')}</ul>`,
    onReady(form) {
      const list = form.querySelector('.pick-list');
      const rows = () => [...list.querySelectorAll(':scope > [data-pick]')];
      // The first row can't go up and the last can't go down.
      const syncArrows = () => {
        const all = rows();
        all.forEach((li, i) => {
          li.querySelector('[data-pick-move="-1"]').disabled = i === 0;
          li.querySelector('[data-pick-move="1"]').disabled = i === all.length - 1;
        });
      };
      list.addEventListener('click', (e) => {
        const btn = e.target.closest('[data-pick-move]');
        if (!btn) return;
        const li = btn.closest('li');
        const all = rows();
        const to = all[all.indexOf(li) + Number(btn.dataset.pickMove)];
        if (!to) return;
        if (btn.dataset.pickMove === '-1') to.before(li);
        else to.after(li);
        syncArrows();
        (btn.disabled ? li.querySelector('[data-pick-move]:not(:disabled)') : btn)?.focus();
      });
      syncArrows();
    },
    onSave(form) {
      b.settings.rings = [...form.querySelectorAll('input[name="pick"]:checked')].map((input) => {
        const at = input.value.indexOf(':');
        return { kind: input.value.slice(0, at), id: input.value.slice(at + 1) };
      });
    },
  });
}

// ---------- Category ----------

const TAG_HELP = 'Needs are bills and essentials, wants are nice-to-haves, saving is money you put away. Your saving rule compares them with your income.';

export function openCategory(cat, kindForNew = 'expense') {
  const b = budget();
  const isEdit = Boolean(cat);
  const index = b.categories.length;
  // A new category's account: the first account for spending, the default income account for income.
  const newAccount = (kind) => (kind === 'income' ? L.defaultIncomeAccountId(b) : b.accounts[0]?.id);
  const c = cat || { name: '', kind: kindForNew, budget: 0, accountId: newAccount(kindForNew), ...L.categoryLook('', kindForNew, index) };
  const withAccount = showsAccount(b);
  let lookTouched = isEdit; // a new category's icon follows its name until the user picks one
  openDialog({
    title: isEdit ? 'Edit category' : 'Add category',
    body: `
      ${isEdit ? '' : seg('kind', c.kind, [['expense', 'Expense'], ['income', 'Income']])}
      ${field('Name', `<input name="name" maxlength="40" value="${esc(c.name)}">`, 'name')}
      ${emojiPicker(c.emoji, c.color)}
      <div class="field"><span>Colour</span>${colorPicker('color', c.color)}</div>
      <div data-only="expense">
        <div class="field"><span>Kind of spending</span>${seg('tag', c.tag ?? 'need', [['need', 'Need'], ['want', 'Want'], ['saving', 'Saving']])}</div>
        <p class="small muted">${TAG_HELP}</p>
        ${field('Monthly limit (R, optional)', `<input name="budget" inputmode="decimal" placeholder="0" value="${c.budget ? L.centsToInput(c.budget) : ''}">`, 'budget')}
      </div>
      <div data-account${withAccount ? '' : ' hidden'}>${field(accountLabel(c.kind), `<select name="accountId">${options(b.accounts, c.accountId)}</select>`)}</div>
      ${b.settings.split ? `<p class="small muted" data-only="expense">The budget (or this category's recurring bills, if higher) is reserved from this account's share of your income.</p>` : ''}`,
    onReady(form) {
      const picker = wireEmojiPicker(form, () => (lookTouched = true));
      const kind = () => (isEdit ? c.kind : form.kind.value);
      const suggest = () => {
        if (lookTouched) return;
        const look = L.categoryLook(form.name.value, kind(), index);
        picker.set(look.emoji, look.color);
        form.querySelector(`input[name="tag"][value="${look.tag ?? 'need'}"]`).checked = true;
      };
      const sync = () => {
        form.querySelectorAll('[data-only="expense"]').forEach((el) => (el.hidden = kind() !== 'expense'));
        form.querySelector('[data-account] .field > span').textContent = accountLabel(kind());
        suggest();
      };
      form.querySelectorAll('input[name="kind"]').forEach(
        (r) =>
          (r.onchange = () => {
            form.accountId.value = newAccount(kind()) ?? '';
            sync();
          }),
      );
      form.querySelectorAll('input[name="color"]').forEach((r) => r.addEventListener('change', () => (lookTouched = true)));
      form.name.addEventListener('input', suggest);
      sync();
    },
    onSave(form) {
      const name = form.name.value.trim();
      if (!name) return { field: 'name', msg: 'Give the category a name.' };
      const kind = isEdit ? c.kind : form.kind.value;
      const amount = kind === 'expense' ? amountOrZero(form.budget.value) : 0;
      if (amount == null) return { field: 'budget', msg: 'Enter an amount, or leave it empty.' };
      const accountId = form.accountId.value || null;
      const look = {
        emoji: L.cleanEmoji(form.emoji.value) || c.emoji,
        color: form.color.value,
        tag: kind === 'expense' ? form.tag.value : null,
      };
      if (isEdit) Object.assign(cat, { name, budget: amount, accountId, ...look });
      else b.categories.push({ id: L.uid(), name, kind, budget: amount, accountId, ...look, rollover: false, rolloverFrom: null });
    },
    onDelete: isEdit
      ? () => {
          const res = L.deleteCategory(structuredClone(b), cat.id);
          if (!res.ok) {
            toast(res.error);
            return false;
          }
          if (!confirm(`Delete "${cat.name}"? Its transactions move to "${res.movedTo.name}".`)) return false;
          L.deleteCategory(b, cat.id);
        }
      : null,
  });
}

// ---------- Recurring ----------

export function openRecurring(rec) {
  const b = budget();
  const isEdit = Boolean(rec);
  const r = rec || { type: 'expense', amount: 0, categoryId: null, accountId: null, note: '', day: 1 };
  const withAccount = showsAccount(b);
  openDialog({
    title: isEdit ? 'Edit recurring item' : 'Add recurring item',
    body: `
      ${seg('type', r.type, [['expense', 'Bill / debit order'], ['income', 'Income']])}
      ${field('Name', `<input name="note" maxlength="60" value="${esc(r.note)}" placeholder="e.g. Netflix, Salary">`, 'note')}
      ${field('Amount (R)', `<input name="amount" inputmode="decimal" placeholder="0.00" value="${r.amount ? L.centsToInput(r.amount) : ''}">`, 'amount')}
      ${field('Category', `<select name="categoryId"></select>`, 'categoryId')}
      <div data-account${withAccount ? '' : ' hidden'}>${field(accountLabel(r.type), `<select name="accountId">${options(b.accounts, r.accountId)}</select>`)}</div>
      ${field('Day of the month', `<input name="day" inputmode="numeric" value="${r.day}">`, 'day')}
      <p class="small muted">Added automatically on this day every month${isEdit ? '' : ', starting this month'}. For days past the end of a short month, it is added on the last day.</p>`,
    onReady(form) {
      const fill = (keepId) => {
        const type = form.type.value;
        form.categoryId.innerHTML = options(L.categoriesOfKind(b, type), keepId);
        form.querySelector('[data-account] .field > span').textContent = accountLabel(type);
        if (!isEdit || type !== r.type) sync();
      };
      // A new item (or a changed type) follows its category's account, else the default income account.
      const sync = () => (form.accountId.value = categoryAccount(b, form.categoryId.value) ?? '');
      form.querySelectorAll('input[name="type"]').forEach((x) => (x.onchange = () => fill(null)));
      form.categoryId.onchange = () => !isEdit && sync();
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
        accountId: form.accountId.value || null,
      };
      if (isEdit) Object.assign(rec, data);
      else b.recurring.push({ id: L.uid(), ...data, startMonth: L.monthKey(L.todayISO()), generated: [], subscription: false, reviewedOn: null });
      refreshAuto();
    },
    onDelete: isEdit
      ? () => {
          if (!confirm(`Stop "${rec.note}"? Transactions already added stay.`)) return false;
          L.deleteRecurring(b, rec.id);
        }
      : null,
  });
}

// ---------- Reminder ----------

export function openReminder(rem) {
  const b = budget();
  const isEdit = Boolean(rem);
  const m = rem || { title: '', date: '', leadDays: 14, amount: null, recurringId: null, newAmount: null, newNote: null, applied: false, dismissed: false };
  openDialog({
    title: isEdit ? 'Edit reminder' : 'Add reminder',
    body: `
      ${field('What to remember', `<input name="title" maxlength="80" value="${esc(m.title)}" placeholder="e.g. YouTube student discount ends">`, 'title')}
      ${field('Date', `<input name="date" type="date" value="${esc(m.date)}">`, 'date')}
      ${field('Warn me this many days before', `<input name="leadDays" inputmode="numeric" value="${m.leadDays}">`, 'leadDays')}
      ${field(
        'Change a recurring item on this date?',
        `<select name="recurringId" ${m.applied ? 'disabled' : ''}><option value="">No, just remind me</option>${options(b.recurring, m.recurringId, (r) => `${r.note} (${money(r.amount)})`)}</select>`,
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
      } else b.reminders.push({ id: L.uid(), applied: false, dismissed: false, ...data });
      refreshAuto();
    },
    onDelete: isEdit
      ? () => {
          if (!confirm('Delete this reminder?' + (m.recurringId && !m.applied ? ' The scheduled price change is cancelled.' : ''))) return false;
          b.reminders = b.reminders.filter((x) => x.id !== rem.id);
        }
      : null,
  });
}

export function reminderCalendar(m) {
  const safe = m.title.replace(/[^\w-]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'reminder';
  download(`${safe}.ics`, 'text/calendar', L.toICS(budget(), m));
}

// ---------- Budget settings ----------

export function openBudgetSettings() {
  const b = budget();
  openDialog({
    title: 'Budget settings',
    body: `
      ${field('Name', `<input name="name" maxlength="40" value="${esc(b.name)}">`, 'name')}
      <div class="field"><span>Colour</span>${accentPicker('accent', b.settings.accent)}</div>
      ${field('Period starts on day (1-31)', `<input name="startDay" inputmode="numeric" value="${b.settings.startDay}">`, 'startDay')}
      <p class="small muted" data-preview></p>
      <div class="field"><span>Income split across accounts</span>${seg('split', b.settings.split ? 'on' : 'off', [['on', 'On'], ['off', 'Off']])}</div>
      <p class="small muted">With the split on, each period's income is shared out across your accounts (Plan &rarr; Accounts).</p>
      <div class="field"><span>Saving rule</span>${rulePicker(b.settings.rule)}</div>`,
    onReady(form) {
      const preview = form.querySelector('[data-preview]');
      const update = () => (preview.textContent = startDayPreview(Number(form.startDay.value)));
      form.startDay.oninput = update;
      update();
      wireRulePicker(form);
    },
    onSave(form) {
      const name = form.name.value.trim();
      if (!name) return { field: 'name', msg: 'Give the budget a name.' };
      const startDay = Number(form.startDay.value);
      if (!Number.isInteger(startDay) || startDay < 1 || startDay > 31) return { field: 'startDay', msg: 'Use a day from 1 to 31.' };
      const rule = readRule(form);
      const ruleError = L.checkRule(rule);
      if (ruleError) return { field: 'rule', msg: ruleError };
      const dayChanged = startDay !== b.settings.startDay;
      b.name = name;
      b.settings.accent = form.accent.value;
      b.settings.startDay = startDay;
      b.settings.split = form.split.value === 'on';
      b.settings.rule = rule;
      if (dayChanged) {
        // One-off period starts that no longer fit the new payday are dropped (lib/period.js).
        b.settings.periodStarts = L.normalisePeriodStarts(b.settings.periodStarts, startDay);
        showCurrentPeriod();
      }
    },
  });
}
