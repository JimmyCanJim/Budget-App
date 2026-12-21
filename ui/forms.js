// Dialogs for the open budget: transaction, account, category, recurring item, reminder, budget settings.
import * as L from '../logic.js';
import { esc, money, amountOrZero, longDate, field, seg, options, toast, download, showsAccount } from './dom.js';
import { budget, viewPeriod, setViewPeriod, showCurrentPeriod, refreshAuto } from './store.js';
import { openDialog } from './dialog.js';
import { accentPicker, colorPicker, emojiPicker, wireEmojiPicker, startDayPreview, rulePicker, readRule, wireRulePicker } from './pickers.js';

// ---------- Transaction ----------

export function openTransaction(tx) {
  const b = budget();
  const d = b.settings.startDay;
  const isEdit = Boolean(tx);
  const today = L.todayISO();
  const defaultDate = L.periodOf(today, d) === viewPeriod ? today : L.periodRange(viewPeriod, d).start;
  const t = tx || { type: 'expense', amount: 0, categoryId: null, accountId: null, date: defaultDate, note: '' };
  const withAccount = showsAccount(b);

  openDialog({
    title: isEdit ? 'Edit transaction' : 'Add transaction',
    body: `
      ${seg('type', t.type, [['expense', 'Expense'], ['income', 'Income']])}
      ${field('Amount (R)', `<input name="amount" inputmode="decimal" autocomplete="off" placeholder="0.00" value="${t.amount ? L.centsToInput(t.amount) : ''}">`, 'amount')}
      ${field('Category', `<select name="categoryId"></select>`, 'categoryId')}
      <div data-only="expense">${field('Paid from account', `<select name="accountId">${options(b.accounts, t.accountId)}</select>`)}</div>
      ${field('Date', `<input name="date" type="date" value="${esc(t.date)}">`, 'date')}
      ${field('Note (optional)', `<input name="note" maxlength="80" value="${esc(t.note)}">`)}
      ${tx?.recurringId ? '<p class="small muted">Added automatically from a recurring item.</p>' : ''}`,
    onReady(form) {
      const fillCategories = (keepId) => {
        const type = form.type.value;
        form.categoryId.innerHTML = options(L.categoriesOfKind(b, type), keepId);
        form.querySelector('[data-only="expense"]').hidden = type !== 'expense' || !withAccount;
        if (!isEdit || type !== t.type) syncAccount();
      };
      const syncAccount = () => {
        const cat = L.categoryById(b, form.categoryId.value);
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
      else b.transactions.push({ id: L.uid(), ...data, goalId: null });
      setViewPeriod(L.periodOf(data.date, d));
    },
    onDelete: isEdit
      ? () => {
          if (!confirm('Delete this transaction?')) return false;
          b.transactions = b.transactions.filter((x) => x.id !== tx.id);
        }
      : null,
  });
}

// ---------- Account ----------

export function openAccount(acc) {
  const b = budget();
  const split = b.settings.split;
  const isEdit = Boolean(acc);
  const a = acc || { name: '', extra: 0, share: 0 };
  const othersShare = b.accounts.filter((x) => x.id !== a.id).reduce((s, x) => s + x.share, 0);
  openDialog({
    title: isEdit ? 'Edit account' : 'Add account',
    body: `
      ${field('Name', `<input name="name" maxlength="40" value="${esc(a.name)}" placeholder="e.g. Credit card">`, 'name')}
      ${
        split
          ? `${field('Extra fixed amount each month (R, optional)', `<input name="extra" inputmode="decimal" placeholder="0" value="${a.extra ? L.centsToInput(a.extra) : ''}">`, 'extra')}
      ${field('Share of what is left (%)', `<input name="share" inputmode="numeric" placeholder="0" value="${a.share || ''}">`, 'share')}
      <p class="small muted">Order of the split: planned expenses for this account's categories, then the extra fixed amount, then this % of whatever income is left. Other accounts already take ${othersShare}% of the remainder.</p>`
          : ''
      }`,
    onSave(form) {
      const name = form.name.value.trim();
      if (!name) return { field: 'name', msg: 'Give the account a name.' };
      let { extra, share } = a;
      if (split) {
        extra = amountOrZero(form.extra.value);
        if (extra == null) return { field: 'extra', msg: 'Enter an amount, or leave it empty.' };
        const shareStr = form.share.value.trim();
        share = shareStr === '' ? 0 : Number(shareStr);
        if (!Number.isInteger(share) || share < 0 || share > 100) return { field: 'share', msg: 'Use a whole number from 0 to 100.' };
      }
      if (isEdit) Object.assign(acc, { name, extra, share });
      else b.accounts.push({ id: L.uid(), name, extra, share });
    },
    onDelete: isEdit
      ? () => {
          if (b.accounts.length === 1) {
            toast('You need at least one account.');
            return false;
          }
          const fallback = b.accounts.find((x) => x.id !== acc.id);
          if (!confirm(`Delete "${acc.name}"? Its categories and expenses move to "${fallback.name}".`)) return false;
          L.deleteAccount(b, acc.id);
        }
      : null,
  });
}

// ---------- Category ----------

const TAG_HELP = 'Needs are bills and essentials, wants are nice-to-haves, saving is money you put away. Your saving rule compares them with your income.';

export function openCategory(cat, kindForNew = 'expense') {
  const b = budget();
  const isEdit = Boolean(cat);
  const index = b.categories.length;
  const c = cat || { name: '', kind: kindForNew, budget: 0, accountId: b.accounts[0]?.id, ...L.categoryLook('', kindForNew, index) };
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
        <div${withAccount ? '' : ' hidden'}>${field('Paid from account', `<select name="accountId">${options(b.accounts, c.accountId)}</select>`)}</div>
        ${b.settings.split ? `<p class="small muted">The budget (or this category's recurring bills, if higher) is reserved from this account's share of your income.</p>` : ''}
      </div>`,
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
        form.querySelector('[data-only="expense"]').hidden = kind() !== 'expense';
        suggest();
      };
      form.querySelectorAll('input[name="kind"]').forEach((r) => (r.onchange = sync));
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
      const accountId = kind === 'expense' ? form.accountId.value : null;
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
      <div data-only="expense">${field('Paid from account', `<select name="accountId">${options(b.accounts, r.accountId)}</select>`)}</div>
      ${field('Day of the month', `<input name="day" inputmode="numeric" value="${r.day}">`, 'day')}
      <p class="small muted">Added automatically on this day every month${isEdit ? '' : ', starting this month'}. For days past the end of a short month, it is added on the last day.</p>`,
    onReady(form) {
      const fill = (keepId) => {
        const type = form.type.value;
        form.categoryId.innerHTML = options(L.categoriesOfKind(b, type), keepId);
        form.querySelector('[data-only="expense"]').hidden = type !== 'expense' || !withAccount;
        sync();
      };
      const sync = () => {
        const cat = L.categoryById(b, form.categoryId.value);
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
      if (dayChanged) showCurrentPeriod();
    },
  });
}
