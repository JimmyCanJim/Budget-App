// The single mutable owner of app state: the storage root and the period on screen.
// Other modules read the live bindings and change state only through these functions.
import * as L from '../logic.js';
import { toast } from './dom.js';

const loaded = L.loadRoot(localStorage);
export let root = loaded.root;
// Unreadable saved data found at launch (see loadRoot): { kind: 'set-aside' | 'unsaved', key } or null.
// While it is 'unsaved' the data still sits under the storage key, so nothing may be saved over it.
export let loadProblem = loaded.problem;
export let viewPeriod = currentPeriod();
let renderer = () => {};

// The open budget, or null before the setup wizard has created the first one.
export function budget() {
  return L.activeBudget(root);
}

export function currentPeriod(b = budget()) {
  return L.periodOf(L.todayISO(), b?.settings.startDay ?? 1);
}

export function setViewPeriod(key) {
  viewPeriod = key;
}

export function showCurrentPeriod() {
  viewPeriod = currentPeriod();
}

// Writes the root; true when it was written. Before the first budget exists there is nothing
// to write (saveRoot skips it).
export function save() {
  if (loadProblem?.kind === 'unsaved') {
    toast("Not saved: your earlier data couldn't be read. Export it or erase it first (see the message at the top).");
    return false;
  }
  try {
    return L.saveRoot(localStorage, root);
  } catch {
    toast('Could not save. Your phone storage may be full.');
    return false;
  }
}

// The raw text of the unreadable data, for export.
export function unreadableData() {
  return loadProblem ? localStorage.getItem(loadProblem.key) : null;
}

// Hides the message (the data was copied aside, or Erase all removed it).
export function dismissLoadProblem() {
  loadProblem = null;
}

// The user chose to erase unreadable data that could not be copied; saving works again.
export function eraseUnreadable() {
  const problem = loadProblem;
  loadProblem = null;
  try {
    L.eraseUnreadable(localStorage, root, problem);
  } catch {
    toast('Could not save. Your phone storage may be full.');
  }
}

// Generates due recurring transactions, then bakes in due price changes (order matters),
// for every budget.
export function refreshAuto() {
  const today = L.todayISO();
  let changed = false;
  for (const b of root.budgets) {
    const added = L.applyRecurring(b, today);
    const applied = L.applyReminders(b, today);
    if (added || applied.length) changed = true;
  }
  if (changed) save();
}

export function replaceRoot(next) {
  root = next;
  showCurrentPeriod();
}

// Adds a budget made by the setup wizard and opens it at its current period. True when saved.
// When it cannot be saved (save() has said why) it is taken out again, so the app never runs on
// a budget that exists only in memory.
export function addAndOpen(b) {
  const before = root.activeBudgetId;
  L.addBudget(root, b);
  if (!save()) {
    root.budgets = root.budgets.filter((x) => x !== b);
    root.activeBudgetId = before;
    return false;
  }
  showCurrentPeriod();
  return true;
}

// Opens another budget at its current period.
export function switchBudget(id) {
  if (!root.budgets.some((b) => b.id === id)) return;
  root.activeBudgetId = id;
  save();
  showCurrentPeriod();
}

export function setRenderer(fn) {
  renderer = fn;
}

export function rerender() {
  renderer();
}
