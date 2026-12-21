// Pure budgeting logic. No DOM access, so it can be unit-tested in Node.

export const STORAGE_KEY = 'budget-app-v1';
export const SCHEMA_VERSION = 1;

const DEFAULT_EXPENSE_CATEGORIES = [
  'Rent / Bond',
  'Groceries',
  'Fuel',
  'Electricity & Water',
  'Airtime / Data',
  'Insurance',
  'Medical Aid',
  'Eating Out',
  'Entertainment',
  'Other',
];
const DEFAULT_INCOME_CATEGORIES = ['Salary', 'Other Income'];
const DEFAULT_ACCOUNTS = [
  { name: 'Credit', share: 0 },
  { name: 'Debit', share: 0 },
  { name: 'Savings', share: 100 },
];

export function uid() {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
}

export function defaultState() {
  const accounts = DEFAULT_ACCOUNTS.map((a) => ({ id: uid(), name: a.name, extra: 0, share: a.share }));
  const debit = accounts[1];
  return {
    version: SCHEMA_VERSION,
    accounts,
    categories: [
      ...DEFAULT_EXPENSE_CATEGORIES.map((name) => ({ id: uid(), name, kind: 'expense', budget: 0, accountId: debit.id })),
      ...DEFAULT_INCOME_CATEGORIES.map((name) => ({ id: uid(), name, kind: 'income', budget: 0, accountId: null })),
    ],
    transactions: [],
    recurring: [],
    reminders: [],
    lastBackup: null,
  };
}

// ---------- Dates (local time, ISO strings) ----------

const pad2 = (n) => String(n).padStart(2, '0');

export function todayISO(now = new Date()) {
  return `${now.getFullYear()}-${pad2(now.getMonth() + 1)}-${pad2(now.getDate())}`;
}

export function monthKey(dateISO) {
  return dateISO.slice(0, 7);
}

export function addMonths(key, n) {
  const [y, m] = key.split('-').map(Number);
  const total = y * 12 + (m - 1) + n;
  return `${Math.floor(total / 12)}-${pad2((total % 12) + 1)}`;
}

export function daysInMonth(key) {
  const [y, m] = key.split('-').map(Number);
  return new Date(y, m, 0).getDate();
}

export function monthRange(startKey, endKey) {
  const out = [];
  for (let k = startKey; k <= endKey; k = addMonths(k, 1)) out.push(k);
  return out;
}

export function monthLabel(key, opts = { month: 'long', year: 'numeric' }) {
  const [y, m] = key.split('-').map(Number);
  return new Date(y, m - 1, 1).toLocaleDateString('en-ZA', opts);
}

// ---------- Money (stored as integer cents) ----------

const moneyFmt = new Intl.NumberFormat('en-ZA', { style: 'currency', currency: 'ZAR' });

export function formatMoney(cents) {
  return moneyFmt.format(cents / 100);
}

// Accepts "1234.56", "1234,56", "1 234,56", "R1,234.50". Returns cents or null.
export function parseAmount(input) {
  if (input == null) return null;
  let s = String(input).replace(/[\sR ]/gi, '');
  if (s.includes(',') && s.includes('.')) s = s.replace(/,/g, '');
  else s = s.replace(',', '.');
  if (!/^\d+(\.\d{1,2})?$/.test(s)) return null;
  const cents = Math.round(parseFloat(s) * 100);
  return cents > 0 ? cents : null;
}

// Value for an <input>, e.g. 123450 -> "1234.50"
export function centsToInput(cents) {
  return (cents / 100).toFixed(2);
}

// ---------- Queries ----------

export function categoryById(state, id) {
  return state.categories.find((c) => c.id === id) || null;
}

export function categoriesOfKind(state, kind) {
  return state.categories.filter((c) => c.kind === kind);
}

export function transactionsInMonth(state, key) {
  return state.transactions
    .filter((t) => monthKey(t.date) === key)
    .sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));
}

export function monthSummary(state, key) {
  const txs = transactionsInMonth(state, key);
  let income = 0;
  let expense = 0;
  const spentBy = new Map();
  for (const t of txs) {
    if (t.type === 'income') income += t.amount;
    else {
      expense += t.amount;
      spentBy.set(t.categoryId, (spentBy.get(t.categoryId) || 0) + t.amount);
    }
  }
  const byCategory = categoriesOfKind(state, 'expense').map((c) => {
    const spent = spentBy.get(c.id) || 0;
    return {
      category: c,
      spent,
      budget: c.budget,
      remaining: c.budget - spent,
      pct: c.budget > 0 ? spent / c.budget : null,
    };
  });
  const totalBudget = byCategory.reduce((s, r) => s + r.budget, 0);
  return { income, expense, balance: income - expense, byCategory, totalBudget };
}

export function history(state, endKey, months) {
  return monthRange(addMonths(endKey, -(months - 1)), endKey).map((key) => {
    const s = monthSummary(state, key);
    return { key, income: s.income, expense: s.expense };
  });
}

// Budget status for a category row: 'none' | 'ok' | 'near' | 'over'
export function budgetStatus(row) {
  if (!row.budget) return 'none';
  if (row.spent > row.budget) return 'over';
  if (row.spent >= row.budget * 0.9) return 'near';
  return 'ok';
}

// ---------- Income split across accounts ----------

export function accountById(state, id) {
  return state.accounts.find((a) => a.id === id) || null;
}

// Planned expense for a category in a month: its budget, or its recurring bills
// (at the amount due that month) if higher.
export function plannedForCategory(state, cat, key) {
  const recurringTotal = state.recurring
    .filter((r) => r.type === 'expense' && r.categoryId === cat.id)
    .reduce((s, r) => s + recurringAmountOn(state, r, chargeDate(r, key)), 0);
  return Math.max(cat.budget, recurringTotal);
}

// Splits the month's logged income across accounts:
//   1. each account's planned expenses (account order, until income runs out)
//   2. each account's extra fixed amount (account order)
//   3. the remainder by each account's % share (only when shares total 100%)
// Rounding cents from step 3 go to the last account with a share.
export function allocate(state, key) {
  const { income } = monthSummary(state, key);
  const expenseCats = categoriesOfKind(state, 'expense');
  const monthTx = transactionsInMonth(state, key).filter((t) => t.type === 'expense');

  const rows = state.accounts.map((acc) => {
    const need = expenseCats
      .filter((c) => c.accountId === acc.id)
      .reduce((s, c) => s + plannedForCategory(state, c, key), 0);
    const spent = monthTx.filter((t) => t.accountId === acc.id).reduce((s, t) => s + t.amount, 0);
    return { account: acc, need, extra: acc.extra, coveredNeed: 0, coveredExtra: 0, fromRemainder: 0, spent };
  });

  let available = income;
  for (const r of rows) {
    r.coveredNeed = Math.min(r.need, available);
    available -= r.coveredNeed;
  }
  for (const r of rows) {
    r.coveredExtra = Math.min(r.extra, available);
    available -= r.coveredExtra;
  }

  const remainder = available;
  const shareTotal = state.accounts.reduce((s, a) => s + a.share, 0);
  const sharesValid = shareTotal === 100;
  let unallocated = remainder;
  if (sharesValid && remainder > 0) {
    let given = 0;
    for (const r of rows) {
      r.fromRemainder = Math.floor((remainder * r.account.share) / 100);
      given += r.fromRemainder;
    }
    const last = [...rows].reverse().find((r) => r.account.share > 0);
    last.fromRemainder += remainder - given;
    unallocated = 0;
  }

  for (const r of rows) {
    r.allocated = r.coveredNeed + r.coveredExtra + r.fromRemainder;
    r.short = r.need - r.coveredNeed + (r.extra - r.coveredExtra);
    r.left = r.allocated - r.spent;
  }

  const accountIds = new Set(state.accounts.map((a) => a.id));
  const unassignedSpent = monthTx.filter((t) => !accountIds.has(t.accountId)).reduce((s, t) => s + t.amount, 0);

  return {
    income,
    rows,
    remainder,
    shareTotal,
    sharesValid,
    unallocated,
    shortfall: rows.reduce((s, r) => s + r.short, 0),
    unassignedSpent,
  };
}

// Deletes an account, moving categories, expenses and recurring items to the
// first remaining account. Its % share is dropped (the UI flags shares != 100%).
export function deleteAccount(state, id) {
  if (!accountById(state, id)) return { ok: false, error: 'Account not found.' };
  const remaining = state.accounts.filter((a) => a.id !== id);
  if (remaining.length === 0) return { ok: false, error: 'You need at least one account.' };
  const fallback = remaining[0];
  for (const c of state.categories) if (c.accountId === id) c.accountId = fallback.id;
  for (const t of state.transactions) if (t.accountId === id) t.accountId = fallback.id;
  for (const r of state.recurring) if (r.accountId === id) r.accountId = fallback.id;
  state.accounts = remaining;
  return { ok: true, movedTo: fallback };
}

export function moveAccount(state, id, delta) {
  const i = state.accounts.findIndex((a) => a.id === id);
  const j = i + delta;
  if (i < 0 || j < 0 || j >= state.accounts.length) return;
  [state.accounts[i], state.accounts[j]] = [state.accounts[j], state.accounts[i]];
}

// ---------- Recurring ----------

export function recurringById(state, id) {
  return state.recurring.find((r) => r.id === id) || null;
}

// The date a recurring item is charged in a month (day clamped to month length).
export function chargeDate(r, key) {
  return `${key}-${pad2(Math.min(r.day, daysInMonth(key)))}`;
}

// The latest not-yet-applied price-change reminder for r that is in effect on date.
function pendingChangeOn(state, r, date) {
  return (state.reminders || [])
    .filter((m) => m.recurringId === r.id && m.newAmount && !m.applied && m.date <= date)
    .sort((a, b) => (a.date < b.date ? 1 : -1))[0] || null;
}

// Amount (and note) of a recurring item on a date, including scheduled price changes.
export function recurringAmountOn(state, r, date) {
  const change = pendingChangeOn(state, r, date);
  return change ? change.newAmount : r.amount;
}

function recurringNoteOn(state, r, date) {
  const change = pendingChangeOn(state, r, date);
  return change && change.newNote ? change.newNote : r.note;
}

// Adds a transaction for every recurring item whose day has arrived in each month
// from its start month up to today, unless that month was already generated.
// Uses the amount in effect on each charge date, so run this BEFORE applyReminders.
// Mutates state; returns the number of transactions added.
export function applyRecurring(state, today) {
  const currentKey = monthKey(today);
  let added = 0;
  for (const r of state.recurring) {
    if (!r.generated) r.generated = [];
    for (const key of monthRange(r.startMonth, currentKey)) {
      if (r.generated.includes(key)) continue;
      const date = chargeDate(r, key);
      if (date > today) continue;
      state.transactions.push({
        id: uid(),
        date,
        type: r.type,
        amount: recurringAmountOn(state, r, date),
        categoryId: r.categoryId,
        accountId: r.type === 'expense' ? r.accountId ?? null : null,
        note: recurringNoteOn(state, r, date),
        recurringId: r.id,
      });
      r.generated.push(key);
      added++;
    }
  }
  return added;
}

// Deletes a recurring item. Already-generated transactions stay (they are history);
// reminders linked to it become plain reminders.
export function deleteRecurring(state, id) {
  state.recurring = state.recurring.filter((r) => r.id !== id);
  for (const m of state.reminders) {
    if (m.recurringId === id) {
      m.recurringId = null;
      m.newAmount = null;
      m.newNote = null;
    }
  }
}

// ---------- Reminders ----------

export function addDays(dateISO, n) {
  const [y, m, d] = dateISO.split('-').map(Number);
  return todayISO(new Date(y, m - 1, d + n));
}

export function daysBetween(fromISO, toISO) {
  const toUTC = (s) => {
    const [y, m, d] = s.split('-').map(Number);
    return Date.UTC(y, m - 1, d);
  };
  return Math.round((toUTC(toISO) - toUTC(fromISO)) / 86400000);
}

// Bakes due price changes into their recurring items. Run AFTER applyRecurring.
// Returns the reminders that were applied.
export function applyReminders(state, today) {
  const applied = [];
  const due = state.reminders
    .filter((m) => m.recurringId && m.newAmount && !m.applied && m.date <= today)
    .sort((a, b) => (a.date < b.date ? -1 : 1));
  for (const m of due) {
    const r = recurringById(state, m.recurringId);
    if (!r) continue;
    r.amount = m.newAmount;
    if (m.newNote) r.note = m.newNote;
    m.applied = true;
    applied.push(m);
  }
  return applied;
}

// Reminders to show on the Overview: not dismissed and inside their lead window.
export function visibleReminders(state, today) {
  return state.reminders
    .filter((m) => !m.dismissed && today >= addDays(m.date, -m.leadDays))
    .sort((a, b) => (a.date < b.date ? -1 : 1));
}

function icsText(s) {
  return String(s ?? '')
    .replace(/\\/g, '\\\\')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,')
    .replace(/\r?\n/g, '\\n');
}

// An all-day calendar event with an alert at 09:00 on the lead day (and on the day).
export function toICS(state, m, now = new Date()) {
  const ymd = (iso) => iso.replace(/-/g, '');
  const stamp = now.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Budget//Reminders//EN',
    'CALSCALE:GREGORIAN',
    'BEGIN:VEVENT',
    `UID:${m.id}@budget-app`,
    `DTSTAMP:${stamp}`,
    `DTSTART;VALUE=DATE:${ymd(m.date)}`,
    `DTEND;VALUE=DATE:${ymd(addDays(m.date, 1))}`,
    `SUMMARY:${icsText(m.title)}`,
  ];
  const desc = reminderDescription(state, m);
  if (desc) lines.push(`DESCRIPTION:${icsText(desc)}`);
  const alarm = (trigger) => ['BEGIN:VALARM', 'ACTION:DISPLAY', `DESCRIPTION:${icsText(m.title)}`, `TRIGGER:${trigger}`, 'END:VALARM'];
  if (m.leadDays > 0) lines.push(...alarm(`-PT${m.leadDays * 24 - 9}H`));
  lines.push(...alarm('PT9H'));
  lines.push('END:VEVENT', 'END:VCALENDAR');
  return lines.join('\r\n') + '\r\n';
}

// Human summary of what a reminder does, e.g. "YouTube Premium: R 39,00 → R 89,00".
export function reminderDescription(state, m) {
  const r = m.recurringId ? recurringById(state, m.recurringId) : null;
  if (r && m.newAmount) {
    const from = m.applied ? null : formatMoney(r.amount);
    const name = m.newNote && m.newNote !== r.note ? `${r.note || 'Bill'} → ${m.newNote}` : r.note || 'Recurring bill';
    return from ? `${name}: ${from} → ${formatMoney(m.newAmount)}` : `${name}: now ${formatMoney(m.newAmount)}`;
  }
  return m.amount ? `About ${formatMoney(m.amount)}` : '';
}

// ---------- Mutations ----------

// Deletes a category, moving its transactions and recurring items to another
// category of the same kind (preferring one named "Other..."). Refuses if it is
// the last category of its kind.
export function deleteCategory(state, id) {
  const cat = categoryById(state, id);
  if (!cat) return { ok: false, error: 'Category not found.' };
  const siblings = categoriesOfKind(state, cat.kind).filter((c) => c.id !== id);
  if (siblings.length === 0) {
    return { ok: false, error: `You need at least one ${cat.kind} category.` };
  }
  const fallback = siblings.find((c) => /^other/i.test(c.name)) || siblings[0];
  for (const t of state.transactions) if (t.categoryId === id) t.categoryId = fallback.id;
  for (const r of state.recurring) if (r.categoryId === id) r.categoryId = fallback.id;
  state.categories = state.categories.filter((c) => c.id !== id);
  return { ok: true, movedTo: fallback };
}

// ---------- Import / export ----------

function csvCell(v) {
  const s = String(v ?? '');
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function toCSV(state) {
  const rows = [['Date', 'Type', 'Category', 'Account', 'Amount', 'Note']];
  const txs = [...state.transactions].sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
  for (const t of txs) {
    const cat = categoryById(state, t.categoryId);
    const acc = t.type === 'expense' ? accountById(state, t.accountId) : null;
    rows.push([t.date, t.type, cat ? cat.name : 'Uncategorised', acc ? acc.name : '', (t.amount / 100).toFixed(2), t.note || '']);
  }
  return rows.map((r) => r.map(csvCell).join(',')).join('\r\n') + '\r\n';
}

const isDate = (s) => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s);
const isCents = (n) => Number.isInteger(n) && n >= 0;
const isKind = (k) => k === 'income' || k === 'expense';

// Validates parsed backup JSON. Returns a clean state or throws Error with a reason.
export function validateImport(data) {
  if (!data || typeof data !== 'object') throw new Error('File is not a budget backup.');
  if (data.version !== SCHEMA_VERSION) throw new Error('Unsupported backup version.');
  const { accounts, categories, transactions, recurring } = data;
  if (!Array.isArray(accounts) || !Array.isArray(categories) || !Array.isArray(transactions) || !Array.isArray(recurring)) {
    throw new Error('Backup is missing accounts, categories, transactions or recurring items.');
  }
  if (accounts.length === 0) throw new Error('Backup has no accounts.');
  for (const a of accounts) {
    if (!a.id || typeof a.name !== 'string' || !isCents(a.extra) || !Number.isInteger(a.share) || a.share < 0 || a.share > 100) {
      throw new Error('Backup has an invalid account.');
    }
  }
  for (const c of categories) {
    if (!c.id || typeof c.name !== 'string' || !isKind(c.kind) || !isCents(c.budget)) {
      throw new Error('Backup has an invalid category.');
    }
  }
  for (const t of transactions) {
    if (!t.id || !isDate(t.date) || !isKind(t.type) || !isCents(t.amount)) {
      throw new Error('Backup has an invalid transaction.');
    }
  }
  for (const r of recurring) {
    if (!r.id || !isKind(r.type) || !isCents(r.amount) || !Number.isInteger(r.day) || !/^\d{4}-\d{2}$/.test(r.startMonth)) {
      throw new Error('Backup has an invalid recurring item.');
    }
  }
  const reminders = data.reminders ?? [];
  if (!Array.isArray(reminders)) throw new Error('Backup has invalid reminders.');
  for (const m of reminders) {
    if (!m.id || typeof m.title !== 'string' || !isDate(m.date) || !Number.isInteger(m.leadDays) || m.leadDays < 0) {
      throw new Error('Backup has an invalid reminder.');
    }
  }
  for (const kind of ['income', 'expense']) {
    if (!categories.some((c) => c.kind === kind)) throw new Error(`Backup has no ${kind} categories.`);
  }
  return {
    version: SCHEMA_VERSION,
    accounts,
    categories,
    transactions,
    recurring: recurring.map((r) => ({ ...r, generated: Array.isArray(r.generated) ? r.generated : [] })),
    reminders,
    lastBackup: data.lastBackup ?? null,
  };
}

// ---------- Persistence ----------

export function loadState(storage) {
  const raw = storage.getItem(STORAGE_KEY);
  if (!raw) return defaultState();
  try {
    return validateImport(JSON.parse(raw));
  } catch {
    // Keep the unreadable data aside instead of silently overwriting it.
    storage.setItem(`${STORAGE_KEY}-corrupt-${Date.now()}`, raw);
    return defaultState();
  }
}

export function saveState(storage, state) {
  storage.setItem(STORAGE_KEY, JSON.stringify(state));
}
