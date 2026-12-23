// Storage root (plan D1): versioning, v1 and v2 migration, validation, budgets in the root.
// Pure functions; the UI owns the one mutable root (ui/store.js).
import { uid } from './ids.js';
import { todayISO, isDate, isMonth } from './dates.js';
import { DEFAULT_ACCENT, ACCENT_KEYS, CATEGORY_COLOR_KEYS } from './palette.js';
import { TEMPLATES, DEFAULT_RULE, categoryLook, checkRule } from './templates.js';
import { defaultIncomeAccountId } from './accounts.js';
import { normalisePeriodStarts } from './period.js';
import { isSplit, partsProblem } from './budget.js';

export const STORAGE_KEY = 'budget-app';
export const LEGACY_V1_KEY = 'budget-app-v1';
// v4 = v3 plus optional split expenses (transaction parts). A v3 root has no parts, so it is read
// by the same rules and saved as v4; an older app refuses v4 data instead of miscounting it.
export const SCHEMA_VERSION = 4;

// Id of the budget created by migrating the v1 key, fixed so that migrating the
// same v1 data twice gives the same root. Budgets created later get random ids.
const MIGRATED_BUDGET_ID = 'household';
const V1_VERSION = 1;
const V2_VERSION = 2;
const V3_VERSION = 3;
const TAGS = ['need', 'want', 'saving'];

const isObj = (x) => x !== null && typeof x === 'object' && !Array.isArray(x);
const isCents = (n) => Number.isInteger(n) && n >= 0;
const isKind = (k) => k === 'income' || k === 'expense';
const isV1Tx = (t) => isKind(t.type);
const isId = (s) => typeof s === 'string' && s !== '';
const isGoalTx = (t) => (t.type === 'save' || t.type === 'withdraw') && isId(t.goalId);
const isRate = (n) => Number.isInteger(n) && n >= 0 && n <= 10000;
// 0 - n, so that nothing owed is 0 and never -0.
const negate = (n) => 0 - n;

// v2 shapes, read only to migrate them (budgetV2toV3): card moves (pay the card, draw money off it)
// belong to the credit account in accountId; account.credit holds the opening balance owed.
const isV2CardMove = (t) => (t.type === 'pay' || t.type === 'draw') && isId(t.accountId);
const isV2Tx = (t) => isKind(t.type) || isGoalTx(t) || isV2CardMove(t);
const isV2CreditSetup = (c) => isObj(c) && isCents(c.openingBalance) && isDate(c.openingDate) && isCents(c.limit) && isRate(c.rateBps) && isCents(c.payment);
const isV2Account = (a) => a.credit == null || isV2CreditSetup(a.credit);

// v3 (only this app writes them, so strict): a move has at least one side and two different sides;
// each side is an account id or null ("not tracked"). account.opening = null | { balance (signed
// cents), date }; account.credit = null | { limit, rateBps, payment } (lib/accounts.js, lib/credit.js).
const isSide = (x) => x === null || isId(x);
const isMove = (t) => t.type === 'move' && isSide(t.fromAccountId) && isSide(t.toAccountId) && (t.fromAccountId !== null || t.toAccountId !== null) && t.fromAccountId !== t.toAccountId;
const isV3Tx = (t) => isKind(t.type) || isGoalTx(t) || isMove(t);
const isOpening = (o) => isObj(o) && Number.isInteger(o.balance) && isDate(o.date);
const isCreditSettings = (c) => isObj(c) && isCents(c.limit) && isRate(c.rateBps) && isCents(c.payment);
const isV3Account = (a) => (a.opening == null || isOpening(a.opening)) && (a.credit == null || isCreditSettings(a.credit));

// v4: a split expense has categoryId null and parts [{ categoryId, amount }] that pass partsProblem
// (lib/budget.js: at least two, each category once, amounts of 1 cent or more adding up to amount).
// Any other transaction has no parts. v3 and v4 roots are checked the same way.
const partsOk = (t) => t.parts == null || (t.type === 'expense' && t.categoryId == null && Array.isArray(t.parts) && t.parts.every(isObj) && partsProblem(t.amount, t.parts) === null);
const isV4Tx = (t) => isV3Tx(t) && partsOk(t);

// Record checks shared by v1 files and v2/v3/v4 budgets (same messages as the v1 importer). isTx and
// isAccount check what differs between versions.
function checkLedger(data, isTx, isAccount) {
  const { accounts, categories, transactions, recurring } = data;
  if (!Array.isArray(accounts) || !Array.isArray(categories) || !Array.isArray(transactions) || !Array.isArray(recurring)) {
    throw new Error('Backup is missing accounts, categories, transactions or recurring items.');
  }
  if (accounts.length === 0) throw new Error('Backup has no accounts.');
  for (const a of accounts) {
    if (!a.id || typeof a.name !== 'string' || !isCents(a.extra) || !Number.isInteger(a.share) || a.share < 0 || a.share > 100 || !isAccount(a)) {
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
  const reminders = checkLedger(data, isV1Tx, isV2Account);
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

// A validated v1 state -> a v2-shaped budget -> v3 (income gets its account, budgetV2toV3).
function budgetFromV1(v1, { id, name, today }) {
  const v2 = {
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
  };
  return normaliseBudget(budgetV2toV3(v2), { today });
}

// A validated v1 state -> v4 root with one budget. Keeps every record id; never mutates v1.
export function migrateV1(v1, { id = MIGRATED_BUDGET_ID, name = 'Household', today = todayISO() } = {}) {
  const budget = budgetFromV1(v1, { id, name, today });
  return { version: SCHEMA_VERSION, activeBudgetId: budget.id, budgets: [budget], lastBackup: isDate(v1.lastBackup) ? v1.lastBackup : null };
}

// ---------- v2 -> v3 ----------

// One v2 budget (already checked by the v2 rules) in v3 shapes; returns new objects, never mutates b.
//   accounts      credit { openingBalance (owed), openingDate, ... } -> opening { balance: minus owed,
//                 date } + credit { limit, rateBps, payment }; no credit -> no balance set
//   income        categories, entries and recurring items without an account get one: the entry's
//                 category account, else defaultIncomeAccountId (lib/accounts.js)
//   pay / draw    one move each, same id, date, amount and note: pay = from the other side (or not
//                 tracked) to the card, draw = from the card to the other side (or not tracked)
//   parts         no version before v4 writes them: a stray parts key is dropped from every entry, so
//                 v1 and v2 data never carry unchecked parts into v4 (v4 parts are checked by partsOk)
// Settings need nothing here: normaliseBudget drops account ring picks and adds periodStarts.
export function budgetV2toV3(b) {
  const accounts = b.accounts.map((a) => {
    const c = a.credit;
    if (!c) return { ...a, opening: null, credit: null };
    return { ...a, opening: { balance: negate(c.openingBalance), date: c.openingDate }, credit: { limit: c.limit, rateBps: c.rateBps, payment: c.payment } };
  });
  const incomeId = defaultIncomeAccountId({ accounts, categories: b.categories });
  const categories = b.categories.map((c) => (c.kind === 'income' && c.accountId == null ? { ...c, accountId: incomeId } : { ...c }));
  const incomeAccount = (categoryId) => categories.find((c) => c.id === categoryId)?.accountId ?? incomeId;
  const transactions = b.transactions.map(({ parts, ...t }) => {
    if (t.type === 'pay' || t.type === 'draw') {
      const { transferAccountId, ...rest } = t;
      const card = t.accountId;
      const other = isId(transferAccountId) && transferAccountId !== card ? transferAccountId : null;
      const [fromAccountId, toAccountId] = t.type === 'pay' ? [other, card] : [card, other];
      return { ...rest, type: 'move', fromAccountId, toAccountId, categoryId: null, accountId: null, goalId: null };
    }
    if (t.type === 'income' && t.accountId == null) return { ...t, accountId: incomeAccount(t.categoryId) };
    return { ...t };
  });
  const recurring = b.recurring.map((r) => (r.type === 'income' && r.accountId == null ? { ...r, accountId: incomeAccount(r.categoryId) } : { ...r }));
  return { ...b, accounts, categories, transactions, recurring };
}

// ---------- v3 and v4 ----------

const validRule = (r) => isObj(r) && checkRule(r) === null;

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
  const out = { ...t, categoryId: t.categoryId ?? null, accountId: t.accountId ?? null, goalId: t.goalId ?? null, note: t.note ?? '' };
  delete out.transferAccountId; // a v2 field: no v3 entry carries it
  // A split expense keeps new { categoryId, amount } copies of its parts and no category of its own;
  // any other transaction has no parts key.
  if (isSplit(t)) {
    out.categoryId = null;
    out.parts = t.parts.map((p) => ({ categoryId: p.categoryId, amount: p.amount }));
  } else delete out.parts;
  // A spending adjustment (lib/budget.js setSpentThisPeriod) is always a plain expense; anything else
  // carries no adjustment key.
  if (t.adjustment === true && t.type === 'expense' && !isSplit(t)) out.adjustment = true;
  else delete out.adjustment;
  // A move is neither income nor spending: no category, no account of its own and no goal. Its two
  // sides are fromAccountId and toAccountId (an account, or null for "not tracked").
  if (t.type === 'move') {
    out.categoryId = null;
    out.accountId = null;
    out.goalId = null;
  }
  return out;
}

function normaliseAccount(a) {
  const o = a.opening;
  const c = a.credit;
  return {
    ...a,
    opening: o ? { balance: o.balance, date: o.date } : null,
    credit: c ? { limit: c.limit, rateBps: c.rateBps, payment: c.payment } : null,
  };
}

// Left to spend picks (categories), in order: null = never customised (the default rule in
// lib/rings.js), [] = none. A display preference, so it is lenient: bad entries, duplicates and
// account picks (from v2) are dropped, never refused.
function normaliseRings(list) {
  if (!Array.isArray(list)) return null;
  const seen = new Set();
  const out = [];
  for (const p of list) {
    if (!isObj(p) || p.kind !== 'category' || !isId(p.id) || seen.has(p.id)) continue;
    seen.add(p.id);
    out.push({ kind: 'category', id: p.id });
  }
  return out;
}

function normaliseRecurring(r) {
  return {
    ...r,
    generated: Array.isArray(r.generated) ? [...r.generated] : [],
    subscription: r.subscription === true,
    reviewedOn: isDate(r.reviewedOn) ? r.reviewedOn : null,
  };
}

// Fills every optional field of a v3/v4 budget with its default. Returns new objects; running it
// again on its own output changes nothing.
export function normaliseBudget(b, { today = todayISO() } = {}) {
  const s = isObj(b.settings) ? b.settings : {};
  const startDay = Number.isInteger(s.startDay) && s.startDay >= 1 && s.startDay <= 31 ? s.startDay : 1;
  return {
    id: b.id,
    name: b.name,
    createdOn: isDate(b.createdOn) ? b.createdOn : earliestDate(b) ?? today,
    settings: {
      accent: ACCENT_KEYS.includes(s.accent) ? s.accent : DEFAULT_ACCENT,
      startDay,
      split: typeof s.split === 'boolean' ? s.split : true,
      rule: validRule(s.rule)
        ? { need: s.rule.need, want: s.rule.want, saving: s.rule.saving, combined: s.rule.combined === true }
        : { ...DEFAULT_RULE },
      rings: normaliseRings(s.rings),
      periodStarts: normalisePeriodStarts(s.periodStarts, startDay),
    },
    dismissedUnspent: isMonth(b.dismissedUnspent) ? b.dismissedUnspent : null,
    accounts: b.accounts.map(normaliseAccount),
    categories: b.categories.map(normaliseCategory),
    transactions: b.transactions.map(normaliseTransaction),
    recurring: b.recurring.map(normaliseRecurring),
    reminders: (b.reminders ?? []).map((m) => ({ ...m })),
    goals: Array.isArray(b.goals) ? b.goals.map((g) => ({ ...g })) : [],
    wishlist: Array.isArray(b.wishlist) ? b.wishlist.map((w) => ({ ...w })) : [],
  };
}

// Checks the budgets of a v2, v3 or v4 root (isTx / isAccount: the version's record rules).
function checkBudgets(data, isTx, isAccount) {
  if (!Array.isArray(data.budgets) || data.budgets.length === 0) throw new Error('Backup has no budgets.');
  const seen = new Set();
  for (const b of data.budgets) {
    if (!isObj(b) || typeof b.id !== 'string' || !b.id || typeof b.name !== 'string') throw new Error('Backup has an invalid budget.');
    if (seen.has(b.id)) throw new Error('Backup has duplicate budget ids.');
    seen.add(b.id);
    checkLedger(b, isTx, isAccount);
    if (b.goals !== undefined && !Array.isArray(b.goals)) throw new Error('Backup has invalid goals.');
    if (b.wishlist !== undefined && !Array.isArray(b.wishlist)) throw new Error('Backup has an invalid wishlist.');
  }
}

// The root around normalised budgets; a dangling activeBudgetId is repaired.
function rootWith(data, budgets) {
  const activeBudgetId = budgets.some((b) => b.id === data.activeBudgetId) ? data.activeBudgetId : budgets[0].id;
  return { version: SCHEMA_VERSION, activeBudgetId, budgets, lastBackup: isDate(data.lastBackup) ? data.lastBackup : null };
}

// Validates a v3 or v4 root and returns it normalised as v4.
export function validateRoot(data, { today = todayISO() } = {}) {
  if (!isObj(data)) throw new Error('File is not a budget backup.');
  if (data.version !== V3_VERSION && data.version !== SCHEMA_VERSION) throw new Error('Unsupported backup version.');
  checkBudgets(data, isV4Tx, isV3Account);
  return rootWith(data, data.budgets.map((b) => normaliseBudget(b, { today })));
}

// A v2 root (checked by the v2 rules) -> v4 root. Never mutates data.
function upgradeV2(data, { today = todayISO() } = {}) {
  checkBudgets(data, isV2Tx, isV2Account);
  return rootWith(data, data.budgets.map((b) => normaliseBudget(budgetV2toV3(b), { today })));
}

// Any parsed backup or stored value -> a valid v4 root. Idempotent: upgrade(upgrade(x)) equals upgrade(x).
export function upgrade(data, opts = {}) {
  if (!isObj(data)) throw new Error('File is not a budget backup.');
  if (data.version === V1_VERSION) return migrateV1(validateV1(data), { today: opts.today });
  if (data.version === V2_VERSION) return upgradeV2(data, { today: opts.today });
  if (data.version === V3_VERSION || data.version === SCHEMA_VERSION) return validateRoot(data, { today: opts.today });
  if (typeof data.version === 'number' && data.version > SCHEMA_VERSION) {
    throw new Error('This backup is from a newer version of the app.');
  }
  throw new Error('Unsupported backup version.');
}

// ---------- Budgets in the root ----------

// A new budget from a template. The wizard's choices (name, split, accounts...) override the
// template defaults; accounts: [{ name, share, expense? }] where expense marks the account that
// pays the expense categories (else the first account).
export function createBudget({ template = 'household', name, startDay = 1, split, accent = DEFAULT_ACCENT, rule = DEFAULT_RULE, accounts, today = todayISO() } = {}) {
  const t = TEMPLATES[template] ?? TEMPLATES.household;
  const draft = accounts ?? t.accounts;
  const accs = draft.map((a) => ({ id: uid(), name: a.name.trim(), extra: 0, share: a.share }));
  const expenseAccount = accs[Math.max(0, draft.findIndex((a) => a.expense))];
  const seeds = [...t.expense.map((c) => ({ ...c, kind: 'expense' })), ...t.income.map((c) => ({ ...c, kind: 'income' }))];
  const categories = seeds.map((c) => ({
    id: uid(),
    name: c.name,
    kind: c.kind,
    budget: 0,
    accountId: c.kind === 'expense' ? expenseAccount.id : null,
    emoji: c.emoji,
    color: c.color,
    tag: c.tag,
    rollover: false,
    rolloverFrom: null,
  }));
  // Income is paid into the default income account: here the account that pays the expenses.
  const incomeId = defaultIncomeAccountId({ accounts: accs, categories });
  for (const c of categories) if (c.kind === 'income') c.accountId = incomeId;
  return normaliseBudget(
    {
      id: uid(),
      name: name ?? t.name,
      createdOn: today,
      settings: { accent, startDay, split: split ?? t.split, rule: { ...rule } },
      dismissedUnspent: null,
      accounts: accs,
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

// A fresh install (or Erase all) has no budgets: the app runs the setup wizard, and nothing is
// saved until it creates the first budget.
export function freshRoot() {
  return { version: SCHEMA_VERSION, activeBudgetId: null, budgets: [], lastBackup: null };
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
//   v2, v3 or v4 root -> { kind: 'v2', root }: replaces everything (migrated to v4).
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

function storageKeys(storage) {
  const keys = [];
  for (let i = 0; i < storage.length; i++) keys.push(storage.key(i));
  return keys;
}

const hasCorruptCopy = (storage) => storageKeys(storage).some((k) => k?.startsWith(CORRUPT_PREFIX));

// The set-aside copy written last (its key ends in Date.now() at the time), or null.
function newestCorruptCopy(storage) {
  const stamp = (k) => Number(k.slice(CORRUPT_PREFIX.length)) || 0;
  const keys = storageKeys(storage).filter((k) => k?.startsWith(CORRUPT_PREFIX));
  return keys.reduce((best, k) => (best === null || stamp(k) > stamp(best) ? k : best), null);
}

// The local date a set-aside copy was made, from its key, or null.
function copyDate(key) {
  const ms = Number(key.slice(CORRUPT_PREFIX.length));
  return Number.isFinite(ms) && ms > 0 ? todayISO(new Date(ms)) : null;
}

// Stored data (any version) under the storage key -> upgrade; else a set-aside copy that reads now
// -> offered back; else the v1 key -> migrate and write the storage key (v1 left untouched); else
// fresh (no budgets, nothing written). Returns { root, problem }. problem is null, or:
//   { kind: 'set-aside', key }  unreadable data was copied to key (once), removed from the storage
//                               key, and the app starts fresh;
//   { kind: 'unsaved', key }    the copy failed (storage full): the data is still under key and the
//                               caller must not save over it until the user exports or erases it;
//   { kind: 'recoverable', key, date }  nothing is stored, and the newest set-aside copy (made on
//                               date) reads now, e.g. newer data that an older cached version of the
//                               app could not read. The app starts fresh and offers it; it is never
//                               restored silently, and set-aside copies are never deleted here.
export function loadRoot(storage, opts = {}) {
  const raw = storage.getItem(STORAGE_KEY);
  if (raw) {
    try {
      return { root: upgrade(JSON.parse(raw), opts), problem: null };
    } catch {
      const root = freshRoot();
      const key = `${CORRUPT_PREFIX}${Date.now()}`;
      try {
        storage.setItem(key, raw);
      } catch {
        return { root, problem: { kind: 'unsaved', key: STORAGE_KEY } };
      }
      // The copy is safe: remove the unreadable value so it is not copied again on the next launch.
      storage.removeItem(STORAGE_KEY);
      return { root, problem: { kind: 'set-aside', key } };
    }
  }
  // Only the newest copy is tried: it is the data the app last had.
  const copy = newestCorruptCopy(storage);
  if (copy) {
    try {
      upgrade(JSON.parse(storage.getItem(copy)), opts);
      return { root: freshRoot(), problem: { kind: 'recoverable', key: copy, date: copyDate(copy) } };
    } catch {
      // Still unreadable: start fresh as before.
    }
  }
  // The frozen v1 copy is migrated only while no v2 data exists. A set-aside copy means v2 data
  // existed (and the app said it started fresh), so v1 is not brought back on a later launch.
  const legacy = hasCorruptCopy(storage) ? null : storage.getItem(LEGACY_V1_KEY);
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
  return { root: freshRoot(), problem: null };
}

// The root in a set-aside copy offered back by loadRoot (problem 'recoverable'), upgraded to the
// current version. Throws when it cannot be read. The copy stays where it is.
export function recoverableRoot(storage, problem, opts = {}) {
  return upgrade(JSON.parse(storage.getItem(problem.key)), opts);
}

// Writes the root; returns false (writes nothing) for a root without budgets, because a saved
// root always has at least one budget (it would not load back).
export function saveRoot(storage, root) {
  if (!root.budgets.length) return false;
  storage.setItem(STORAGE_KEY, JSON.stringify(root));
  return true;
}

// "Erase it" for unreadable v2 data that could not be copied aside (problem 'unsaved'): removes it
// and saves the root. With no budgets to save, the frozen v1 copy goes too: v2 data existed, so
// migrating the old v1 copy again on the next launch would bring back stale data (the same rule as
// a set-aside copy). Returns true when the root was saved; throws when storage is still full.
export function eraseUnreadable(storage, root, problem) {
  if (problem?.kind === 'unsaved') storage.removeItem(problem.key);
  if (saveRoot(storage, root)) return true;
  storage.removeItem(LEGACY_V1_KEY);
  return false;
}

// Removes every key of this app: v2, the frozen v1 copy and set-aside corrupt copies. Exact names
// only, because the GitHub Pages origin is shared with other apps.
export function eraseAllKeys(storage) {
  const ours = (k) => k === STORAGE_KEY || k === LEGACY_V1_KEY || k.startsWith(CORRUPT_PREFIX);
  for (const k of storageKeys(storage)) if (k && ours(k)) storage.removeItem(k);
}
