// Storage root (plan D1): versioning, v1 migration, validation, budgets in the root.
// Pure functions; the UI owns the one mutable root (ui/store.js).
import { uid } from './ids.js';
import { todayISO } from './dates.js';
import { DEFAULT_ACCENT, ACCENT_KEYS, CATEGORY_COLOR_KEYS } from './palette.js';
import { TEMPLATES, DEFAULT_RULE, categoryLook } from './templates.js';

export const STORAGE_KEY = 'budget-app';
export const LEGACY_V1_KEY = 'budget-app-v1';
export const SCHEMA_VERSION = 2;

// Id of the budget created by migrating the v1 key, fixed so that migrating the
// same v1 data twice gives the same root. Budgets created later get random ids.
const MIGRATED_BUDGET_ID = 'household';
const V1_VERSION = 1;
const TAGS = ['need', 'want', 'saving'];

const isObj = (x) => x !== null && typeof x === 'object' && !Array.isArray(x);
const isDate = (s) => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s);
const isMonth = (s) => typeof s === 'string' && /^\d{4}-\d{2}$/.test(s);
const isCents = (n) => Number.isInteger(n) && n >= 0;
const isKind = (k) => k === 'income' || k === 'expense';
const isV1Tx = (t) => isKind(t.type);
const isV2Tx = (t) => isKind(t.type) || ((t.type === 'save' || t.type === 'withdraw') && typeof t.goalId === 'string' && t.goalId !== '');

// Record checks shared by v1 files and v2 budgets (same messages as the v1 importer).
function checkLedger(data, isTx) {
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
    if (!t.id || !isDate(t.date) || !isTx(t) || !isCents(t.amount)) {
      throw new Error('Backup has an invalid transaction.');
    }
  }
  for (const r of recurring) {
    if (!r.id || !isKind(r.type) || !isCents(r.amount) || !Number.isInteger(r.day) || !isMonth(r.startMonth)) {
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
  return reminders;
}

// ---------- v1 ----------

// Validates a v1 file or v1 localStorage value (the v1 importer, unchanged). Returns a clean v1 state.
export function validateV1(data) {
  if (!data || typeof data !== 'object') throw new Error('File is not a budget backup.');
  if (data.version !== V1_VERSION) throw new Error('Unsupported backup version.');
  const reminders = checkLedger(data, isV1Tx);
  return {
    version: V1_VERSION,
    accounts: data.accounts,
    categories: data.categories,
    transactions: data.transactions,
    recurring: data.recurring.map((r) => ({ ...r, generated: Array.isArray(r.generated) ? r.generated : [] })),
    reminders,
    lastBackup: data.lastBackup ?? null,
  };
}

// Earliest date in the ledger: when a budget with history started.
function earliestDate(b) {
  const dates = [...b.transactions.map((t) => t.date), ...b.recurring.map((r) => `${r.startMonth}-01`)];
  return dates.length ? dates.reduce((a, c) => (c < a ? c : a)) : null;
}

function budgetFromV1(v1, { id, name, today }) {
  return normaliseBudget(
    {
      id,
      name,
      createdOn: earliestDate(v1) ?? today,
      settings: { accent: DEFAULT_ACCENT, startDay: 1, split: true, rule: { ...DEFAULT_RULE } },
      dismissedUnspent: null,
      accounts: v1.accounts,
      categories: v1.categories,
      transactions: v1.transactions,
      recurring: v1.recurring,
      reminders: v1.reminders,
      goals: [],
      wishlist: [],
    },
    { today },
  );
}

// A validated v1 state -> v2 root with one budget. Keeps every record id; never mutates v1.
export function migrateV1(v1, { id = MIGRATED_BUDGET_ID, name = 'Household', today = todayISO() } = {}) {
  const budget = budgetFromV1(v1, { id, name, today });
  return { version: SCHEMA_VERSION, activeBudgetId: budget.id, budgets: [budget], lastBackup: isDate(v1.lastBackup) ? v1.lastBackup : null };
}

// ---------- v2 ----------

function validRule(r) {
  if (!isObj(r)) return false;
  const parts = [r.need, r.want, r.saving];
  return parts.every((n) => Number.isInteger(n) && n >= 0 && n <= 100) && r.need + r.want + r.saving === 100;
}

function normaliseCategory(c, index) {
  const look = categoryLook(c.name, c.kind, index);
  return {
    ...c,
    accountId: c.accountId ?? null,
    emoji: typeof c.emoji === 'string' && c.emoji.trim() ? c.emoji : look.emoji,
    color: CATEGORY_COLOR_KEYS.includes(c.color) ? c.color : look.color,
    tag: c.kind === 'income' ? null : TAGS.includes(c.tag) ? c.tag : look.tag,
    rollover: c.rollover === true,
    rolloverFrom: isMonth(c.rolloverFrom) ? c.rolloverFrom : null,
  };
}

function normaliseTransaction(t) {
  return { ...t, categoryId: t.categoryId ?? null, accountId: t.accountId ?? null, goalId: t.goalId ?? null, note: t.note ?? '' };
}

function normaliseRecurring(r) {
  return {
    ...r,
    generated: Array.isArray(r.generated) ? [...r.generated] : [],
    subscription: r.subscription === true,
    reviewedOn: isDate(r.reviewedOn) ? r.reviewedOn : null,
  };
}

// Fills every optional field with its default ("additive within v2"). Returns new objects;
// running it again on its own output changes nothing.
export function normaliseBudget(b, { today = todayISO() } = {}) {
  const s = isObj(b.settings) ? b.settings : {};
  return {
    id: b.id,
    name: b.name,
    createdOn: isDate(b.createdOn) ? b.createdOn : earliestDate(b) ?? today,
    settings: {
      accent: ACCENT_KEYS.includes(s.accent) ? s.accent : DEFAULT_ACCENT,
      startDay: Number.isInteger(s.startDay) && s.startDay >= 1 && s.startDay <= 31 ? s.startDay : 1,
      split: typeof s.split === 'boolean' ? s.split : true,
      rule: validRule(s.rule)
        ? { need: s.rule.need, want: s.rule.want, saving: s.rule.saving, combined: s.rule.combined === true }
        : { ...DEFAULT_RULE },
    },
    dismissedUnspent: isMonth(b.dismissedUnspent) ? b.dismissedUnspent : null,
    accounts: b.accounts.map((a) => ({ ...a })),
    categories: b.categories.map(normaliseCategory),
    transactions: b.transactions.map(normaliseTransaction),
    recurring: b.recurring.map(normaliseRecurring),
    reminders: (b.reminders ?? []).map((m) => ({ ...m })),
    goals: Array.isArray(b.goals) ? b.goals.map((g) => ({ ...g })) : [],
    wishlist: Array.isArray(b.wishlist) ? b.wishlist.map((w) => ({ ...w })) : [],
  };
}

// Validates a v2 root and returns it normalised; a dangling activeBudgetId is repaired.
export function validateRoot(data, { today = todayISO() } = {}) {
  if (!isObj(data)) throw new Error('File is not a budget backup.');
  if (data.version !== SCHEMA_VERSION) throw new Error('Unsupported backup version.');
  if (!Array.isArray(data.budgets) || data.budgets.length === 0) throw new Error('Backup has no budgets.');
  const seen = new Set();
  for (const b of data.budgets) {
    if (!isObj(b) || typeof b.id !== 'string' || !b.id || typeof b.name !== 'string') throw new Error('Backup has an invalid budget.');
    if (seen.has(b.id)) throw new Error('Backup has duplicate budget ids.');
    seen.add(b.id);
    checkLedger(b, isV2Tx);
    if (b.goals !== undefined && !Array.isArray(b.goals)) throw new Error('Backup has invalid goals.');
    if (b.wishlist !== undefined && !Array.isArray(b.wishlist)) throw new Error('Backup has an invalid wishlist.');
  }
  const budgets = data.budgets.map((b) => normaliseBudget(b, { today }));
  const activeBudgetId = budgets.some((b) => b.id === data.activeBudgetId) ? data.activeBudgetId : budgets[0].id;
  return { version: SCHEMA_VERSION, activeBudgetId, budgets, lastBackup: isDate(data.lastBackup) ? data.lastBackup : null };
}

// Any parsed backup or stored value -> a valid v2 root. Idempotent: upgrade(upgrade(x)) equals upgrade(x).
export function upgrade(data, opts = {}) {
  if (!isObj(data)) throw new Error('File is not a budget backup.');
  if (data.version === V1_VERSION) return migrateV1(validateV1(data), { today: opts.today });
  if (data.version === SCHEMA_VERSION) return validateRoot(data, { today: opts.today });
  if (typeof data.version === 'number' && data.version > SCHEMA_VERSION) {
    throw new Error('This backup is from a newer version of the app.');
  }
  throw new Error('Unsupported backup version.');
}

// ---------- Budgets in the root ----------

export function createBudget({ name = 'Household', template = 'household', startDay = 1, split = true, accent = DEFAULT_ACCENT, rule = DEFAULT_RULE, today = todayISO() } = {}) {
  const t = TEMPLATES[template] ?? TEMPLATES.household;
  const accounts = t.accounts.map((a) => ({ id: uid(), name: a.name, extra: 0, share: a.share }));
  const expenseAccount = accounts.find((a) => a.name === t.expenseAccount) ?? accounts[0];
  const names = [...t.expense.map((n) => [n, 'expense']), ...t.income.map((n) => [n, 'income'])];
  const categories = names.map(([n, kind], i) => ({
    id: uid(),
    name: n,
    kind,
    budget: 0,
    accountId: kind === 'expense' ? expenseAccount.id : null,
    ...categoryLook(n, kind, i),
    rollover: false,
    rolloverFrom: null,
  }));
  return normaliseBudget(
    {
      id: uid(),
      name,
      createdOn: today,
      settings: { accent, startDay, split, rule: { ...rule } },
      dismissedUnspent: null,
      accounts,
      categories,
      transactions: [],
      recurring: [],
      reminders: [],
      goals: [],
      wishlist: [],
    },
    { today },
  );
}

// W1: a fresh install starts with one Household budget (W2 replaces this with the wizard).
export function freshRoot({ today = todayISO() } = {}) {
  const b = createBudget({ name: 'Household', today });
  return { version: SCHEMA_VERSION, activeBudgetId: b.id, budgets: [b], lastBackup: null };
}

export function activeBudget(root) {
  return root.budgets.find((b) => b.id === root.activeBudgetId) ?? root.budgets[0] ?? null;
}

// Adds a budget and makes it the active one.
export function addBudget(root, budget) {
  root.budgets.push(budget);
  root.activeBudgetId = budget.id;
  return budget;
}

// Removes a budget and only its own data. Refuses the last budget.
export function deleteBudget(root, id) {
  const i = root.budgets.findIndex((b) => b.id === id);
  if (i < 0) return { ok: false, error: 'Budget not found.' };
  if (root.budgets.length === 1) return { ok: false, error: 'You need at least one budget.' };
  root.budgets.splice(i, 1);
  if (root.activeBudgetId === id) root.activeBudgetId = root.budgets[0].id;
  return { ok: true };
}

// Reads a parsed backup file without changing the given root:
//   v1 file -> { kind: 'v1', budget, root }: added as a new budget (new budget id, v1 record ids kept), made active.
//   v2 file -> { kind: 'v2', root }: replaces everything.
export function restoreBackup(root, data, { today = todayISO() } = {}) {
  if (isObj(data) && data.version === V1_VERSION) {
    const v1 = validateV1(data);
    const name = root.budgets.length ? 'Household (restored)' : 'Household';
    const budget = budgetFromV1(v1, { id: uid(), name, today });
    return { kind: 'v1', budget, root: { ...root, budgets: [...root.budgets, budget], activeBudgetId: budget.id } };
  }
  return { kind: 'v2', root: upgrade(data, { today }) };
}

// ---------- Persistence ----------

const CORRUPT_PREFIX = `${STORAGE_KEY}-corrupt-`;

// v2 key -> upgrade; else v1 key -> migrate and write the v2 key (v1 left untouched); else fresh.
// Returns { root, problem }. problem is null, or (unreadable v2 data):
//   { kind: 'set-aside', key }  the data was copied to key (once) and a fresh root replaced it;
//   { kind: 'unsaved', key }    the copy failed (storage full): the data is still under key and the
//                               caller must not save over it until the user exports or erases it.
export function loadRoot(storage, opts = {}) {
  const raw = storage.getItem(STORAGE_KEY);
  if (raw) {
    try {
      return { root: upgrade(JSON.parse(raw), opts), problem: null };
    } catch {
      const root = freshRoot(opts);
      const key = `${CORRUPT_PREFIX}${Date.now()}`;
      try {
        storage.setItem(key, raw);
      } catch {
        return { root, problem: { kind: 'unsaved', key: STORAGE_KEY } };
      }
      // The copy is safe: replace the unreadable value so it is not copied again on the next launch.
      try {
        saveRoot(storage, root);
      } catch {
        storage.removeItem(STORAGE_KEY);
      }
      return { root, problem: { kind: 'set-aside', key } };
    }
  }
  const legacy = storage.getItem(LEGACY_V1_KEY);
  if (legacy) {
    let root = null;
    try {
      root = upgrade(JSON.parse(legacy), opts);
    } catch {
      root = null; // unreadable v1 data stays where it is
    }
    if (root) {
      try {
        saveRoot(storage, root);
      } catch {
        // Storage full: the next save() retries and tells the user.
      }
      return { root, problem: null };
    }
  }
  return { root: freshRoot(opts), problem: null };
}

export function saveRoot(storage, root) {
  storage.setItem(STORAGE_KEY, JSON.stringify(root));
}

// Removes every key of this app: v2, the frozen v1 copy and set-aside corrupt copies. Exact names
// only, because the GitHub Pages origin is shared with other apps.
export function eraseAllKeys(storage) {
  const ours = (k) => k === STORAGE_KEY || k === LEGACY_V1_KEY || k.startsWith(CORRUPT_PREFIX);
  const keys = [];
  for (let i = 0; i < storage.length; i++) keys.push(storage.key(i));
  for (const k of keys) if (k && ours(k)) storage.removeItem(k);
}
