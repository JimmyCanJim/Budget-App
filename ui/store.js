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

export function budget() {
  return L.activeBudget(root);
}

export function currentPeriod(b = budget()) {
  return L.periodOf(L.todayISO(), b.settings.startDay);
}

export function setViewPeriod(key) {
  viewPeriod = key;
}

export function showCurrentPeriod() {
  viewPeriod = currentPeriod();
}

export function save() {
  if (loadProblem?.kind === 'unsaved') {
    toast("Not saved: your earlier data couldn't be read. Export it or erase it first (see the message at the top).");
    return;
  }
  try {
    L.saveRoot(localStorage, root);
  } catch {
    toast('Could not save. Your phone storage may be full.');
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
  if (loadProblem?.kind === 'unsaved') localStorage.removeItem(loadProblem.key);
  loadProblem = null;
  save();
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
